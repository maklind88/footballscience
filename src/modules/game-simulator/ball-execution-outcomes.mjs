import { createGameSimulatorBallResolutionAerialContest } from "./ball-resolution-aerial-contest.mjs";
import { createGameSimulatorBallResolutionDribbleChallenges } from "./ball-resolution-dribble-challenges.mjs";
import { createGameSimulatorBallResolutionLooseBall } from "./ball-resolution-loose-ball.mjs";
import { createGameSimulatorBallResolutionSecurePossession } from "./ball-resolution-secure-possession.mjs";
import { createGameSimulatorBallResolutionShotRebounds } from "./ball-resolution-shot-rebounds.mjs";

export function createBallExecutionOutcomes({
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
}) {
  function applyBallExecutionProfile(actionType, initiator, target, ballProfile = null) {
    const laneClarity =
  actionType === "pass"
    ? computePassLaneClarity(initiator, target)
    : actionType === "shot"
      ? computeShotLaneClarity(initiator, target)
      : 0.84;
    const context = initiator ? getPlayerDecisionContext(initiator) : null;
    const footExecutionScore =
  initiator && target
    ? getFootUsageScore(initiator, angleBetween(initiator.position, target))
    : 0.84;
    const shotWindow =
  actionType === "shot" && initiator
    ? getShotWindowProfile(initiator, getPlayerBallControlPoint(initiator), target)
    : null;
    const executionQuality = clamp(
      initiator && context
        ? (actionType === "shot"
          ? 0.22 * context.profile.decisionQuality +
  0.28 * context.profile.technicalSecurity +
  0.2 * context.profile.executionUnderPressure +
  0.12 * context.profile.composure +
  0.08 * footExecutionScore +
  0.12 * laneClarity +
  0.12 * (shotWindow?.angleQuality ?? 0.42) +
  0.08 * (shotWindow?.goalkeeperOpenness ?? 0.5) -
  context.pressure * 0.12 -
  (shotWindow?.blockRisk ?? 0) * 0.08
          : 0.26 * context.profile.decisionQuality +
  0.32 * context.profile.technicalSecurity +
  0.24 * context.profile.executionUnderPressure +
  0.1 * context.profile.composure +
  0.06 * footExecutionScore +
  0.08 * laneClarity -
  context.pressure * 0.08)
        : 0.76,
      0.42,
      0.98
    );
    const targetKind = ballProfile?.targetKind ?? null;
    const claimBase = targetKind === "into-space" ? 2.15 : 1.8;
    const claimCeiling = targetKind === "into-space"
      ? actionType === "shot" ? 6 : 5.2
      : actionType === "shot" ? 5.8 : 4.8;
    const claimRadius = clamp(
      claimBase + (1 - executionQuality) * (actionType === "shot" ? 4.2 : 3.2),
      1.6,
      claimCeiling
    );
    const controlBase = targetKind === "to-feet" ? 0.82 : 0.68;
    const controlRadius = clamp(
      controlBase + executionQuality * 1.4 + laneClarity * 0.55,
      0.8,
      targetKind === "to-feet" ? 2.3 : 2.55
    );
    state.ball.laneClarity = laneClarity;
    state.ball.executionQuality = executionQuality;
    state.ball.claimRadius = claimRadius;
    state.ball.controlRadius = controlRadius;
  }
  const {
    getShotReboundClaimContext,
    getShotReboundClaimAdjustment,
  } = createGameSimulatorBallResolutionShotRebounds({
    clamp,
    distance,
    getActionInitiator,
    getOrientationMovementProfile,
    getOtherTeamId,
    getPitchThreatProfile,
    getPlannedPossessionTeamId,
    getPlayerById,
    getPlayerDecisionContext,
    getPlayerMagnetLabel,
    getTeamAttackAngle,
    isGoalkeeper,
    isInsideOpponentBox,
    isInsideOwnBox,
    pitch,
    state,
  });
  const {
    getAerialPresence,
    getAerialContestScore,
    getAerialFirstContactContext,
    getAerialFirstContactScore,
    getAerialDefensiveClearanceAngle,
    getAerialAttackingKnockdownAngle,
    getAerialControlScore,
  } = createGameSimulatorBallResolutionAerialContest({
    angleBetween,
    angleDifference,
    blendAngles,
    clamp,
    computeTimeToCoverDistance,
    distance,
    getActionInitiator,
    getOffensiveRoleKey,
    getOpponentGoalCenter,
    getOpponentPenaltySpot,
    getOrientationMovementProfile,
    getOtherTeamId,
    getPitchThreatProfile,
    getPlayerById,
    getPlayerDecisionContext,
    getPlayerFacingAngle,
    getPlayerMagnetLabel,
    getReceiveFootUsageScore,
    getReceiveOrientationScore,
    getTeamAttackAngle,
    isGoalkeeper,
    isInsideOpponentBox,
    isInsideOwnBox,
    lerp,
    normalizeAngle,
    pitch,
    state,
    teams,
  });
  const {
    clearSecurePossession,
    getBallWinEscapeTouch,
    applyBallWinEscapeTouch,
    setSecurePossessionAfterBallWin,
    getPossessionShieldOpponents,
    setSecurePossessionAfterControlledTouch,
    keepSecurePossessionOnlyForOwner,
    getSecurePossessionContext,
  } = createGameSimulatorBallResolutionSecurePossession({
    angleBetween,
    clamp,
    clampToPitch,
    cloneVector,
    distance,
    getAttackDirectionSign,
    getOffensiveRoleKey,
    getPlayerBallControlPoint,
    getPlayerDecisionContext,
    getPlayerPositionForControlPoint,
    getPlayerPressureLoad,
    getTeamAttackStyleKey,
    isGoalkeeper,
    isTransitionAttackStyle,
    lerp,
    normalize,
    pitch,
    state,
    teams,
  });
  const {
    getLooseBallClaimScore,
    getBallContestControlScore,
    getBallDuelScore,
    resolveLooseBallClaim,
    connectBallToPlayerForNextAction,
    applyShotReboundControlTouch,
    keepBallPlayableForNextAction,
    createLooseBallSpill,
  } = createGameSimulatorBallResolutionLooseBall({
    angleBetween,
    blendAngles,
    clamp,
    clampToPitch,
    clearAutoPilotReceiveMomentum,
    clearSecurePossession,
    cloneVector,
    computeTimeToCoverDistance,
    distance,
    getActionInitiator,
    getAutoPilotRoleStrength,
    getOpponentGoalCenter,
    getOpponentPenaltySpot,
    getOffensiveRoleKey,
    getOrientationMovementProfile,
    getOtherTeamId,
    getPlayerBallControlPoint,
    getPlayerById,
    getPlayerDecisionContext,
    getPlayerMagnetLabel,
    getPlayerPressureLoad,
    getShotReboundClaimAdjustment,
    getShotReboundClaimContext,
    getTeamAttackAngle,
    isGoalkeeper,
    isInsideOpponentBox,
    keepSecurePossessionOnlyForOwner,
    lerp,
    normalizeAngle,
    pitch,
    placePlayerWithControlPoint,
    rotatePlayerBodyToward,
    setSecurePossessionAfterControlledTouch,
    state,
    teams,
  });
  const {
    getDribbleTackleCandidate,
    getDribbleFoulCandidate,
    completeDribbleFoulRestart,
    resolveDribbleDefensiveChallenge,
  } = createGameSimulatorBallResolutionDribbleChallenges({
    angleBetween,
    applyCommittedSnapshot,
    captureSnapshot,
    clamp,
    cloneSnapshot,
    cloneVector,
    completeLiveActionPlayersBeforeCommit,
    computeTimeToCoverDistance,
    connectBallToPlayerForNextAction,
    distance,
    finalizeCurrentActionStep,
    formatTime,
    getBallDuelScore,
    getBallTravelProgress,
    getDefensiveAggressionPreset,
    getLiveDribbleSpeed,
    getPlayerById,
    getPlayerDecisionContext,
    getSecurePossessionContext,
    isGoalkeeper,
    isInsideOpponentBox,
    logEvent,
    normalizeAngle,
    playerRadiusMeters,
    projectPointOnSegmentWithRatio,
    queueNextSequenceStep,
    scheduleAutoPilotContinuation,
    setPiecePhaseProfiles,
    clearSecurePossession,
    setSecurePossessionAfterBallWin,
    state,
    teams,
    ui,
  });

  return {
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
  };
}
