export function createAutopilotLiveOffside({
  clamp, clampToPitch, cloneVector, computePassLaneClarity, distance, getActionSpaceValue,
  getAttackDirectionSign, getAttackingDepth, getOwnGoalCenter, getPitchThreatProfile,
  getPlayerBallControlPoint, getPlayerById, getPlayerPressureLoad, getSecondLastOpponentLineX,
  getWideSideSign, isGoalkeeper, lerp, pitch, state, getOtherTeamId, getDefendingDirectionSign,
  getDistanceFromOwnGoal, getDefensiveLineDistanceFromOwnGoal, getDefensiveUnitGap,
}) {
  function getDefensiveOffsideLineControlContext(teamId, ballPoint, profile) {
    if (!ballPoint || state.restartPhase?.type || profile.phaseKey === "setPiece") {
      return null;
    }
    const attackingTeamId = getOtherTeamId(teamId);
    if (!attackingTeamId) {
      return null;
    }
    const actionMeta = state.draftStep ?? {
      actionType: state.ball.actionType,
      target: state.ball.target,
      receiverPlayerId: state.ball.receiverPlayerId,
      carrierPlayerId: state.ball.carrierPlayerId,
      beforeSnapshot: {
        ball: {
          position: state.ball.startPosition,
          ownerPlayerId: state.ball.initiatorPlayerId ?? state.ball.ownerPlayerId,
        },
      },
      autoPrinciples: [],
    };
    const actionType = actionMeta.actionType ?? state.ball.actionType;
    if (actionType !== "pass" && actionType !== "dribble") {
      return null;
    }
    const startPoint =
  actionMeta.beforeSnapshot?.ball?.position ??
  state.ball.startPosition ??
  state.ball.position ??
  ballPoint;
    const targetPoint = actionMeta.target ?? state.ball.target ?? ballPoint;
    if (!startPoint || !targetPoint) {
      return null;
    }
    const carrier = getPlayerById(
      actionMeta.beforeSnapshot?.ball?.ownerPlayerId ??
  actionMeta.carrierPlayerId ??
  state.ball.initiatorPlayerId ??
  state.ball.ownerPlayerId
    );
    const receiver = getPlayerById(actionMeta.receiverPlayerId);
    const secondLastX = getSecondLastOpponentLineX(attackingTeamId);
    if (secondLastX === null) {
      return null;
    }
    const attackSign = getAttackDirectionSign(attackingTeamId);
    const ownGoal = getOwnGoalCenter(teamId);
    const linePoint = { x: secondLastX, y: pitch.width / 2 };
    const lineDepth = getAttackingDepth(linePoint, attackingTeamId);
    const targetDepth = getAttackingDepth(targetPoint, attackingTeamId);
    const startDepth = getAttackingDepth(startPoint, attackingTeamId);
    const receiverPoint = receiver ? getPlayerBallControlPoint(receiver) : targetPoint;
    const receiverDepth = getAttackingDepth(receiverPoint, attackingTeamId);
    const forwardGain = (targetPoint.x - startPoint.x) * attackSign;
    const passDistance = distance(startPoint, targetPoint);
    const targetThreat = getPitchThreatProfile(targetPoint, attackingTeamId);
    const actionSpace = getActionSpaceValue(startPoint, targetPoint, attackingTeamId);
    const carrierPressure = carrier ? getPlayerPressureLoad(carrier, startPoint) : 0.5;
    const laneClarity = carrier && actionType === "pass"
      ? computePassLaneClarity(carrier, targetPoint)
      : 0.58;
    const ballFromOwnGoal = getDistanceFromOwnGoal(teamId, targetPoint);
    const backLineDepth = getDefensiveLineDistanceFromOwnGoal(teamId, "back", ballPoint, profile);
    const receiverBeyondLine = (receiverPoint.x - secondLastX) * attackSign > -0.4;
    const targetBehindLine = (targetPoint.x - secondLastX) * attackSign > -1.2;
    const depthThreat =
  actionType === "pass" &&
  forwardGain >= 4.5 &&
  passDistance >= 8 &&
  (
    targetBehindLine ||
  receiverBeyondLine ||
  targetThreat.behindLine >= 0.18 ||
  actionSpace.lineBreakCount >= 1
  );
    const carrierCanPickPass =
  carrierPressure <= 0.42 &&
  laneClarity >= 0.56 &&
  (targetThreat.behindLine >= 0.2 || actionSpace.value >= 0.36);
    const trapCondition =
  depthThreat &&
  (profile.phaseKey === "highPress" || profile.phaseKey === "midBlock") &&
  backLineDepth >= 20 &&
  (
    carrierPressure >= 0.54 ||
  laneClarity <= 0.44 ||
  (receiverBeyondLine && forwardGain <= 10)
  );
    const emergencyCover =
  depthThreat &&
  (
    profile.phaseKey === "boxDefending" ||
  ballFromOwnGoal <= 30 ||
  carrierCanPickPass ||
  targetThreat.box >= 0.16
  );
    if (!depthThreat && !(receiverBeyondLine && receiverDepth >= pitch.length / 2)) {
      return null;
    }
    const mode =
  emergencyCover
    ? "coverDrop"
    : trapCondition
      ? (carrierPressure >= 0.62 || laneClarity <= 0.38 ? "stepTrap" : "holdLine")
      : "holdLine";
    return {
      actionType,
      attackingTeamId,
      carrier,
      receiver,
      startPoint: cloneVector(startPoint),
      targetPoint: cloneVector(targetPoint),
      receiverPoint: cloneVector(receiverPoint),
      linePoint,
      secondLastX,
      ownGoal,
      attackSign,
      lineDepth,
      startDepth,
      targetDepth,
      receiverDepth,
      forwardGain,
      passDistance,
      targetThreat,
      actionSpace,
      carrierPressure,
      laneClarity,
      ballFromOwnGoal,
      backLineDepth,
      receiverBeyondLine,
      targetBehindLine,
      depthThreat,
      carrierCanPickPass,
      trapCondition,
      emergencyCover,
      mode,
    };
  }
  function enforceDefensiveOffsideLineControl(
    teamId,
    targets,
    groups,
    ballPoint,
    profile,
    hardFixedIds = new Set(),
    softFixedIds = new Set()
  ) {
    const context = getDefensiveOffsideLineControlContext(teamId, ballPoint, profile);
    if (!context) {
      return [];
    }
    const backPlayers = (groups.back ?? [])
      .filter((player) => !isGoalkeeper(player) && targets.has(player.id))
      .sort((a, b) => (targets.get(a.id)?.y ?? a.position.y) - (targets.get(b.id)?.y ?? b.position.y));
    if (!backPlayers.length) {
      return [];
    }
    const sign = getDefendingDirectionSign(teamId);
    const ownGoalX = teamId === "home" ? 0 : pitch.length;
    const baseDepth = getDefensiveLineDistanceFromOwnGoal(teamId, "back", ballPoint, profile);
    const lineDepthFromOwnGoal = getDistanceFromOwnGoal(teamId, context.linePoint);
    const desiredDepth =
  context.mode === "coverDrop"
    ? clamp(baseDepth - (profile.phaseKey === "boxDefending" ? 1.2 : 2.4), profile.minBackLineFromOwnGoal ?? 6, profile.maxBackLineFromOwnGoal)
    : context.mode === "stepTrap"
      ? clamp(Math.max(baseDepth, lineDepthFromOwnGoal + 0.8), profile.minBackLineFromOwnGoal ?? 6, profile.maxBackLineFromOwnGoal)
      : clamp(lerp(baseDepth, lineDepthFromOwnGoal, 0.5), profile.minBackLineFromOwnGoal ?? 6, profile.maxBackLineFromOwnGoal);
    const unitGap = clamp(
      getDefensiveUnitGap(profile, "back"),
      profile.phaseKey === "highPress" ? 8.4 : 7.6,
      profile.phaseKey === "highPress" ? 10.6 : 9.2
    );
    const lineWidth = unitGap * Math.max(0, backPlayers.length - 1);
    const sideSign =
  getWideSideSign(context.receiverPoint) ||
  getWideSideSign(context.targetPoint) ||
  getWideSideSign(ballPoint) ||
  1;
    const centerY = clamp(
      lerp(pitch.width / 2, context.receiverPoint.y, context.mode === "coverDrop" ? 0.28 : 0.18),
      Math.max(4, lineWidth / 2 + 3),
      pitch.width - Math.max(4, lineWidth / 2 + 3)
    );
    const weightBase =
  context.mode === "stepTrap"
    ? 0.72
    : context.mode === "holdLine"
      ? 0.6
      : 0.46;
    const labels = [];
    let adjusted = false;
    backPlayers.forEach((player, index) => {
      if (hardFixedIds.has(player.id)) {
        return;
      }
      const spreadRatio = backPlayers.length === 1 ? 0.5 : index / (backPlayers.length - 1);
      const slotY = clamp(centerY - lineWidth / 2 + lineWidth * spreadRatio, 3.4, pitch.width - 3.4);
      const ballSideCover =
  context.mode === "coverDrop" &&
  Math.sign(slotY - pitch.width / 2) === sideSign
    ? (context.receiverPoint.y - slotY) * 0.16
    : 0;
      const currentTarget = targets.get(player.id) ?? player.position;
      const weight = softFixedIds.has(player.id) ? weightBase * 0.5 : weightBase;
      const lineTarget = clampToPitch({
        x: ownGoalX + sign * desiredDepth,
        y: clamp(slotY + ballSideCover, 3.4, pitch.width - 3.4),
      }, 2.2);
      const nextTarget = clampToPitch({
        x: lerp(currentTarget.x, lineTarget.x, weight),
        y: lerp(currentTarget.y, lineTarget.y, weight),
      }, 2.2);
      if (distance(currentTarget, nextTarget) > 0.08) {
        adjusted = true;
      }
      targets.set(player.id, nextTarget);
    });
    if (adjusted) {
      labels.push(
        context.mode === "coverDrop"
          ? "Offside line: cover depth"
          : context.mode === "stepTrap"
            ? "Offside line: step together"
            : "Offside line: hold shoulder"
      );
    }
    return labels;
  }

  return {
    getDefensiveOffsideLineControlContext, enforceDefensiveOffsideLineControl,
  };
}
