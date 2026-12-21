import { createBallExecutionOutcomes } from "./ball-execution-outcomes.mjs";
import { createBallInterceptionOutcomes } from "./ball-interception-outcomes.mjs";
import { createBallAerialOutcomes } from "./ball-aerial-outcomes.mjs";
import { createGameSimulatorEngineStateProxy } from "./engine-state-proxy.mjs";
export function createGameSimulatorBallResolutionEngine(deps = {}) {
  const {
    angleBetween,
    angleDifference,
    applyCommittedSnapshot,
    applyControlledFirstTouch,
    blendAngles,
    captureSnapshot,
    clamp,
    clampToPitch,
    clearAutoPilotReceiveMomentum,
    cloneSnapshot,
    cloneVector,
    completeLiveActionPlayersBeforeCommit,
    computePassLaneClarity,
    computeShotLaneClarity,
    computeTimeToCoverDistance,
    configureBallTravelProfile,
    distance,
    finalizeCurrentActionStep,
    formatTime,
    getActionInitiator,
    getAttackDirectionSign,
    getAutoPilotRoleStrength,
    getBallFlightControlFactor,
    getBallTravelProgress,
    getCoverShadowInfluence,
    getDefensiveAggressionPreset,
    getDistanceFromOwnGoal,
    getFirstTouchModeLabel,
    getFootUsageScore,
    getLiveDribbleSpeed,
    getNearestOpponentGap,
    getOffensiveRoleKey,
    getOpponentGoalCenter,
    getOpponentPenaltySpot,
    getOrientationMovementProfile,
    getOtherTeamId,
    getOwnGoalCenter,
    getPitchSurfacePreset,
    getPitchThreatProfile,
    getPlannedPossessionTeamId,
    getPlayerBallControlPoint,
    getPlayerById,
    getPlayerDecisionContext,
    getPlayerFacingAngle,
    getPlayerMagnetLabel,
    getPlayerPositionForControlPoint,
    getPlayerPressureLoad,
    getReceiveFootUsageScore,
    getReceiveOrientationScore,
    getShotWindowProfile,
    getTeamAttackAngle,
    getTeamAttackStyleKey,
    getWeatherPreset,
    isAerialFlightStyle,
    isGoalkeeper,
    isInsideOpponentBox,
    isInsideOwnBox,
    isTransitionAttackStyle,
    lerp,
    logEvent,
    normalize,
    normalizeAngle,
    pitch,
    placePlayerWithControlPoint,
    playerRadiusMeters,
    projectPointOnSegment,
    projectPointOnSegmentWithRatio,
    queueNextSequenceStep,
    rotatePlayerBodyToward,
    scheduleAutoPilotContinuation,
    setPiecePhaseProfiles,
    shouldUseAutoPilotActiveFirstTouch,
    teams,
    ui,
    getState,
  } = deps;
  const state = createGameSimulatorEngineStateProxy(getState);

  const {
    applyBallExecutionProfile, getShotReboundClaimContext, getShotReboundClaimAdjustment,
    getAerialPresence, getAerialContestScore, getAerialFirstContactContext, getAerialFirstContactScore,
    getAerialDefensiveClearanceAngle, getAerialAttackingKnockdownAngle, getAerialControlScore,
    clearSecurePossession, getBallWinEscapeTouch, applyBallWinEscapeTouch,
    setSecurePossessionAfterBallWin, getPossessionShieldOpponents,
    setSecurePossessionAfterControlledTouch, keepSecurePossessionOnlyForOwner,
    getSecurePossessionContext, getLooseBallClaimScore, getBallContestControlScore, getBallDuelScore,
    resolveLooseBallClaim, connectBallToPlayerForNextAction, applyShotReboundControlTouch,
    keepBallPlayableForNextAction, createLooseBallSpill, getDribbleTackleCandidate,
    getDribbleFoulCandidate, completeDribbleFoulRestart, resolveDribbleDefensiveChallenge,
  } = createBallExecutionOutcomes({
    angleBetween, angleDifference, applyCommittedSnapshot, blendAngles, captureSnapshot, clamp,
    clampToPitch, clearAutoPilotReceiveMomentum, cloneSnapshot, cloneVector,
    completeLiveActionPlayersBeforeCommit, computePassLaneClarity, computeShotLaneClarity,
    computeTimeToCoverDistance, distance, finalizeCurrentActionStep, formatTime, getActionInitiator,
    getAttackDirectionSign, getAutoPilotRoleStrength, getBallTravelProgress,
    getDefensiveAggressionPreset, getFootUsageScore, getLiveDribbleSpeed, getOffensiveRoleKey,
    getOpponentGoalCenter, getOpponentPenaltySpot, getOrientationMovementProfile, getOtherTeamId,
    getPitchThreatProfile, getPlannedPossessionTeamId, getPlayerBallControlPoint, getPlayerById,
    getPlayerDecisionContext, getPlayerFacingAngle, getPlayerMagnetLabel,
    getPlayerPositionForControlPoint, getPlayerPressureLoad, getReceiveFootUsageScore,
    getReceiveOrientationScore, getShotWindowProfile, getTeamAttackAngle, getTeamAttackStyleKey,
    isGoalkeeper, isInsideOpponentBox, isInsideOwnBox, isTransitionAttackStyle, lerp, logEvent,
    normalize, normalizeAngle, pitch, placePlayerWithControlPoint, playerRadiusMeters,
    projectPointOnSegmentWithRatio, queueNextSequenceStep, rotatePlayerBodyToward,
    scheduleAutoPilotContinuation, setPiecePhaseProfiles, teams, ui, state,
  });

  const {
    resolveShotBlockCommitment, resolvePassTransitInterception,
  } = createBallInterceptionOutcomes({
    angleBetween, angleDifference, clamp, cloneVector, computeTimeToCoverDistance, distance,
    getActionInitiator, getBallFlightControlFactor, getBallTravelProgress, getCoverShadowInfluence,
    getDistanceFromOwnGoal, getOtherTeamId, getOwnGoalCenter, getPlannedPossessionTeamId,
    getPlayerBallControlPoint, getPlayerById, getPlayerFacingAngle, isGoalkeeper, isInsideOwnBox, lerp,
    normalizeAngle, pitch, projectPointOnSegment, projectPointOnSegmentWithRatio,
    rotatePlayerBodyToward, state, setSecurePossessionAfterBallWin, keepSecurePossessionOnlyForOwner,
    getSecurePossessionContext, getBallContestControlScore, createLooseBallSpill,
  });

  const {
    resolveAerialArrivalContest, shouldTriggerLandingBounce, startLandingBounceSkid,
  } = createBallAerialOutcomes({
    angleBetween, applyControlledFirstTouch, blendAngles, clamp, clampToPitch, cloneVector,
    configureBallTravelProfile, distance, getPitchSurfacePreset, getPlayerBallControlPoint,
    getPlayerFacingAngle, getTeamAttackAngle, getWeatherPreset, isAerialFlightStyle, isGoalkeeper,
    isInsideOwnBox, normalizeAngle, pitch, rotatePlayerBodyToward, state, getAerialPresence,
    getAerialFirstContactContext, getAerialFirstContactScore, getAerialDefensiveClearanceAngle,
    getAerialAttackingKnockdownAngle, getAerialControlScore, clearSecurePossession,
    keepSecurePossessionOnlyForOwner, connectBallToPlayerForNextAction, createLooseBallSpill,
  });

  function settleBallForNextAction(actionType) {
    const receiver = state.ball.receiverPlayerId ? getPlayerById(state.ball.receiverPlayerId) : null;
    const passReceiverClaimFilter =
actionType === "pass" && receiver
  ? (player) => player.id === receiver.id || player.team !== receiver.team
  : null;
    if (resolveAerialArrivalContest(actionType, receiver)) {
      if (!state.ball.ownerPlayerId) {
        keepBallPlayableForNextAction(state.ball.position, receiver, {
          preferredRadius: state.ball.controlRadius + 1,
          claimRadius: state.ball.claimRadius + 1.1,
          canClaimPlayer: passReceiverClaimFilter,
        });
      }
      return;
    }
    if (actionType === "pass" && receiver && state.restartPhase?.type !== "throwIn") {
      const receiverControlPoint = getPlayerBallControlPoint(receiver);
      const receiverContext = getPlayerDecisionContext(receiver);
      const receiverGap = distance(receiverControlPoint, state.ball.position);
      const cleanControlScore =
state.ball.executionQuality * 0.46 +
state.ball.laneClarity * 0.24 +
receiverContext.profile.technicalSecurity * 0.16 +
receiverContext.profile.pressResistance * 0.14;
      const receiveOrientationScore = getReceiveOrientationScore(receiver, state.ball.startPosition);
      const receiveFootScore = getReceiveFootUsageScore(receiver, state.ball.startPosition);
      const firstTouchQuality = clamp(
        receiverContext.profile.technicalSecurity * 0.34 +
receiverContext.profile.pressResistance * 0.22 +
receiverContext.profile.composure * 0.16 +
receiverContext.profile.decisionQuality * 0.14 +
receiveOrientationScore * 0.1 +
receiveFootScore * 0.08 -
receiverContext.pressure * 0.07,
        state.ball.targetKind === "to-feet" ? 0.52 : 0.42,
        0.98
      );
      const isPassToFeet = state.ball.targetKind === "to-feet";
      const controlThreshold = isPassToFeet ? 0.4 : 0.58;
      const nearestOpponentGap = getNearestOpponentGap(receiver, receiverControlPoint);
      const isReceiverPressed =
Number.isFinite(nearestOpponentGap) &&
(nearestOpponentGap <= 2.75 || receiverContext.pressure >= 0.52);
      const isReceiverUnderDuelPressure =
Number.isFinite(nearestOpponentGap) &&
(nearestOpponentGap <= 1.65 || receiverContext.pressure >= 0.68);
      if (
        isPassToFeet &&
!isReceiverPressed &&
receiverGap <= state.ball.controlRadius + 2.2 &&
state.ball.executionQuality >= 0.44
      ) {
        const activeFirstTouchMode = shouldUseAutoPilotActiveFirstTouch(receiver, firstTouchQuality)
          ? state.draftStep?.firstTouchMode ?? state.ball.firstTouchMode
          : "kill";
        applyControlledFirstTouch(
          receiver,
          state.ball.startPosition,
          Math.max(firstTouchQuality, 0.74),
          activeFirstTouchMode
        );
        return;
      }
      const duelRadius = isPassToFeet
        ? clamp(state.ball.controlRadius - 0.05, 1.1, 1.62)
        : state.ball.controlRadius + 1.05;
      const duelOpponents = state.players
        .filter((player) => player.team !== receiver.team)
        .map((player) => ({ player, gap: distance(player.position, receiverControlPoint) }))
        .filter((entry) => entry.gap <= duelRadius && (!isPassToFeet || isReceiverUnderDuelPressure))
        .sort((a, b) => a.gap - b.gap);
      const primaryDuel = duelOpponents[0] ?? null;
      const receiverDuelScore =
getBallDuelScore(receiver, receiverControlPoint) +
firstTouchQuality * 0.18 +
state.ball.executionQuality * 0.08;
      if (receiverGap <= state.ball.controlRadius && cleanControlScore * lerp(0.94, 1.06, receiveFootScore) >= controlThreshold) {
        if (primaryDuel) {
          const defenderDuelScore =
getBallDuelScore(primaryDuel.player, receiverControlPoint) +
(primaryDuel.player.intelligenceProfile.decisionSpeed * 0.08);
          const decisiveReceiverPressure = primaryDuel.gap <= (isPassToFeet ? 1.18 : 1.55);
          if (
            decisiveReceiverPressure &&
defenderDuelScore > receiverDuelScore + (isPassToFeet ? 0.3 : 0.12)
          ) {
            connectBallToPlayerForNextAction(primaryDuel.player, receiverControlPoint, 0.45);
            setSecurePossessionAfterBallWin(primaryDuel.player, receiver, receiverControlPoint, "tackle");
            return;
          }
          if (isPassToFeet && receiverDuelScore >= defenderDuelScore - 0.12) {
            applyControlledFirstTouch(receiver, state.ball.startPosition, firstTouchQuality, "kill");
            return;
          }
          if (Math.abs(defenderDuelScore - receiverDuelScore) <= (isPassToFeet ? 0.02 : 0.07)) {
            const duelAngle = normalizeAngle(
              angleBetween(receiver.position, receiverControlPoint) * 0.5 +
angleBetween(primaryDuel.player.position, receiverControlPoint) * 0.5
            );
            const spill = createLooseBallSpill(
              receiverControlPoint,
              duelAngle,
              clamp(1.1 + primaryDuel.gap * 0.45, 1, 3.2),
              receiver.id,
              0.03,
              {
                canClaimPlayer: passReceiverClaimFilter,
              }
            );
            if (!spill.winner) {
              keepBallPlayableForNextAction(spill.spillPoint, receiver, {
                preferredRadius: isPassToFeet ? state.ball.controlRadius + 1.15 : state.ball.controlRadius + 0.55,
                claimRadius: state.ball.claimRadius + 0.75,
                canClaimPlayer: passReceiverClaimFilter,
              });
            }
            return;
          }
        }
        const shouldSecureToFeetPass = isPassToFeet && firstTouchQuality >= 0.3;
        if (firstTouchQuality >= 0.45 || shouldSecureToFeetPass) {
          const appliedFirstTouch = applyControlledFirstTouch(
            receiver,
            state.ball.startPosition,
            firstTouchQuality,
            firstTouchQuality < 0.56 && state.ball.firstTouchMode === "auto"
              ? "kill"
              : state.ball.firstTouchMode
          );
          if (appliedFirstTouch && appliedFirstTouch !== "kill") {
            logEvent(
`${receiver.shortLabel} ${receiver.role} takes the first touch ${getFirstTouchModeLabel(appliedFirstTouch).toLowerCase()}.`
            );
          }
          return;
        }
        const incomingAngle = angleBetween(state.ball.startPosition, receiverControlPoint);
        const spillAngle = normalizeAngle(
          incomingAngle * 0.45 + getPlayerFacingAngle(receiver) * 0.55
        );
        const spillDistance = clamp(
          (1 - firstTouchQuality) * 4.2 + receiverContext.pressure * 1.25,
          0.9,
          4.8
        );
        const spillPoint = clampToPitch({
          x: receiverControlPoint.x + Math.cos(spillAngle) * spillDistance,
          y: receiverControlPoint.y + Math.sin(spillAngle) * spillDistance,
        });
        const spill = createLooseBallSpill(
          spillPoint,
          spillAngle,
          0,
          receiver.id,
          0.02,
          {
            canClaimPlayer: passReceiverClaimFilter,
          }
        );
        if (!spill.winner) {
          keepBallPlayableForNextAction(spillPoint, receiver, {
            preferredRadius: state.ball.controlRadius + 0.65,
            claimRadius: state.ball.claimRadius + 0.75,
            canClaimPlayer: passReceiverClaimFilter,
          });
        }
        return;
      }
      if (isPassToFeet) {
        if (!isReceiverPressed) {
          const activeFirstTouchMode = shouldUseAutoPilotActiveFirstTouch(receiver, firstTouchQuality)
            ? state.draftStep?.firstTouchMode ?? state.ball.firstTouchMode
            : "kill";
          applyControlledFirstTouch(
            receiver,
            state.ball.startPosition,
            Math.max(firstTouchQuality, 0.68),
            activeFirstTouchMode
          );
          return;
        }
        keepBallPlayableForNextAction(state.ball.position, receiver, {
          preferredRadius: state.ball.controlRadius + 1.45,
          claimRadius: state.ball.claimRadius + 0.8,
          canClaimPlayer: passReceiverClaimFilter,
        });
        return;
      }
    }
    const spaceRunner =
actionType === "pass" && !receiver
  ? getPlayerById(state.draftStep?.principleRunnerPlayerId)
  : null;
    const spaceClaimFilter = spaceRunner
      ? (player) => player.id === spaceRunner.id || player.team !== spaceRunner.team
      : passReceiverClaimFilter;
    const winner = resolveLooseBallClaim(
      state.ball.target,
      state.ball.claimRadius,
      receiver?.id ?? spaceRunner?.id ?? null,
      receiver ? 0.05 : spaceRunner ? 0.14 : 0,
      {
        canClaimPlayer: spaceClaimFilter,
      }
    ).player;
    if (winner) {
      connectBallToPlayerForNextAction(winner, state.ball.target, 0.4);
      return;
    }
    keepBallPlayableForNextAction(state.ball.target, receiver ?? spaceRunner, {
      preferredRadius: receiver || spaceRunner ? state.ball.controlRadius + 0.9 : state.ball.controlRadius + 0.3,
      claimRadius: state.ball.claimRadius + 0.65,
      canClaimPlayer: spaceClaimFilter,
    });
  }

  return {
    applyBallExecutionProfile,
    getLooseBallClaimScore,
    getShotReboundClaimContext,
    getShotReboundClaimAdjustment,
    getBallContestControlScore,
    getAerialPresence,
    getAerialContestScore,
    getAerialFirstContactContext,
    getAerialFirstContactScore,
    getAerialDefensiveClearanceAngle,
    getAerialAttackingKnockdownAngle,
    getAerialControlScore,
    getBallDuelScore,
    clearSecurePossession,
    getBallWinEscapeTouch,
    applyBallWinEscapeTouch,
    setSecurePossessionAfterBallWin,
    getPossessionShieldOpponents,
    setSecurePossessionAfterControlledTouch,
    keepSecurePossessionOnlyForOwner,
    getSecurePossessionContext,
    getDribbleTackleCandidate,
    getDribbleFoulCandidate,
    completeDribbleFoulRestart,
    resolveDribbleDefensiveChallenge,
    resolveLooseBallClaim,
    connectBallToPlayerForNextAction,
    applyShotReboundControlTouch,
    keepBallPlayableForNextAction,
    createLooseBallSpill,
    resolveShotBlockCommitment,
    resolvePassTransitInterception,
    resolveAerialArrivalContest,
    shouldTriggerLandingBounce,
    startLandingBounceSkid,
    settleBallForNextAction,
  };
}
