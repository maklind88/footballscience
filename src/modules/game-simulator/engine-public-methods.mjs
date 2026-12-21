// Keep the public key order stable when engines are composed in dependency order.
export function combineEngineMethods(...engines) {
  const methods = Object.assign({}, ...engines);
  return Object.fromEntries(Object.keys(methods).sort().map(name => [name, methods[name]]));
}

// Setup and command engines also have internal helpers. Only expose the bundle's public subset.
export function publicSetup({
  applyCornerSetup, applyFreeKickSetup, applyGoalKickSetup, applyKickoffSetup, applyPenaltySetup,
  applyPhysicalProfileToPlayers, applyThrowInSetup, buildPlayerIntelligenceProfile,
  buildPlayerSprintProfile, buildPlayerTendencyProfile, createPlayer, getBallControlOffsetMeters,
  getCompetitionPhysicalLabel, getCompetitionPhysicalProfile, getCornerKickSpot,
  getFormationPositions, getKickoffDefensivePhaseKey, getKickoffSupportId, getKickoffTakerId,
  getKickoffSpot, getPlayerPositionForControlPoint, getPlayerTeamId, getPlayerTendency,
  kickoffOpeningProfiles, placePlayerWithControlPoint, resetPlayerMovementProgress,
  setTeamFormationOnPlayers,
}) {
  return {
    applyCornerSetup, applyFreeKickSetup, applyGoalKickSetup, applyKickoffSetup, applyPenaltySetup,
    applyPhysicalProfileToPlayers, applyThrowInSetup, buildPlayerIntelligenceProfile,
    buildPlayerSprintProfile, buildPlayerTendencyProfile, createPlayer, getBallControlOffsetMeters,
    getCompetitionPhysicalLabel, getCompetitionPhysicalProfile, getCornerKickSpot,
    getFormationPositions, getKickoffDefensivePhaseKey, getKickoffSupportId, getKickoffTakerId,
    getKickoffSpot, getPlayerPositionForControlPoint, getPlayerTeamId, getPlayerTendency,
    kickoffOpeningProfiles, placePlayerWithControlPoint, resetPlayerMovementProgress,
    setTeamFormationOnPlayers,
  };
}

export function publicCommands({
  getAutoPilotRoleStrength, getAutoPilotPossessionPlayer, getLooseBallRecoveryTarget,
  getSecondBallReactionAdjustment, getLooseBallRecoveryStructureAdjustment,
  getLooseBallNearestOpponent, getLooseBallCollectControlTouch, applyLooseBallCollectControlTouch,
  chooseAutoPilotLooseBallRecovery, issueLooseBallRecoveryCommand, describeAutoPilotChoice,
  planAutoPilotNextAction, cancelAutoPilotContinuation, pauseAutoPilotPlay,
  getAutoPilotContinuationContext, getAutoPilotContinuationDelay, scheduleAutoPilotContinuation,
  refreshPlannedBallActionProfile, clearBallAction, setBallOwner, issuePassLikeCommand,
  issuePassCommand, issueShotCommand, issueDribbleCommand, issueBallCommand, detectShotGoal,
  detectShotOutOfPlay, detectTouchlineOutOfPlay, getGoalkeeperForTeam, getPreferredParrySafetyPlayer,
  getGoalkeeperParryProfile, resolveGoalkeeperSave, registerGoalFlash, completeGoalkeeperSave,
  completeShotGoal, completeShotOutOfPlay, completeTouchlineOutOfPlay, updateBall, updateDribble,
  updateLooseBallRecovery, updateActionPlayers, updateSequenceActionPlayers, updateLiveActionPlayers,
  updateSequenceTransition, stepSimulation, getBallStatus, getActionTypeLabel, describeStep,
  getSequenceStartSnapshot, getSequenceFrameSnapshot, persistCurrentFrameSnapshot,
  finalizeCurrentActionStep,
}) {
  return {
    getAutoPilotRoleStrength, getAutoPilotPossessionPlayer, getLooseBallRecoveryTarget,
    getSecondBallReactionAdjustment, getLooseBallRecoveryStructureAdjustment,
    getLooseBallNearestOpponent, getLooseBallCollectControlTouch, applyLooseBallCollectControlTouch,
    chooseAutoPilotLooseBallRecovery, issueLooseBallRecoveryCommand, describeAutoPilotChoice,
    planAutoPilotNextAction, cancelAutoPilotContinuation, pauseAutoPilotPlay,
    getAutoPilotContinuationContext, getAutoPilotContinuationDelay, scheduleAutoPilotContinuation,
    refreshPlannedBallActionProfile, clearBallAction, setBallOwner, issuePassLikeCommand,
    issuePassCommand, issueShotCommand, issueDribbleCommand, issueBallCommand, detectShotGoal,
    detectShotOutOfPlay, detectTouchlineOutOfPlay, getGoalkeeperForTeam, getPreferredParrySafetyPlayer,
    getGoalkeeperParryProfile, resolveGoalkeeperSave, registerGoalFlash, completeGoalkeeperSave,
    completeShotGoal, completeShotOutOfPlay, completeTouchlineOutOfPlay, updateBall, updateDribble,
    updateLooseBallRecovery, updateActionPlayers, updateSequenceActionPlayers, updateLiveActionPlayers,
    updateSequenceTransition, stepSimulation, getBallStatus, getActionTypeLabel, describeStep,
    getSequenceStartSnapshot, getSequenceFrameSnapshot, persistCurrentFrameSnapshot,
    finalizeCurrentActionStep,
  };
}
