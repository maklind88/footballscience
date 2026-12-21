import { createAutopilotRhythmVariation } from "./autopilot-rhythm-variation.mjs";
export function createGameSimulatorAutopilotTempoRhythm(deps = {}) {
  const {
    clamp,
    distance,
    getActionSpaceValue,
    getAttackDirectionSign,
    getAttackStyleRhythmProfile,
    getAttackingDepth,
    getAttackingGameSpaceProfile,
    getAttackingThirdKey,
    getAutoPilotCandidatePattern,
    getAutoPilotFlowContext,
    getAutoPilotPossessionPlan,
    getOpponentGoalCenter,
    getOffensiveRoleKey,
    getPitchLaneIndex,
    getPitchLaneKey,
    getPitchThreatProfile,
    getPlayerById,
    getPlayerPressureLoad,
    getPossessionRhythmContext,
    getRecentLaneRepeatCount,
    getRecentPossessionSteps,
    getRecordedStepPattern,
    isSupportRole,
    isTransitionAttackStyle,
    possessionRhythmDefaults,
    teams,
    uniquePrincipleLabels,
  } = deps;

  const autoPilotTempoPhaseLabels = {
    settle: "Tempo phase: settle first pass",
    probe: "Tempo phase: probe the block",
    moveBlock: "Tempo phase: move the block",
    accelerate: "Tempo phase: accelerate",
    finish: "Tempo phase: finish attack",
  };
  function getAutoPilotTempoPhaseContext(carrier, startPoint, profile = {}) {
    if (!carrier?.team || !startPoint) {
      return { active: false };
    }
    const teamId = carrier.team;
    const rhythm = getPossessionRhythmContext(teamId, 10);
    const flow = getAutoPilotFlowContext(carrier, startPoint);
    const threat = getPitchThreatProfile(startPoint, teamId);
    const gameSpace = getAttackingGameSpaceProfile(startPoint, teamId);
    const depth = getAttackingDepth(startPoint, teamId);
    const targetSeconds =
profile.targetPossessionSeconds ??
getAttackStyleRhythmProfile(profile.styleKey).targetSeconds ??
possessionRhythmDefaults.targetSeconds;
    const maturity = clamp(rhythm.duration / Math.max(targetSeconds, 0.1), 0, 1.6);
    const currentLane = getPitchLaneKey(startPoint);
    const currentThird = getAttackingThirdKey(startPoint, teamId);
    const laneRepeats = getRecentLaneRepeatCount(teamId, currentLane, currentThird, 6);
    const recent = getRecentPossessionSteps(teamId, 6);
    const recentFinalThirdActions = recent.filter((step) => {
      const target = step.target ?? step.afterSnapshot?.ball?.position ?? null;
      return target && getAttackingDepth(target, teamId) >= 66;
    }).length;
    const recentShots = recent.filter((step) => step.actionType === "shot").length;
    const noProgress =
rhythm.steps >= 2 &&
rhythm.forwardPasses === 0 &&
rhythm.lineBreaks === 0;
    const staleCirculation =
rhythm.lineBreaks === 0 &&
(rhythm.sidewaysPasses >= 2 || rhythm.backPasses >= 1 || laneRepeats >= 2);
    const finalThirdState =
depth >= 68 ||
threat.box >= 0.2 ||
threat.cutbackZone >= 0.26 ||
threat.centralPocket >= 0.42 ||
gameSpace.key === "space3" ||
recentFinalThirdActions >= 2;
    const directStyle =
profile.directness >= 0.68 ||
isTransitionAttackStyle(profile.styleKey) ||
profile.styleKey === "route-one";
    let phaseKey = "probe";
    if (finalThirdState) {
      phaseKey = "finish";
    } else if (staleCirculation || noProgress) {
      phaseKey = "moveBlock";
    } else if (
      maturity >= 0.62 ||
depth >= 54 ||
rhythm.steps >= Math.max(3, Math.round(targetSeconds / 3.4)) ||
flow.carrierJustReceived
    ) {
      phaseKey = "accelerate";
    } else if (rhythm.steps <= 1 && flow.pressure <= 0.58 && !directStyle) {
      phaseKey = "settle";
    }
    return {
      active: true,
      teamId,
      rhythm,
      flow,
      threat,
      gameSpace,
      depth,
      targetSeconds,
      maturity,
      currentLane,
      currentThird,
      laneRepeats,
      recentFinalThirdActions,
      recentShots,
      noProgress,
      staleCirculation,
      finalThirdState,
      directStyle,
      phaseKey,
    };
  }
  function getAutoPilotTempoPhaseAdjustment(candidate, carrier, startPoint, profile = {}) {
    if (!candidate?.target || !carrier || !startPoint) {
      return { score: 0, labels: [], context: null };
    }
    const context = getAutoPilotTempoPhaseContext(carrier, startPoint, profile);
    if (!context.active) {
      return { score: 0, labels: [], context };
    }
    const teamId = carrier.team;
    const target = candidate.target;
    const pattern = getAutoPilotCandidatePattern(candidate, carrier, startPoint);
    const targetLane = getPitchLaneKey(target);
    const laneShift = Math.abs(getPitchLaneIndex(targetLane) - getPitchLaneIndex(context.currentLane));
    const targetThreat = getPitchThreatProfile(target, teamId);
    const actionSpace = getActionSpaceValue(startPoint, target, teamId, profile);
    const forwardGain =
candidate.forwardGain ??
((target.x - startPoint.x) * getAttackDirectionSign(teamId));
    const passDistance = candidate.passDistance ?? distance(startPoint, target);
    const receiver = candidate.receiverPlayerId ? getPlayerById(candidate.receiverPlayerId) : null;
    const receiverRoleKey =
candidate.receiverRoleKey ??
(receiver ? getOffensiveRoleKey(receiver, teams[teamId]?.formation) : null);
    const supportPass =
candidate.actionType === "pass" &&
passDistance <= 20 &&
forwardGain >= -8 &&
(isSupportRole(receiverRoleKey) || receiverRoleKey === "rest" || receiverRoleKey === "gk");
    const highValueAction =
candidate.actionType === "shot" ||
candidate.mustShoot ||
candidate.isBoxPass ||
candidate.isLineBreak ||
targetThreat.value >= context.threat.value + 0.08 ||
targetThreat.box >= 0.26 ||
actionSpace.lineBreakCount >= 1;
    const sterileAction =
candidate.actionType === "pass" &&
!candidate.isSwitch &&
forwardGain < 2.5 &&
targetThreat.value <= context.threat.value + 0.04 &&
actionSpace.lineBreakCount === 0;
    const progressiveAction =
(candidate.actionType === "pass" || candidate.actionType === "dribble") &&
forwardGain >= 4 &&
(
  candidate.isLineBreak ||
actionSpace.lineBreakCount >= 1 ||
actionSpace.value >= 0.34 ||
targetThreat.value >= context.threat.value + 0.055
);
    const switchAction =
candidate.actionType === "pass" &&
(candidate.isSwitch || (laneShift >= 2 && passDistance >= 15));
    const carryToGoal =
candidate.actionType === "dribble" &&
forwardGain >= 4 &&
distance(target, getOpponentGoalCenter(teamId)) <= distance(startPoint, getOpponentGoalCenter(teamId)) - 3;
    const labels = [];
    let score = 0;
    if (autoPilotTempoPhaseLabels[context.phaseKey]) {
      labels.push(autoPilotTempoPhaseLabels[context.phaseKey]);
    }
    if (context.phaseKey === "settle") {
      if (supportPass) {
        score += 0.22 + profile.shortSupport * 0.22;
      }
      if (progressiveAction && passDistance <= 24) {
        score += 0.1 + profile.tempo * 0.08;
      }
      if (
        candidate.actionType === "pass" &&
passDistance >= 27 &&
!candidate.isSwitch &&
!candidate.isLineBreak &&
!candidate.isBoxPass
      ) {
        score -= 0.34 + (1 - profile.directness) * 0.22;
      }
      if (candidate.actionType === "shot" && !candidate.mustShoot) {
        score -= 0.28;
      }
    } else if (context.phaseKey === "probe") {
      if (progressiveAction || targetThreat.betweenLines >= 0.32 || targetThreat.halfSpace >= 0.36) {
        score += 0.18 + actionSpace.value * 0.24;
      }
      if (switchAction && context.rhythm.sidewaysPasses >= 1) {
        score += 0.14 + profile.switchBias * 0.14;
      }
      if (sterileAction && targetLane === context.currentLane && context.flow.pressure <= 0.52) {
        score -= 0.2 + profile.progressionUrgency * 0.16;
      }
    } else if (context.phaseKey === "moveBlock") {
      if (switchAction) {
        score += 0.34 + profile.switchBias * 0.26 + Math.min(context.laneRepeats, 4) * 0.08;
      }
      if (progressiveAction) {
        score += 0.24 + profile.progressionUrgency * 0.2;
      }
      if (carryToGoal && context.flow.pressure <= 0.64) {
        score += 0.22 + profile.carryBias * 0.16;
      }
      if (sterileAction && !switchAction) {
        score -= 0.46 + context.maturity * 0.22;
      }
    } else if (context.phaseKey === "accelerate") {
      if (progressiveAction) {
        score += 0.32 + actionSpace.value * 0.3 + profile.progressionUrgency * 0.2;
      }
      if (carryToGoal) {
        score += 0.26 + profile.carryBias * 0.18;
      }
      if (candidate.actionType === "shot" && (context.depth >= 58 || context.threat.centralPocket >= 0.34)) {
        score += 0.22 + profile.shootBias * 0.18;
      }
      if (sterileAction && context.flow.pressure <= 0.52) {
        score -= 0.42 + profile.progressionUrgency * 0.22;
      }
    } else if (context.phaseKey === "finish") {
      if (candidate.actionType === "shot") {
        score +=
0.36 +
profile.shootBias * 0.28 +
(candidate.mustShoot ? 0.28 : 0) +
(candidate.insideBox ? 0.24 : 0);
      }
      if (
        candidate.actionType === "pass" &&
(candidate.isBoxPass || candidate.label === "cutback" || targetThreat.cutbackZone >= 0.3)
      ) {
        score += 0.28 + profile.deliveryBias * 0.18 + targetThreat.box * 0.16;
      }
      if (carryToGoal && actionSpace.openTarget >= 0.38) {
        score += 0.2 + profile.dribbleBias * 0.16;
      }
      if (
        sterileAction &&
context.flow.pressure <= 0.56 &&
!candidate.isSwitch &&
!highValueAction
      ) {
        score -= 0.54 + (context.recentShots === 0 ? 0.18 : 0);
      }
    }
    if (
      context.maturity >= 1 &&
!highValueAction &&
!switchAction &&
candidate.actionType !== "shot" &&
forwardGain < 4
    ) {
      score -= 0.18 + Math.min(context.maturity - 1, 0.6) * 0.28;
    }
    if (
      context.recentFinalThirdActions >= 2 &&
context.recentShots === 0 &&
candidate.actionType === "shot"
    ) {
      score += 0.18 + profile.shootBias * 0.16;
      labels.push("Stop overplaying");
    }
    if (pattern.family === "recycle" && context.phaseKey !== "settle" && context.flow.pressure <= 0.45) {
      score -= 0.16 + profile.progressionUrgency * 0.12;
    }
    return {
      score: clamp(score, -1.25, 1.35),
      labels: uniquePrincipleLabels(labels),
      context: {
        phaseKey: context.phaseKey,
        maturity: context.maturity,
        laneRepeats: context.laneRepeats,
        staleCirculation: context.staleCirculation,
        noProgress: context.noProgress,
        recentFinalThirdActions: context.recentFinalThirdActions,
        recentShots: context.recentShots,
        pattern,
      },
    };
  }
  const {
    getAutoPilotRhythmGovernorAdjustment, getAutoPilotOpeningVariationAdjustment,
  } = createAutopilotRhythmVariation({
    clamp, getActionSpaceValue, getAttackingDepth, getAutoPilotCandidatePattern,
    getAutoPilotPossessionPlan, getPitchLaneIndex, getPitchLaneKey, getPitchThreatProfile,
    getPlayerPressureLoad, getPossessionRhythmContext, getRecentPossessionSteps, getRecordedStepPattern,
    isSupportRole, isTransitionAttackStyle, possessionRhythmDefaults, uniquePrincipleLabels,
  });

  return {
    getAutoPilotTempoPhaseContext,
    getAutoPilotTempoPhaseAdjustment,
    getAutoPilotRhythmGovernorAdjustment,
    getAutoPilotOpeningVariationAdjustment,
  };
}
