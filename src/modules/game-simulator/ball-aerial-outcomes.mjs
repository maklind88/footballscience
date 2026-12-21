import { createGameSimulatorBallResolutionLandingBounce } from "./ball-resolution-landing-bounce.mjs";

export function createBallAerialOutcomes({
  angleBetween, applyControlledFirstTouch, blendAngles, clamp, clampToPitch, cloneVector,
  configureBallTravelProfile, distance, getPitchSurfacePreset, getPlayerBallControlPoint,
  getPlayerFacingAngle, getTeamAttackAngle, getWeatherPreset, isAerialFlightStyle, isGoalkeeper,
  isInsideOwnBox, normalizeAngle, pitch, rotatePlayerBodyToward, state, getAerialPresence,
  getAerialFirstContactContext, getAerialFirstContactScore, getAerialDefensiveClearanceAngle,
  getAerialAttackingKnockdownAngle, getAerialControlScore, clearSecurePossession,
  keepSecurePossessionOnlyForOwner, connectBallToPlayerForNextAction, createLooseBallSpill,
}) {
  function resolveAerialArrivalContest(actionType, receiver = null) {
    if (actionType !== "pass" && actionType !== "shot") {
      return false;
    }
    if (!isAerialFlightStyle(state.ball.flightStyle) && state.ball.height <= state.ball.controlHeightThreshold * 0.65) {
      return false;
    }
    const contestPoint = cloneVector(state.ball.position);
    const incomingPoint = cloneVector(state.ball.startPosition);
    const incomingAngle = angleBetween(incomingPoint, contestPoint);
    const firstContactContext = getAerialFirstContactContext(actionType, contestPoint, incomingPoint, receiver);
    const contestRadius = clamp(
      state.ball.controlRadius + 1.05 + state.ball.height * 0.28,
      1.9,
      firstContactContext.crossLike || firstContactContext.secondBallZone ? 4.35 : 3.7
    );
    const candidates = state.players
      .map((player) => ({
        player,
        gap: distance(player.position, contestPoint),
      }))
      .filter((entry) => entry.gap <= contestRadius)
      .map((entry) => ({
        ...entry,
        aerialScore: getAerialFirstContactScore(
          entry.player,
          contestPoint,
          incomingPoint,
          firstContactContext,
          receiver?.id ?? null,
          receiver ? 0.05 : 0
        ),
      }))
      .sort((a, b) => b.aerialScore - a.aerialScore);
    if (!candidates.length) {
      return false;
    }
    const winner = candidates[0];
    const challenger = candidates[1] ?? null;
    const winnerControlScore = getAerialControlScore(winner.player, incomingPoint);
    const margin = winner.aerialScore - (challenger?.aerialScore ?? 0);
    const winnerIsDefending = winner.player.team === firstContactContext.defendingTeamId;
    const winnerIsAttacking = winner.player.team === firstContactContext.attackingTeamId;
    const winnerInOwnBox = isInsideOwnBox(contestPoint, winner.player.team);
    if (
      isGoalkeeper(winner.player) &&
  winnerInOwnBox &&
  winnerControlScore >= 0.5 &&
  margin >= -0.03
    ) {
      connectBallToPlayerForNextAction(winner.player, contestPoint, 0.82);
      keepSecurePossessionOnlyForOwner(winner.player.id);
      return true;
    }
    if (challenger && margin <= (firstContactContext.crossLike ? 0.1 : 0.07)) {
      const looseAngle = blendAngles(
        getPlayerFacingAngle(winner.player),
        incomingAngle,
        0.58,
        0.42
      );
      createLooseBallSpill(
        contestPoint,
        looseAngle,
        clamp(1.45 + state.ball.height * 0.48 + (firstContactContext.secondBallZone ? 0.55 : 0), 1.1, 4.4),
        winner.player.id,
        0.02
      );
      return true;
    }
    if (
      winnerIsDefending &&
  (firstContactContext.crossLike || firstContactContext.secondBallZone || firstContactContext.inDefendingBox) &&
  (state.ball.height >= state.ball.controlHeightThreshold * 0.9 || margin >= 0.04)
    ) {
      const clearanceAngle = getAerialDefensiveClearanceAngle(winner.player, contestPoint, incomingAngle);
      createLooseBallSpill(
        contestPoint,
        clearanceAngle,
        clamp(4.8 + getAerialPresence(winner.player) * 4.4 + winnerControlScore * 2.2, 4.2, 11.5),
        winner.player.id,
        0.03
      );
      return true;
    }
    if (
      winnerIsAttacking &&
  firstContactContext.crossLike &&
  firstContactContext.inAttackingBox &&
  state.ball.height >= state.ball.controlHeightThreshold * 0.8
    ) {
      const knockdownAngle = getAerialAttackingKnockdownAngle(winner.player, contestPoint, firstContactContext);
      createLooseBallSpill(
        contestPoint,
        knockdownAngle,
        clamp(1.8 + winnerControlScore * 3.4 + Math.max(margin, 0) * 5.2, 1.5, 6.4),
        winner.player.id,
        0.08
      );
      return true;
    }
    const isReceiverTeamWinner = receiver ? winner.player.team === receiver.team : true;
    if (winnerControlScore >= 0.7 && margin >= 0.04 && state.ball.height <= state.ball.controlHeightThreshold * 1.6) {
      if (receiver && winner.player.id === receiver.id) {
        applyControlledFirstTouch(
          winner.player,
          incomingPoint,
          winnerControlScore,
          state.ball.firstTouchMode
        );
      } else {
        rotatePlayerBodyToward(winner.player, receiver ? state.ball.target : contestPoint, 0.42);
        state.ball.ownerPlayerId = winner.player.id;
        keepSecurePossessionOnlyForOwner(winner.player.id);
        state.ball.position = cloneVector(getPlayerBallControlPoint(winner.player));
        state.ball.target = cloneVector(state.ball.position);
      }
      return true;
    }
    const directionalAngle = isReceiverTeamWinner
      ? blendAngles(getTeamAttackAngle(winner.player.team), incomingAngle, 0.72, 0.28)
      : normalizeAngle(
        getTeamAttackAngle(winner.player.team) +
  (contestPoint.y <= pitch.width / 2 ? 0.26 : -0.26)
      );
    const spillDistance = clamp(
      2.2 + (winnerControlScore - 0.4) * 2.4 + state.ball.height * 0.28,
      1.8,
      isReceiverTeamWinner ? 5.4 : 7.2
    );
    createLooseBallSpill(
      contestPoint,
      directionalAngle,
      spillDistance,
      winner.player.id,
      0.05
    );
    return true;
  }
  const {
    shouldTriggerLandingBounce,
    startLandingBounceSkid,
  } = createGameSimulatorBallResolutionLandingBounce({
    angleBetween,
    clamp,
    clampToPitch,
    clearSecurePossession,
    cloneVector,
    configureBallTravelProfile,
    distance,
    getPitchSurfacePreset,
    getWeatherPreset,
    isAerialFlightStyle,
    state,
  });

  return {
    resolveAerialArrivalContest, shouldTriggerLandingBounce, startLandingBounceSkid,
  };
}
