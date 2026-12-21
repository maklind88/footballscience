export function createReceiveTouchMomentum({
  angleBetween, angleDifference, clamp, cloneVector, distance, firstTouchModes, getActionSpaceValue,
  getAttackDirectionSign, getAttackingDepth, getAutoPilotFlowContext, getBestReceiveBodyAngle,
  getForwardProgressionWindow, getOffensiveRoleKey, getPitchThreatProfile, getPlayerBallControlPoint,
  getPlayerById, getPlayerDecisionContext, getPlayerFacingAngle, getPlayerPressureLoad,
  getPlayerTendency, getTeamAttackAngle, isFrontLineRole, isPlayerFacingForward, isSupportRole,
  isWideChannel, lerp, normalizeAngle, pitch, state, teams, uniquePrincipleLabels,
}) {
  function resolveFirstTouchMode(player, incomingPoint, requestedMode = state.firstTouchMode) {
    if (!player) {
      return "auto";
    }
    if (requestedMode && requestedMode !== "auto" && firstTouchModes[requestedMode]) {
      return requestedMode;
    }
    const context = getPlayerDecisionContext(player);
    const pressure = getPlayerPressureLoad(player, getPlayerBallControlPoint(player));
    const isWide = isWideChannel(player.position);
    const isPassToFeet = state.ball.targetKind === "to-feet" || state.ball.receiverPlayerId === player.id;
    const profileKey = state.ball.profileKey ?? "";
    const isProgressiveReceivingProfile =
  profileKey === "line-break" ||
  profileKey === "onto-9" ||
  profileKey === "lead-space" ||
  profileKey === "into-space";
    const canPlayForward =
  context.profile.decisionQuality >= 0.72 &&
  context.profile.technicalSecurity >= 0.7 &&
  pressure <= 0.5;
    if (pressure >= 0.62) {
      return "kill";
    }
    if (isPassToFeet && !isProgressiveReceivingProfile) {
      return "kill";
    }
    if (isWide && pressure <= 0.42 && !isPassToFeet) {
      return "inside";
    }
    if (canPlayForward) {
      return "forward";
    }
    const incomingAngle = incomingPoint ? angleBetween(incomingPoint, player.position) : getPlayerFacingAngle(player);
    const isPassAcrossBody =
  angleDifference(incomingAngle, getTeamAttackAngle(player.team)) > Math.PI / 3.2;
    return isPassAcrossBody && !isPassToFeet ? "across" : "kill";
  }
  function getFirstTouchDirectionAngle(player, mode, incomingPoint = state.ball.startPosition) {
    const attackDirection = getAttackDirectionSign(player.team);
    const towardCenterSign = Math.sign(pitch.width / 2 - player.position.y) || 1;
    if (mode === "kill") {
      return getBestReceiveBodyAngle(player, incomingPoint);
    }
    if (mode === "forward") {
      return getTeamAttackAngle(player.team);
    }
    if (mode === "inside") {
      return Math.atan2(towardCenterSign * 0.95, attackDirection * 0.65);
    }
    if (mode === "outside") {
      return Math.atan2(-towardCenterSign * 0.95, attackDirection * 0.55);
    }
    if (mode === "back") {
      return Math.atan2(towardCenterSign * 0.25, -attackDirection);
    }
    const incomingSide =
  incomingPoint ? Math.sign(player.position.y - incomingPoint.y) || towardCenterSign : towardCenterSign;
    return Math.atan2(-incomingSide * 0.88, attackDirection * 0.72);
  }
  function getFirstTouchDistance(player, mode, firstTouchQuality, requestedMode = state.ball.firstTouchMode) {
    if (mode === "kill") {
      return 0;
    }
    const pressure = getPlayerPressureLoad(player, getPlayerBallControlPoint(player));
    const quality = clamp(firstTouchQuality, 0.2, 0.98);
    const pressureReduction = pressure * 0.72;
    const autoTouchMultiplier = requestedMode === "auto" ? 0.68 : 1;
    const baseDistances = {
      forward: [0.85, 2.05],
      inside: [0.72, 1.75],
      outside: [0.68, 1.65],
      back: [0.45, 1.15],
      across: [0.62, 1.55],
    };
    const [minDistance, maxDistance] = baseDistances[mode] ?? baseDistances.forward;
    return clamp(
      (lerp(minDistance, maxDistance, quality) - pressureReduction) * autoTouchMultiplier,
      mode === "back" ? 0.28 : 0.42,
      maxDistance * autoTouchMultiplier
    );
  }
  function clearAutoPilotReceiveMomentum(ownerPlayerId = null) {
    if (!state.autoPilotPlay?.receiveMomentum) {
      return;
    }
    if (!ownerPlayerId || state.autoPilotPlay.receiveMomentum.ownerPlayerId !== ownerPlayerId) {
      state.autoPilotPlay.receiveMomentum = null;
    }
  }
  function setAutoPilotReceiveMomentum(
    player,
    mode,
    incomingPoint,
    firstTouchQuality,
    directionAngle,
    touchDistance
  ) {
    if (!state.autoPilotPlay || !player) {
      return;
    }
    const attackAngle = getTeamAttackAngle(player.team);
    const receivePoint = cloneVector(getPlayerBallControlPoint(player));
    const pressureAtReceive = getPlayerPressureLoad(player, receivePoint);
    state.autoPilotPlay.receiveMomentum = {
      ownerPlayerId: player.id,
      teamId: player.team,
      mode,
      quality: clamp(firstTouchQuality, 0, 1),
      directionAngle,
      touchDistance: Math.max(0, touchDistance),
      forwardIntent: Math.cos(normalizeAngle(directionAngle - attackAngle)),
      lateralIntent: Math.sin(normalizeAngle(directionAngle - attackAngle)),
      pressureAtReceive,
      point: receivePoint,
      createdAt: state.time,
      expiresAt: state.time + 5.5,
      stepIndex: (state.sequence?.steps?.length ?? 0) + 1,
    };
  }
  function getAutoPilotReceiveMomentum(carrier, startPoint) {
    const momentum = state.autoPilotPlay?.receiveMomentum;
    if (!carrier || !momentum || momentum.ownerPlayerId !== carrier.id || momentum.teamId !== carrier.team) {
      return null;
    }
    const currentStepIndex = state.sequence?.steps?.length ?? 0;
    if (currentStepIndex > momentum.stepIndex) {
      clearAutoPilotReceiveMomentum();
      return null;
    }
    if (state.time > momentum.expiresAt) {
      clearAutoPilotReceiveMomentum();
      return null;
    }
    if (distance(momentum.point, startPoint) > 5.5) {
      clearAutoPilotReceiveMomentum();
      return null;
    }
    return momentum;
  }
  function getAutoPilotReceiveMomentumAdjustment(candidate, carrier, startPoint, profile) {
    const momentum = getAutoPilotReceiveMomentum(carrier, startPoint);
    if (!momentum || !candidate?.target) {
      return { score: 0, labels: [] };
    }
    const pressure = getPlayerPressureLoad(carrier, startPoint);
    const actionDistance = distance(startPoint, candidate.target);
    const actionAngle = actionDistance > 0.2 ? angleBetween(startPoint, candidate.target) : momentum.directionAngle;
    const alignment = Math.cos(normalizeAngle(actionAngle - momentum.directionAngle));
    const attackSign = getAttackDirectionSign(carrier.team);
    const forwardGain = Number.isFinite(candidate.forwardGain)
      ? candidate.forwardGain
      : (candidate.target.x - startPoint.x) * attackSign;
    const passDistance = candidate.actionType === "pass" ? actionDistance : 0;
    const isControlledTouch = momentum.quality >= 0.62;
    const labels = [];
    let score = 0;
    if (momentum.mode === "kill" || momentum.mode === "back") {
      if (candidate.actionType === "pass" && passDistance <= 20 && forwardGain >= -6) {
        score += 0.12 + Math.max(0, pressure - 0.25) * 0.18;
        labels.push("Secure next action");
      }
      if (forwardGain >= 12 && pressure >= 0.55 && !candidate.isLineBreak) {
        score -= 0.18 + pressure * 0.12;
      }
    } else {
      if (candidate.actionType === "dribble" && forwardGain >= 3 && alignment >= 0.18) {
        score += 0.2 + momentum.touchDistance * 0.08 + Math.max(0, alignment) * 0.12;
        labels.push("Carry first touch");
      }
      if (
        candidate.actionType === "pass" &&
  (candidate.isLineBreak || forwardGain >= 6) &&
  alignment >= -0.1
      ) {
        score += 0.14 + (profile.tempo ?? 0) * 0.08 + momentum.quality * 0.08;
        labels.push("Play from receive");
      }
      if (forwardGain <= -4 && pressure <= 0.48 && isControlledTouch) {
        score -= 0.28 + Math.max(0, momentum.forwardIntent) * 0.18;
      }
      if (candidate.isSwitch && momentum.mode === "inside") {
        score += 0.08 + (profile.switchBias ?? 0) * 0.08;
        labels.push("Open body switch");
      }
    }
    if (
      momentum.touchDistance >= 0.8 &&
  candidate.actionType === "dribble" &&
  actionDistance <= 12 &&
  alignment >= 0.45
    ) {
      score += 0.14;
    }
    return {
      score: clamp(score, -0.5, 0.7),
      labels: uniquePrincipleLabels(labels),
    };
  }
  function getAutoPilotFirstActionAfterReceiveAdjustment(candidate, carrier, startPoint, profile) {
    if (!candidate?.target || !carrier) {
      return { score: 0, labels: [] };
    }
    const flow = getAutoPilotFlowContext(carrier, startPoint);
    const momentum = getAutoPilotReceiveMomentum(carrier, startPoint);
    if (!flow.carrierJustReceived && !momentum) {
      return { score: 0, labels: [] };
    }
    const teamId = carrier.team;
    const pressure = flow.pressure;
    const depth = getAttackingDepth(startPoint, teamId);
    const startThreat = getPitchThreatProfile(startPoint, teamId);
    const targetThreat = getPitchThreatProfile(candidate.target, teamId);
    const actionSpace = getActionSpaceValue(startPoint, candidate.target, teamId, profile);
    const forwardGain =
  candidate.forwardGain ??
  ((candidate.target.x - startPoint.x) * getAttackDirectionSign(teamId));
    const passDistance = candidate.passDistance ?? distance(startPoint, candidate.target);
    const receiver = candidate.receiverPlayerId ? getPlayerById(candidate.receiverPlayerId) : null;
    const receiverRoleKey =
  candidate.receiverRoleKey ??
  (receiver ? getOffensiveRoleKey(receiver, teams[teamId]?.formation) : null);
    const receivedBetweenLines =
  startThreat.betweenLines >= 0.36 ||
  startThreat.centralPocket >= 0.28 ||
  (depth >= 42 && depth <= 74 && Math.abs(startPoint.y - pitch.width / 2) <= 23);
    const openBody =
  isPlayerFacingForward(carrier, Math.PI / 2.15) ||
  (momentum?.forwardIntent ?? 0) >= 0.2 ||
  momentum?.mode === "inside";
    const hasForwardTime = pressure <= 0.52 && (openBody || startThreat.centrality >= 0.5);
    const progressionWindow = getForwardProgressionWindow(carrier, startPoint, profile);
    const highValueNextAction =
  candidate.isLineBreak ||
  candidate.isBoxPass ||
  targetThreat.value >= startThreat.value + 0.08 ||
  actionSpace.value >= 0.46 ||
  forwardGain >= 6.5;
    const bounceBackToPasser =
  candidate.actionType === "pass" &&
  candidate.receiverPlayerId &&
  candidate.receiverPlayerId === flow.lastCarrierId &&
  flow.lastReceiverId === carrier.id;
    const sterileSideways =
  candidate.actionType === "pass" &&
  !candidate.isSwitch &&
  Math.abs(forwardGain) < 3.2 &&
  passDistance <= 18 &&
  targetThreat.value <= startThreat.value + 0.04;
    const supportSecure =
  candidate.actionType === "pass" &&
  passDistance <= 18 &&
  (isSupportRole(receiverRoleKey) || receiverRoleKey === "gk" || receiverRoleKey === "rest");
    const labels = [];
    let score = 0;
    if (hasForwardTime && receivedBetweenLines) {
      if (candidate.actionType === "dribble" && forwardGain >= 3.5) {
        score +=
  0.42 +
  (progressionWindow.openLane ?? 0) * 0.24 +
  getPlayerTendency(carrier, "dribble") * 0.16;
        labels.push("Carry from receive");
      }
      if (candidate.actionType === "pass" && highValueNextAction && forwardGain >= 1.5) {
        score +=
  0.34 +
  actionSpace.value * 0.28 +
  (candidate.isLineBreak ? 0.18 : 0) +
  (isFrontLineRole(receiverRoleKey) ? 0.08 : 0);
        labels.push("Receive to play forward");
      }
      if (candidate.actionType === "shot" && (startThreat.box >= 0.18 || depth >= 68)) {
        score += 0.28 + profile.shootBias * 0.18;
        labels.push("Face goal");
      }
      if (forwardGain <= -4.5 && !candidate.isSwitch) {
        score -= 0.68 + profile.progressionUrgency * 0.28 + startThreat.value * 0.16;
      } else if (sterileSideways) {
        score -= 0.34 + profile.progressionUrgency * 0.18;
      }
    }
    if (momentum) {
      const actionAngle = passDistance > 0.2
        ? angleBetween(startPoint, candidate.target)
        : momentum.directionAngle;
      const receiveAlignment = Math.cos(normalizeAngle(actionAngle - momentum.directionAngle));
      if (candidate.actionType === "dribble" && receiveAlignment >= 0.28 && forwardGain >= 3) {
        score += 0.16 + momentum.quality * 0.12;
      }
      if (candidate.actionType === "pass" && highValueNextAction && receiveAlignment >= -0.15) {
        score += 0.12 + momentum.quality * 0.08;
      }
      if (receiveAlignment <= -0.45 && pressure <= 0.5 && !supportSecure && !candidate.isSwitch) {
        score -= 0.22 + momentum.quality * 0.12;
      }
    }
    if (bounceBackToPasser) {
      const thirdPlayerAllowance =
  pressure >= 0.58 ||
  candidate.isLineBreak ||
  highValueNextAction ||
  (supportSecure && getPlayerTendency(carrier, "passAndMove") >= 0.68);
      score -= thirdPlayerAllowance ? 0.18 : 0.82;
    }
    if (pressure >= 0.62 && supportSecure && forwardGain >= -7) {
      score += 0.22 + profile.shortSupport * 0.18;
      labels.push("Secure under pressure");
    }
    if (
      candidate.actionType === "pass" &&
  forwardGain <= -6 &&
  pressure <= 0.42 &&
  receivedBetweenLines &&
  targetThreat.value < startThreat.value + 0.02
    ) {
      score -= 0.34 + profile.progressionUrgency * 0.22;
    }
    return {
      score: clamp(score, -1.15, 0.9),
      labels: uniquePrincipleLabels(labels),
    };
  }

  return {
    resolveFirstTouchMode, getFirstTouchDirectionAngle, getFirstTouchDistance,
    clearAutoPilotReceiveMomentum, setAutoPilotReceiveMomentum, getAutoPilotReceiveMomentum,
    getAutoPilotReceiveMomentumAdjustment, getAutoPilotFirstActionAfterReceiveAdjustment,
  };
}
