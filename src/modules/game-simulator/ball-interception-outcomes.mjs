export function createBallInterceptionOutcomes({
  angleBetween, angleDifference, clamp, cloneVector, computeTimeToCoverDistance, distance,
  getActionInitiator, getBallFlightControlFactor, getBallTravelProgress, getCoverShadowInfluence,
  getDistanceFromOwnGoal, getOtherTeamId, getOwnGoalCenter, getPlannedPossessionTeamId,
  getPlayerBallControlPoint, getPlayerById, getPlayerFacingAngle, isGoalkeeper, isInsideOwnBox, lerp,
  normalizeAngle, pitch, projectPointOnSegment, projectPointOnSegmentWithRatio,
  rotatePlayerBodyToward, state, setSecurePossessionAfterBallWin, keepSecurePossessionOnlyForOwner,
  getSecurePossessionContext, getBallContestControlScore, createLooseBallSpill,
}) {
  function resolveShotBlockCommitment(previousPosition) {
    if (state.ball.actionType !== "shot") {
      return null;
    }
    const shooter =
  getActionInitiator() ??
  getPlayerById(state.ball.initiatorPlayerId) ??
  getPlayerById(state.draftStep?.beforeSnapshot?.ball?.ownerPlayerId);
    const shotStart = state.ball.startPosition ?? previousPosition;
    const shotTarget = state.ball.target;
    if (!shooter || !shotStart || !shotTarget) {
      return null;
    }
    const trackTotal = Math.max(state.ball.trackDistanceTotal || distance(shotStart, shotTarget), 0.01);
    const currentProgress = getBallTravelProgress();
    const previousProgress = clamp(
      projectPointOnSegmentWithRatio(previousPosition, shotStart, shotTarget).ratio,
      0,
      1
    );
    const ballSpeed = Math.max(state.ball.currentSpeed || state.ball.launchSpeed || state.ball.speed || 14, 0.1);
    const lowShotFactor = clamp(1 - (state.ball.height ?? 0) / 1.45, 0.18, 1);
    const shotAngle = angleBetween(shotStart, shotTarget);
    const attackingTeamId = shooter.team;
    let bestBlock = null;
    state.players.forEach((player) => {
      if (player.team === attackingTeamId || player.id === shooter.id || isGoalkeeper(player)) {
        return;
      }
      const projection = projectPointOnSegmentWithRatio(player.position, shotStart, shotTarget);
      if (projection.ratio <= 0.07 || projection.ratio >= 0.92) {
        return;
      }
      const ownGoalDistance = getDistanceFromOwnGoal(player.team, projection.point);
      const boxUrgency =
  ownGoalDistance <= 24 || isInsideOwnBox(projection.point, player.team) ? 0.2 : ownGoalDistance <= 34 ? 0.1 : 0;
      const readAheadWindow = 0.035 + player.intelligenceProfile.perception * 0.035 + boxUrgency * 0.08;
      if (projection.ratio < previousProgress - 0.055 || projection.ratio > currentProgress + readAheadWindow) {
        return;
      }
      const laneGap = distance(player.position, projection.point);
      const coverInfluence = getCoverShadowInfluence(player, projection.point, shotStart);
      const bodyAlignment = clamp(1 - Math.abs(angleDifference(getPlayerFacingAngle(player), shotAngle + Math.PI)) / Math.PI, 0, 1);
      const blockReach = clamp(
        (0.72 +
  player.intelligenceProfile.perception * 0.34 +
  player.intelligenceProfile.decisionSpeed * 0.22 +
  player.intelligenceProfile.tacticalDiscipline * 0.2 +
  coverInfluence * 0.28 +
  bodyAlignment * 0.18) *
  lowShotFactor,
        0.72,
        2.35
      );
      const remainingDistanceToLane = Math.max((projection.ratio - currentProgress) * trackTotal, 0);
      const ballTimeToLane = remainingDistanceToLane / ballSpeed;
      const reactionDelay = Math.max(
        player.reactionTime *
  (0.5 - player.intelligenceProfile.perception * 0.14 - player.intelligenceProfile.decisionSpeed * 0.1),
        0.04
      );
      const moveNeed = Math.max(laneGap - blockReach * 0.72, 0);
      const defenderTimeToLane = computeTimeToCoverDistance(player, moveNeed, projection.point) + reactionDelay;
      const canReachLane = laneGap <= blockReach || defenderTimeToLane <= ballTimeToLane + 0.16 + boxUrgency * 0.12;
      if (!canReachLane) {
        return;
      }
      const proximity = clamp(1 - laneGap / Math.max(blockReach + 0.9, 0.01), 0, 1);
      const timing = clamp((ballTimeToLane - defenderTimeToLane + 0.28) / 0.72, 0, 1);
      const shotPressure = clamp((ballSpeed - 11) / 15, 0, 1);
      const score =
  proximity * 0.34 +
  timing * 0.2 +
  coverInfluence * 0.16 +
  bodyAlignment * 0.12 +
  player.intelligenceProfile.tacticalDiscipline * 0.12 +
  player.intelligenceProfile.composure * 0.08 +
  boxUrgency -
  shotPressure * 0.06;
      const threshold = clamp(0.58 - boxUrgency * 0.32 + (1 - lowShotFactor) * 0.14, 0.42, 0.68);
      if (score < threshold) {
        return;
      }
      const candidate = {
        player,
        point: projection.point,
        score,
        proximity,
        timing,
        controlScore: clamp(
          proximity * 0.42 +
  timing * 0.2 +
  player.intelligenceProfile.technicalSecurity * 0.14 +
  player.intelligenceProfile.composure * 0.12 +
  coverInfluence * 0.12,
          0,
          1
        ),
      };
      if (!bestBlock || candidate.score > bestBlock.score) {
        bestBlock = candidate;
      }
    });
    if (!bestBlock) {
      return null;
    }
    rotatePlayerBodyToward(bestBlock.player, bestBlock.point, 0.72);
    const ownGoal = getOwnGoalCenter(bestBlock.player.team);
    const awayFromGoalAngle = angleBetween(ownGoal, bestBlock.point);
    const sideSign = Math.sign(bestBlock.player.position.y - pitch.width / 2) || 1;
    const ricochetAngle = normalizeAngle(
      awayFromGoalAngle * 0.55 +
  (shotAngle + sideSign * lerp(0.42, 1.12, 1 - bestBlock.controlScore)) * 0.45
    );
    const spillDistance = clamp(
      1.2 + clamp((ballSpeed - 10) / 16, 0, 1) * 4.2 + (1 - bestBlock.controlScore) * 1.2,
      1.1,
      6.9
    );
    const spill = createLooseBallSpill(
      bestBlock.point,
      ricochetAngle,
      spillDistance,
      bestBlock.player.id,
      0.08 + bestBlock.controlScore * 0.06,
      {
        source: "shot-body-block",
        reboundType: "shot-block",
        attackingTeamId,
        defendingTeamId: bestBlock.player.team,
        urgency: clamp(0.58 + bestBlock.score * 0.28, 0.58, 0.9),
      }
    );
    if (spill.winner && spill.winner.team !== attackingTeamId) {
      setSecurePossessionAfterBallWin(spill.winner, shooter, spill.spillPoint, "interception");
    }
    return {
      kind: "block",
      player: bestBlock.player,
      point: spill.spillPoint,
      winner: spill.winner,
    };
  }
  function resolvePassTransitInterception(previousPosition, actionType) {
    if (actionType !== "pass" && actionType !== "shot") {
      return null;
    }
    const initiator = getActionInitiator();
    const passTeamId =
  actionType === "pass"
    ? initiator?.team ??
  getPlayerById(state.draftStep?.beforeSnapshot?.ball?.ownerPlayerId)?.team ??
  getPlayerById(state.ball.initiatorPlayerId)?.team ??
  null
    : null;
    const flightControlFactor = getBallFlightControlFactor(actionType);
    if (actionType === "pass" && flightControlFactor <= 0.06) {
      return null;
    }
    const receiver = actionType === "pass" && state.ball.receiverPlayerId
      ? getPlayerById(state.ball.receiverPlayerId)
      : null;
    const receiverControlPoint = receiver ? getPlayerBallControlPoint(receiver) : null;
    const passProgress = getBallTravelProgress();
    const candidates = [];
    state.players.forEach((player) => {
      if (player.id === initiator?.id) {
        return;
      }
      if (actionType === "pass" && passTeamId && player.team === passTeamId) {
        return;
      }
      const lanePoint = projectPointOnSegment(player.position, previousPosition, state.ball.position);
      const isPassToFeet = actionType === "pass" && state.ball.targetKind === "to-feet";
      if (
        isPassToFeet &&
  receiverControlPoint &&
  passProgress >= 0.7 &&
  distance(lanePoint, receiverControlPoint) <= state.ball.controlRadius + 0.95
      ) {
        return;
      }
      const gap = distance(player.position, lanePoint);
      const interceptRadius = clamp(
        (0.55 +
  player.intelligenceProfile.perception * 0.55 +
  player.intelligenceProfile.technicalSecurity * 0.35 +
  getCoverShadowInfluence(player, lanePoint, previousPosition) * 0.24) *
  (actionType === "shot"
    ? lerp(0.74, 1, flightControlFactor)
    : isPassToFeet
      ? lerp(0.16, 0.86, flightControlFactor)
      : lerp(0.22, 1, flightControlFactor)),
        0.75,
        isPassToFeet ? 1.38 : 1.65
      );
      const secureContext = getSecurePossessionContext(initiator, player);
      const secureProtection = secureContext?.protectionRatio ?? 0;
      const adjustedInterceptRadius = interceptRadius * (1 - secureProtection * 0.32);
      if (gap > adjustedInterceptRadius) {
        return;
      }
      const controlScore = clamp(
        getBallContestControlScore(player, lanePoint, actionType) - secureProtection * 0.2,
        0,
        1
      );
      const proximity = clamp(1 - gap / adjustedInterceptRadius, 0, 1);
      const coverInfluence = getCoverShadowInfluence(player, lanePoint, previousPosition);
      const score =
  controlScore * 0.58 +
  player.intelligenceProfile.decisionSpeed * 0.18 +
  player.intelligenceProfile.perception * 0.12 +
  proximity * 0.24 +
  coverInfluence * 0.14 +
  flightControlFactor * 0.1 -
  secureProtection * 0.28;
      candidates.push({
        player,
        lanePoint,
        gap,
        interceptRadius: adjustedInterceptRadius,
        controlScore,
        score,
        secureProtection,
      });
    });
    if (!candidates.length) {
      return null;
    }
    candidates.sort((a, b) => b.score - a.score);
    const best = candidates[0];
    const isOpponent = best.player.team !== initiator?.team;
    const isPassToFeet = actionType === "pass" && state.ball.targetKind === "to-feet";
    if (actionType === "pass") {
      const canAffectPass =
  best.gap <= (isPassToFeet ? 0.52 : 0.95) ||
  (best.score >= (isPassToFeet ? 0.9 : 0.78) && best.controlScore >= (isPassToFeet ? 0.68 : 0.62));
      if (!canAffectPass) {
        return null;
      }
    }
    if (best.controlScore >= (actionType === "pass" ? (isPassToFeet ? 0.72 : 0.65) : 0.57)) {
      rotatePlayerBodyToward(best.player, best.lanePoint, 0.45);
      state.ball.ownerPlayerId = best.player.id;
      state.ball.position = cloneVector(getPlayerBallControlPoint(best.player));
      state.ball.target = cloneVector(state.ball.position);
      if (isOpponent) {
        setSecurePossessionAfterBallWin(best.player, initiator, best.lanePoint, "interception");
      } else {
        keepSecurePossessionOnlyForOwner(best.player.id);
      }
      return {
        kind: isOpponent ? "interception" : "early-claim",
        player: best.player,
        point: best.lanePoint,
      };
    }
    if (actionType === "pass" && (best.score < (isPassToFeet ? 0.84 : 0.76) || best.gap > (isPassToFeet ? 0.48 : 0.82))) {
      return null;
    }
    const deflectAngle =
  normalizeAngle(
    angleBetween(previousPosition, state.ball.position) * 0.55 +
  getPlayerFacingAngle(best.player) * 0.45
  ) + (isOpponent ? 0.18 : -0.12);
    const shotAttackingTeamId =
  actionType === "shot"
    ? initiator?.team ??
  getPlayerById(state.draftStep?.beforeSnapshot?.ball?.ownerPlayerId)?.team ??
  getPlayerById(state.ball.initiatorPlayerId)?.team ??
  getPlannedPossessionTeamId() ??
  null
    : null;
    const deflection = createLooseBallSpill(
      best.lanePoint,
      deflectAngle,
      clamp((1 - best.controlScore) * 3.4, 0.9, 3.8),
      best.player.id,
      0.04,
      actionType === "shot"
        ? {
          source: "shot-block-deflection",
          reboundType: "shot-block",
          attackingTeamId: shotAttackingTeamId,
          defendingTeamId: shotAttackingTeamId ? getOtherTeamId(shotAttackingTeamId) : null,
          urgency: clamp(best.score + (1 - best.controlScore) * 0.2, 0.48, 0.88),
        }
        : {}
    );
    if (isOpponent && deflection.winner?.id === best.player.id) {
      setSecurePossessionAfterBallWin(best.player, initiator, deflection.spillPoint, "interception");
    }
    return {
      kind: "deflection",
      player: best.player,
      point: deflection.spillPoint,
      winner: deflection.winner,
    };
  }

  return {
    resolveShotBlockCommitment, resolvePassTransitInterception,
  };
}
