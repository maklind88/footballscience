import { createGameSimulatorCommandActionCompletions } from "./command-action-completions.mjs";
import { createGameSimulatorCommandBoundaryOutcomes } from "./command-boundary-outcomes.mjs";
import { createGameSimulatorCommandShotOutcomes } from "./command-shot-outcomes.mjs";
import { createGameSimulatorCommandTransitOutcomes } from "./command-transit-outcomes.mjs";

export function createCommandActionOutcomes({
  applyCommittedSnapshot, ballRadiusMeters, captureSnapshot, clamp, clampToPitch,
  clearSecurePossession, cloneGoalEvent, cloneSnapshot, cloneVector,
  completeLiveActionPlayersBeforeCommit, computeTimeToCoverDistance, connectBallToPlayerForNextAction,
  createLooseBallSpill, distance, formatTime, getActionInitiator, getGoalDirectionSign, getGoalLineX,
  getGoalNetDisplayPoint, getOpponentGoalSide, getOpponentPenaltySpot, getOtherTeamId,
  getPlannedPossessionTeamId, getPlayerById, getPlayerBallControlPoint, getPlayerDecisionContext,
  getPlayerMagnetLabel, isBetweenGoalPosts, isGoalkeeper, isInsideOwnBox, lerp, logEvent, pitch,
  queueNextSequenceStep, rotatePlayerBodyToward, setPiecePhaseProfiles, settleBallForNextAction,
  shouldTriggerLandingBounce, startLandingBounceSkid, teams, ui, state,
  applyLooseBallCollectControlTouch, scheduleAutoPilotContinuation, finalizeCurrentActionStep,
}) {
  const commandBoundaryOutcomes = createGameSimulatorCommandBoundaryOutcomes({
    ballRadiusMeters,
    clamp,
    getActionInitiator,
    getGoalDirectionSign,
    getGoalLineX,
    getGoalNetDisplayPoint,
    getOpponentGoalSide,
    getOtherTeamId,
    getPlannedPossessionTeamId,
    getPlayerById,
    isBetweenGoalPosts,
    lerp,
    pitch,
    state,
  });
  const {
    detectShotGoal,
    detectShotOutOfPlay,
    detectTouchlineOutOfPlay,
  } = commandBoundaryOutcomes;
  const commandShotOutcomes = createGameSimulatorCommandShotOutcomes({
    applyCommittedSnapshot,
    captureSnapshot,
    clamp,
    clampToPitch,
    clearSecurePossession,
    cloneGoalEvent,
    cloneSnapshot,
    cloneVector,
    completeLiveActionPlayersBeforeCommit,
    computeTimeToCoverDistance,
    connectBallToPlayerForNextAction,
    createLooseBallSpill,
    distance,
    finalizeCurrentActionStep,
    formatTime,
    getGoalDirectionSign,
    getOpponentPenaltySpot,
    getPlayerDecisionContext,
    getPlayerMagnetLabel,
    isGoalkeeper,
    isInsideOwnBox,
    lerp,
    logEvent,
    pitch,
    queueNextSequenceStep,
    rotatePlayerBodyToward,
    scheduleAutoPilotContinuation,
    setPiecePhaseProfiles,
    state,
    teams,
    ui,
  });
  const {
    getGoalkeeperForTeam,
    getPreferredParrySafetyPlayer,
    getGoalkeeperParryProfile,
    resolveGoalkeeperSave,
    registerGoalFlash,
    completeGoalkeeperSave,
    completeShotGoal,
    completeShotOutOfPlay,
    completeTouchlineOutOfPlay,
  } = commandShotOutcomes;
  const commandTransitOutcomes = createGameSimulatorCommandTransitOutcomes({
    captureSnapshot,
    cloneSnapshot,
    completeLiveActionPlayersBeforeCommit,
    finalizeCurrentActionStep,
    logEvent,
    queueNextSequenceStep,
    scheduleAutoPilotContinuation,
    state,
    ui,
  });
  const {
    getTransitOutcomeEventLabel,
    completeTransitOutcome,
  } = commandTransitOutcomes;
  const commandActionCompletions = createGameSimulatorCommandActionCompletions({
    applyCommittedSnapshot,
    applyLooseBallCollectControlTouch,
    cloneVector,
    completeLiveActionPlayersBeforeCommit,
    finalizeCurrentActionStep,
    formatTime,
    getPlayerBallControlPoint,
    logEvent,
    queueNextSequenceStep,
    scheduleAutoPilotContinuation,
    settleBallForNextAction,
    shouldTriggerLandingBounce,
    startLandingBounceSkid,
    state,
    ui,
  });
  const {
    completeBallTravelArrival,
    completeDribbleCarry,
    completeLooseBallRecoveryAction,
  } = commandActionCompletions;

  return {
    detectShotGoal, detectShotOutOfPlay, detectTouchlineOutOfPlay, getGoalkeeperForTeam,
    getPreferredParrySafetyPlayer, getGoalkeeperParryProfile, resolveGoalkeeperSave, registerGoalFlash,
    completeGoalkeeperSave, completeShotGoal, completeShotOutOfPlay, completeTouchlineOutOfPlay,
    getTransitOutcomeEventLabel, completeTransitOutcome, completeBallTravelArrival,
    completeDribbleCarry, completeLooseBallRecoveryAction,
  };
}
