import { createReceiveTouchMomentum } from "./receive-touch-momentum.mjs";
import { createReceiveContinuationActions } from "./receive-continuation-actions.mjs";
export function createGameSimulatorActionSpaceReceiveFlow(deps = {}) {
  const {
    angleBetween,
    angleDifference,
    blendAngles,
    clamp,
    clampToPitch,
    cloneVector,
    computePassLaneClarity,
    distance,
    firstTouchModes,
    getActionSpaceValue,
    getAttackDirectionSign,
    getAttackingDepth,
    getAutoPilotFlowContext,
    getAutoPilotRoleStrength,
    getBallControlOffsetMeters,
    getBestReceiveBodyAngle,
    getCarryLaneOpenSpaceScore,
    getForwardProgressionWindow,
    getNearestOpponentGap,
    getNearestOpponentGapInCarryLane,
    getOffensiveRoleKey,
    getOpponentDensityAtPoint,
    getPitchLaneIndex,
    getPitchThreatProfile,
    getPlayerBallControlPoint,
    getPlayerById,
    getPlayerDecisionContext,
    getPlayerFacingAngle,
    getPlayerMagnetLabel,
    getPlayerPressureLoad,
    getPlayerTendency,
    getTeamAttackAngle,
    getTeamDensityAtPoint,
    getTeamSupportCountAroundPoint,
    isFrontLineRole,
    isPassReceiverOffside,
    isPlayerFacingForward,
    isSupportRole,
    isWideChannel,
    keepSecurePossessionOnlyForOwner,
    lerp,
    normalizeAngle,
    pitch,
    rotatePlayerBodyTowardAngle,
    setSecurePossessionAfterControlledTouch,
    state,
    teams,
    uniquePrincipleLabels,
  } = deps;

  function getFirstTouchModeLabel(mode) {
    return firstTouchModes[mode] ?? firstTouchModes.auto;
  }
  const {
    resolveFirstTouchMode, getFirstTouchDirectionAngle, getFirstTouchDistance,
    clearAutoPilotReceiveMomentum, setAutoPilotReceiveMomentum, getAutoPilotReceiveMomentum,
    getAutoPilotReceiveMomentumAdjustment, getAutoPilotFirstActionAfterReceiveAdjustment,
  } = createReceiveTouchMomentum({
    angleBetween, angleDifference, clamp, cloneVector, distance, firstTouchModes, getActionSpaceValue,
    getAttackDirectionSign, getAttackingDepth, getAutoPilotFlowContext, getBestReceiveBodyAngle,
    getForwardProgressionWindow, getOffensiveRoleKey, getPitchThreatProfile, getPlayerBallControlPoint,
    getPlayerById, getPlayerDecisionContext, getPlayerFacingAngle, getPlayerPressureLoad,
    getPlayerTendency, getTeamAttackAngle, isFrontLineRole, isPlayerFacingForward, isSupportRole,
    isWideChannel, lerp, normalizeAngle, pitch, state, teams, uniquePrincipleLabels,
  });

  function getAutoPilotReceiveFlowContext(carrier, startPoint, profile) {
    if (!carrier || !startPoint) {
      return { active: false };
    }
    const flow = getAutoPilotFlowContext(carrier, startPoint);
    const momentum = getAutoPilotReceiveMomentum(carrier, startPoint);
    if (!flow.carrierJustReceived && !momentum) {
      return { active: false };
    }
    const teamId = carrier.team;
    const pressure = getPlayerPressureLoad(carrier, startPoint);
    const depth = getAttackingDepth(startPoint, teamId);
    const startThreat = getPitchThreatProfile(startPoint, teamId);
    const nearestOpponentGap = getNearestOpponentGap(carrier, startPoint);
    const closeOpponents = getOpponentDensityAtPoint(teamId, startPoint, 6);
    const supportCount = getTeamDensityAtPoint(teamId, startPoint, 13, new Set([carrier.id]));
    const forwardProbe = clampToPitch({
      x: startPoint.x + getAttackDirectionSign(teamId) * 14,
      y: lerp(startPoint.y, pitch.width / 2, 0.22),
    }, 2.5);
    const openLane = getCarryLaneOpenSpaceScore(getNearestOpponentGapInCarryLane(carrier, forwardProbe));
    const facingForward =
isPlayerFacingForward(carrier, Math.PI / 2.25) ||
(momentum?.forwardIntent ?? 0) >= 0.18 ||
momentum?.mode === "inside";
    const receivedBetweenLines =
startThreat.betweenLines >= 0.34 ||
startThreat.centralPocket >= 0.26 ||
(depth >= 42 && depth <= 76 && Math.abs(startPoint.y - pitch.width / 2) <= 23);
    const canTurn = clamp(
      (facingForward ? 0.28 : 0) +
openLane * 0.28 +
clamp((nearestOpponentGap - 2.4) / 7.8, 0, 1) * 0.22 +
(receivedBetweenLines ? 0.18 : 0) +
(momentum?.quality ?? 0.6) * 0.1 -
pressure * 0.22 -
closeOpponents * 0.06,
      0,
      1
    );
    const secureNeed = clamp(
      pressure * 0.52 +
closeOpponents * 0.15 +
(nearestOpponentGap <= 2.4 ? 0.18 : 0) -
supportCount * 0.06 -
(momentum?.quality ?? 0.6) * 0.08,
      0,
      1
    );
    const finishNeed = clamp(
      startThreat.box * 0.42 +
startThreat.centralPocket * 0.28 +
(depth >= 70 ? 0.18 : 0) +
(pressure <= 0.5 ? 0.1 : 0) +
(profile.shootBias ?? 0.45) * 0.16,
      0,
      1
    );
    const switchWindow = clamp(
      (profile.switchBias ?? 0.45) * 0.26 +
(flow.recentWideTargets >= 1 ? 0.14 : 0) +
(pressure >= 0.42 ? 0.12 : 0) +
(Math.abs(startPoint.y - pitch.width / 2) >= 13 ? 0.12 : 0),
      0,
      1
    );
    return {
      active: true,
      flow,
      momentum,
      pressure,
      depth,
      startThreat,
      nearestOpponentGap,
      closeOpponents,
      supportCount,
      openLane,
      facingForward,
      receivedBetweenLines,
      canTurn,
      secureNeed,
      finishNeed,
      switchWindow,
    };
  }
  function getAutoPilotReceiveFlowAdjustment(candidate, carrier, startPoint, profile) {
    if (!candidate?.target || !carrier) {
      return { score: 0, labels: [] };
    }
    const context = getAutoPilotReceiveFlowContext(carrier, startPoint, profile);
    if (!context.active) {
      return { score: 0, labels: [] };
    }
    const teamId = carrier.team;
    const actionSpace = getActionSpaceValue(startPoint, candidate.target, teamId, profile);
    const targetThreat = actionSpace.targetThreat;
    const forwardGain =
candidate.forwardGain ??
((candidate.target.x - startPoint.x) * getAttackDirectionSign(teamId));
    const passDistance = candidate.passDistance ?? distance(startPoint, candidate.target);
    const receiver = candidate.receiverPlayerId ? getPlayerById(candidate.receiverPlayerId) : null;
    const receiverRoleKey =
candidate.receiverRoleKey ??
(receiver ? getOffensiveRoleKey(receiver, teams[teamId]?.formation) : null);
    const supportTarget =
candidate.actionType === "pass" &&
passDistance <= 19 &&
(isSupportRole(receiverRoleKey) || receiverRoleKey === "rest" || receiverRoleKey === "gk");
    const progressiveTarget =
forwardGain >= 4.5 &&
(candidate.isLineBreak ||
candidate.isBoxPass ||
actionSpace.value >= 0.38 ||
targetThreat.value >= context.startThreat.value + 0.06);
    const sterileRecycle =
candidate.actionType === "pass" &&
!candidate.isSwitch &&
forwardGain < 2 &&
targetThreat.value <= context.startThreat.value + 0.04 &&
actionSpace.lineBreakCount === 0;
    const bounceBackToPasser =
candidate.actionType === "pass" &&
candidate.receiverPlayerId &&
candidate.receiverPlayerId === context.flow.lastCarrierId &&
context.flow.lastReceiverId === carrier.id;
    const labels = [];
    let score = 0;
    if (context.canTurn >= 0.58) {
      if (candidate.actionType === "dribble" && forwardGain >= 3) {
        score += 0.28 + context.canTurn * 0.26 + context.openLane * 0.18;
        labels.push("Turn and carry");
      }
      if (candidate.actionType === "pass" && progressiveTarget) {
        score += 0.24 + actionSpace.value * 0.24 + context.canTurn * 0.14;
        labels.push("Turn to play forward");
      }
      if (candidate.actionType === "shot" && context.finishNeed >= 0.38) {
        score += 0.26 + context.finishNeed * 0.28;
        labels.push("Receive to finish");
      }
      if (sterileRecycle && context.pressure <= 0.52) {
        score -= 0.42 + context.canTurn * 0.22 + (profile.progressionUrgency ?? 0.5) * 0.18;
      }
    }
    if (context.secureNeed >= 0.56) {
      if (supportTarget && forwardGain >= -8) {
        score += 0.22 + context.secureNeed * 0.2 + (profile.shortSupport ?? 0.5) * 0.12;
        labels.push("Secure next pass");
      }
      if (candidate.actionType === "dribble" && (context.closeOpponents >= 2 || context.openLane <= 0.42)) {
        score -= 0.34 + context.secureNeed * 0.18;
      }
      if (
        candidate.actionType === "pass" &&
passDistance >= 25 &&
!candidate.isSwitch &&
!candidate.isBoxPass &&
actionSpace.openTarget < 0.62
      ) {
        score -= 0.28 + context.secureNeed * 0.16;
      }
    }
    if (context.switchWindow >= 0.42 && candidate.isSwitch) {
      score += 0.16 + context.switchWindow * 0.22 + (profile.switchBias ?? 0.45) * 0.08;
      labels.push("Receive and switch");
    }
    if (bounceBackToPasser) {
      const usefulBounce =
context.secureNeed >= 0.64 ||
context.pressure >= 0.62 ||
candidate.isLineBreak ||
(supportTarget && context.supportCount <= 1);
      score += usefulBounce ? 0.08 : -0.5;
    }
    if (
      context.receivedBetweenLines &&
candidate.actionType === "pass" &&
forwardGain <= -5 &&
context.pressure <= 0.44 &&
!candidate.isSwitch
    ) {
      score -= 0.38 + context.startThreat.value * 0.18;
    }
    return {
      score: clamp(score, -0.95, 1.05),
      labels: uniquePrincipleLabels(labels),
      context,
    };
  }
  const {
    getReceiveContinuationCarryTarget, buildAutoPilotReceiveContinuationCandidate,
    applyControlledFirstTouch, shouldUseAutoPilotActiveFirstTouch,
  } = createReceiveContinuationActions({
    blendAngles, clamp, clampToPitch, cloneVector, computePassLaneClarity, distance,
    getActionSpaceValue, getAttackDirectionSign, getAttackingDepth, getAutoPilotRoleStrength,
    getBallControlOffsetMeters, getOffensiveRoleKey, getPitchLaneIndex, getPlayerBallControlPoint,
    getPlayerMagnetLabel, getPlayerPressureLoad, getTeamAttackAngle, getTeamSupportCountAroundPoint,
    isFrontLineRole, isPassReceiverOffside, isSupportRole, keepSecurePossessionOnlyForOwner,
    normalizeAngle, pitch, rotatePlayerBodyTowardAngle, setSecurePossessionAfterControlledTouch, state,
    teams, resolveFirstTouchMode, getFirstTouchDirectionAngle, getFirstTouchDistance,
    setAutoPilotReceiveMomentum, getAutoPilotReceiveFlowContext,
  });

  return {
    getFirstTouchModeLabel,
    resolveFirstTouchMode,
    getFirstTouchDirectionAngle,
    getFirstTouchDistance,
    clearAutoPilotReceiveMomentum,
    setAutoPilotReceiveMomentum,
    getAutoPilotReceiveMomentum,
    getAutoPilotReceiveMomentumAdjustment,
    getAutoPilotFirstActionAfterReceiveAdjustment,
    getAutoPilotReceiveFlowContext,
    getAutoPilotReceiveFlowAdjustment,
    getReceiveContinuationCarryTarget,
    buildAutoPilotReceiveContinuationCandidate,
    applyControlledFirstTouch,
    shouldUseAutoPilotActiveFirstTouch,
  };
}
