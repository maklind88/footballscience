export function createReceiveContinuationActions({
  blendAngles, clamp, clampToPitch, cloneVector, computePassLaneClarity, distance,
  getActionSpaceValue, getAttackDirectionSign, getAttackingDepth, getAutoPilotRoleStrength,
  getBallControlOffsetMeters, getOffensiveRoleKey, getPitchLaneIndex, getPlayerBallControlPoint,
  getPlayerMagnetLabel, getPlayerPressureLoad, getTeamAttackAngle, getTeamSupportCountAroundPoint,
  isFrontLineRole, isPassReceiverOffside, isSupportRole, keepSecurePossessionOnlyForOwner,
  normalizeAngle, pitch, rotatePlayerBodyTowardAngle, setSecurePossessionAfterControlledTouch, state,
  teams, resolveFirstTouchMode, getFirstTouchDirectionAngle, getFirstTouchDistance,
  setAutoPilotReceiveMomentum, getAutoPilotReceiveFlowContext,
}) {
  function getReceiveContinuationCarryTarget(carrier, startPoint, context, profile = {}) {
    const attackAngle = getTeamAttackAngle(carrier.team);
    const directionAngle = context.momentum?.directionAngle ?? attackAngle;
    const forwardIntent = Math.cos(normalizeAngle(directionAngle - attackAngle));
    const canDriveForward = context.canTurn >= 0.54 && context.openLane >= 0.42;
    const distanceMeters = clamp(
      5.5 +
  context.openLane * 6.4 +
  getAutoPilotRoleStrength(carrier, "dribbler") * 2.8 +
  (profile.dribbleBias ?? 0.5) * 1.6 -
  context.pressure * 2.6,
      4.2,
      canDriveForward ? 13.5 : 8.5
    );
    const correctedAngle =
  forwardIntent >= 0.12 || context.momentum?.mode === "inside"
    ? blendAngles(directionAngle, attackAngle, 0.72, 0.28)
    : blendAngles(directionAngle, attackAngle, 0.46, 0.54);
    return clampToPitch({
      x: startPoint.x + Math.cos(correctedAngle) * distanceMeters,
      y: startPoint.y + Math.sin(correctedAngle) * distanceMeters,
    }, 2.5);
  }
  function buildAutoPilotReceiveContinuationCandidate(carrier, startPoint, profile) {
    const context = getAutoPilotReceiveFlowContext(carrier, startPoint, profile);
    if (!context.active || state.restartPhase?.type) {
      return null;
    }
    const teamId = carrier.team;
    const formation = teams[teamId]?.formation;
    const options = [];
    const addPassOption = (receiver, target, meta = {}) => {
      if (!receiver || receiver.team !== teamId || receiver.id === carrier.id || isPassReceiverOffside(receiver, startPoint)) {
        return;
      }
      const passDistance = distance(startPoint, target);
      if (passDistance < 3.4 || passDistance > (meta.maxDistance ?? 28)) {
        return;
      }
      const roleKey = getOffensiveRoleKey(receiver, formation);
      const forwardGain = (target.x - startPoint.x) * getAttackDirectionSign(teamId);
      const laneClarity = computePassLaneClarity(carrier, target, { receiverPlayerId: receiver.id });
      const receiverPressure = getPlayerPressureLoad(receiver, target);
      const actionSpace = getActionSpaceValue(startPoint, target, teamId, profile);
      const targetThreat = actionSpace.targetThreat;
      const isLineBreak = forwardGain >= 6.5 && (actionSpace.lineBreakCount >= 1 || targetThreat.value >= context.startThreat.value + 0.08);
      const isBoxPass = targetThreat.box >= 0.24 || (getAttackingDepth(target, teamId) >= 74 && Math.abs(target.y - pitch.width / 2) <= 17);
      const isSwitch = Math.abs(getPitchLaneIndex(target) - getPitchLaneIndex(startPoint)) >= 2 && passDistance >= 15;
      const isSidewaysPass = Math.abs(forwardGain) < 4 && Math.abs(target.y - startPoint.y) >= 6.5 && !isSwitch;
      const bounceBackToPasser = receiver.id === context.flow.lastCarrierId && context.flow.lastReceiverId === carrier.id;
      const supportNearTarget = getTeamSupportCountAroundPoint(teamId, target, new Set([carrier.id, receiver.id]), passDistance >= 22 ? 15 : 11);
      const roleFit =
  meta.kind === "escape"
    ? (isSupportRole(roleKey) || roleKey === "rest" || roleKey === "gk" ? 0.42 : 0.14)
    : isFrontLineRole(roleKey)
      ? 0.36
      : roleKey === "connector"
        ? 0.32
        : roleKey === "pivot"
          ? 0.22
          : 0.12;
      const score =
  (meta.baseScore ?? 1.35) +
  laneClarity * 0.92 +
  getAutoPilotRoleStrength(receiver, "receiver") * 0.34 +
  roleFit +
  actionSpace.value * 0.42 +
  Math.max(0, targetThreat.value - context.startThreat.value) * 0.64 +
  (isLineBreak ? 0.42 + (profile.lineBreakBias ?? 0.5) * 0.22 : 0) +
  (isBoxPass ? 0.3 + (profile.deliveryBias ?? 0.45) * 0.16 : 0) +
  (meta.kind === "escape" ? context.secureNeed * 0.46 + (profile.shortSupport ?? 0.5) * 0.2 : 0) +
  (meta.kind === "thirdMan" ? context.canTurn * 0.24 + (profile.tempo ?? 0.5) * 0.14 : 0) +
  (isSwitch ? context.switchWindow * 0.32 + (profile.switchBias ?? 0.45) * 0.16 : 0) +
  clamp(supportNearTarget, 0, 3) * 0.08 -
  receiverPressure * 0.42 -
  Math.max(0, passDistance - 18) * 0.035 -
  (bounceBackToPasser && context.pressure < 0.58 ? 0.78 : 0) -
  (forwardGain <= -5 && context.canTurn >= 0.56 && context.pressure <= 0.48 ? 0.54 : 0);
      if (score < (meta.minScore ?? 1.7)) {
        return;
      }
      options.push({
        actionType: "pass",
        target,
        receiverPlayerId: receiver.id,
        receiverRoleKey: roleKey,
        passDistance,
        forwardGain,
        laneClarity,
        receiverPressure,
        supportNearTarget,
        isLineBreak,
        isSwitch,
        isSidewaysPass,
        isBoxPass,
        isPrinciplePattern: true,
        principleKey: meta.kind === "escape" ? "receive-escape" : "receive-third-player",
        principleLabel: meta.kind === "escape"
          ? `Receive flow: ${getPlayerMagnetLabel(carrier)} secures the next pass under pressure`
          : `Receive flow: ${getPlayerMagnetLabel(carrier)} finds the next player after first touch`,
        score,
        firstTouchMode: isLineBreak || isBoxPass ? "forward" : isSwitch ? "inside" : meta.kind === "escape" ? "inside" : "forward",
        label: meta.kind === "escape" ? "receive escape" : isLineBreak ? "receive third-player" : "receive continuation",
        reason: meta.kind === "escape"
          ? "receiver is under pressure and plays the next support angle"
          : "first touch opens the next forward action",
      });
    };
    state.players.forEach((receiver) => {
      if (receiver.team !== teamId || receiver.id === carrier.id) {
        return;
      }
      const roleKey = getOffensiveRoleKey(receiver, formation);
      const target = getPlayerBallControlPoint(receiver);
      const forwardGain = (target.x - startPoint.x) * getAttackDirectionSign(teamId);
      const isThirdManRole =
  isFrontLineRole(roleKey) ||
  roleKey === "connector" ||
  (roleKey === "wideBack" && (profile.overlapBias ?? 0) >= 0.56);
      const isSupportRoleTarget =
  isSupportRole(roleKey) ||
  roleKey === "rest" ||
  roleKey === "gk";
      if (
        context.canTurn >= 0.48 &&
  isThirdManRole &&
  forwardGain >= -1 &&
  receiver.id !== context.flow.lastCarrierId
      ) {
        addPassOption(receiver, target, {
          kind: "thirdMan",
          baseScore: 1.48,
          minScore: 1.78,
          maxDistance: context.receivedBetweenLines ? 30 : 24,
        });
      }
      if (context.secureNeed >= 0.54 && isSupportRoleTarget) {
        addPassOption(receiver, target, {
          kind: "escape",
          baseScore: 1.42,
          minScore: 1.62,
          maxDistance: 19,
        });
      }
    });
    if (context.canTurn >= 0.52 && context.openLane >= 0.38 && context.pressure <= 0.68) {
      const target = getReceiveContinuationCarryTarget(carrier, startPoint, context, profile);
      const forwardGain = (target.x - startPoint.x) * getAttackDirectionSign(teamId);
      const actionSpace = getActionSpaceValue(startPoint, target, teamId, profile);
      const actionDistance = distance(startPoint, target);
      const score =
  1.5 +
  context.canTurn * 0.52 +
  context.openLane * 0.42 +
  getAutoPilotRoleStrength(carrier, "dribbler") * 0.38 +
  (profile.carryBias ?? 0.5) * 0.22 +
  Math.max(0, forwardGain) * 0.035 +
  actionSpace.value * 0.32 -
  context.pressure * 0.34;
      if (forwardGain >= 2.5 && actionDistance >= 4 && score >= 1.72) {
        options.push({
          actionType: "dribble",
          target,
          receiverPlayerId: null,
          passDistance: actionDistance,
          forwardGain,
          laneClarity: 0.72,
          receiverPressure: context.pressure,
          isLineBreak: actionSpace.lineBreakCount >= 1,
          isSwitch: false,
          isSidewaysPass: false,
          isBoxPass: actionSpace.targetThreat.box >= 0.22,
          isPrinciplePattern: true,
          principleKey: "receive-carry",
          principleLabel: `Receive flow: ${getPlayerMagnetLabel(carrier)} takes the first touch into space`,
          score,
          firstTouchMode: null,
          label: "receive and carry",
          reason: "first touch opens a carry lane",
        });
      }
    }
    if (!options.length) {
      return null;
    }
    return options.sort((a, b) => b.score - a.score)[0];
  }
  function applyControlledFirstTouch(player, incomingPoint, firstTouchQuality, requestedMode = state.ball.firstTouchMode) {
    if (!player) {
      return null;
    }
    const mode = resolveFirstTouchMode(player, incomingPoint, requestedMode);
    const directionAngle = getFirstTouchDirectionAngle(player, mode, incomingPoint);
    rotatePlayerBodyTowardAngle(player, directionAngle, mode === "kill" ? 0.55 : 0.86);
    const touchDistance = getFirstTouchDistance(player, mode, firstTouchQuality, requestedMode);
    if (touchDistance <= 0.05) {
      state.ball.ownerPlayerId = player.id;
      keepSecurePossessionOnlyForOwner(player.id);
      state.ball.position = cloneVector(getPlayerBallControlPoint(player));
      state.ball.target = cloneVector(state.ball.position);
      setSecurePossessionAfterControlledTouch(player, state.ball.position, {
        quality: firstTouchQuality,
        reason: "controlled-reception",
        minDistanceToExpire: mode === "kill" ? 3.6 : 4.6,
        minTimeToExpire: mode === "kill" ? 0.78 : 1.08,
      });
      setAutoPilotReceiveMomentum(player, mode, incomingPoint, firstTouchQuality, directionAngle, touchDistance);
      return mode;
    }
    const controlOffset = getBallControlOffsetMeters();
    const currentControlPoint = getPlayerBallControlPoint(player);
    const desiredControlPoint = clampToPitch({
      x: currentControlPoint.x + Math.cos(directionAngle) * touchDistance,
      y: currentControlPoint.y + Math.sin(directionAngle) * touchDistance,
    });
    player.position = clampToPitch({
      x: desiredControlPoint.x - Math.cos(directionAngle) * controlOffset,
      y: desiredControlPoint.y - Math.sin(directionAngle) * controlOffset,
    });
    player.bodyAngle = directionAngle;
    state.ball.ownerPlayerId = player.id;
    state.ball.secondBallContext = null;
    keepSecurePossessionOnlyForOwner(player.id);
    state.ball.position = cloneVector(getPlayerBallControlPoint(player));
    state.ball.target = cloneVector(state.ball.position);
    setSecurePossessionAfterControlledTouch(player, state.ball.position, {
      quality: firstTouchQuality,
      reason: "controlled-reception",
      minDistanceToExpire: mode === "kill" ? 3.8 : 5.2,
      minTimeToExpire: mode === "kill" ? 0.82 : 1.18,
    });
    setAutoPilotReceiveMomentum(player, mode, incomingPoint, firstTouchQuality, directionAngle, touchDistance);
    return mode;
  }
  function shouldUseAutoPilotActiveFirstTouch(receiver, firstTouchQuality) {
    const requestedMode = state.draftStep?.firstTouchMode ?? state.ball.firstTouchMode;
    if (!state.draftStep?.autoGenerated || !requestedMode || requestedMode === "auto" || requestedMode === "kill") {
      return false;
    }
    const pressure = receiver ? getPlayerPressureLoad(receiver, getPlayerBallControlPoint(receiver)) : 1;
    return firstTouchQuality >= 0.56 && pressure <= 0.62;
  }

  return {
    getReceiveContinuationCarryTarget, buildAutoPilotReceiveContinuationCandidate,
    applyControlledFirstTouch, shouldUseAutoPilotActiveFirstTouch,
  };
}
