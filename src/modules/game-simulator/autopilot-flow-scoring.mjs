import { createGameSimulatorAutopilotPatternDiversityDecisions } from "./autopilot-pattern-diversity-decisions.mjs";
import { createGameSimulatorAutopilotFlowDecisions } from "./autopilot-flow-decisions.mjs";
import { createGameSimulatorAutopilotPressureDecisions } from "./autopilot-pressure-decisions.mjs";
import { createGameSimulatorAutopilotTransitionDecisions } from "./autopilot-transition-decisions.mjs";
import { createGameSimulatorAutopilotCarryEndProductDecisions } from "./autopilot-carry-end-product-decisions.mjs";
import { createGameSimulatorAutopilotSpacingBonusDecisions } from "./autopilot-spacing-bonus-decisions.mjs";
import { createGameSimulatorAutopilotIntentionModelDecisions } from "./autopilot-intention-model-decisions.mjs";
import { createGameSimulatorAutopilotCandidatePrincipleMetricsDecisions } from "./autopilot-candidate-principle-metrics-decisions.mjs";

export function createAutopilotFlowScoring({
  chooseScoredCandidateWithVariation, clamp, clampToPitch, cloneVector, computePassLaneClarity,
  distance, getActionSpaceValue, getActionThreatGain, getAttackDirectionSign, getAttackingDepth,
  getAttackingGameSpaceProfile, getAttackingThirdKey, getAutoPilotRoleStrength,
  getAutoPilotShotTarget, getCarryLaneOpenSpaceScore, getForwardFacingSpaceTwoContext,
  getForwardProgressionWindow, getNearestOpponentGapInCarryLane, getNearestOpponentGapToPoint,
  getOffensiveRoleKey, getOpponentDensityAtPoint, getOpponentGoalCenter, getOpponentPressureAtPoint,
  getPitchLaneIndex, getPitchLaneKey, getPitchThreatProfile, getPlayerBallControlPoint, getPlayerById,
  getPlayerMagnetLabel, getPlayerPressureLoad, getPlayerTendency, getPossessionRhythmContext,
  getRecentPossessionSteps, getRecordedStepDuration, getRecordedStepPossessionTeamId,
  getShotWindowProfile, getTeamDensityAtPoint, getTeamSupportCountAroundPoint, isGoalkeeper,
  isPassReceiverOffside, lerp, pitch, teams, state, getRecentLaneRepeatCount, isFrontLineRole,
  isSupportRole, getAutoPilotFlowContext, getLastAutoPrincipleSet, principleSetIncludes,
  isTransitionAttackStyle, getAutoPilotRegainContext, getAutoPilotCandidatePattern,
  getRecordedStepPattern, getRecordedStepActorIds, getOpponentBlockReadProfile, uniquePrincipleLabels,
  getWideSideSign, isWidePrincipleZone,
}) {
  const autoPilotTransitionDecisions = createGameSimulatorAutopilotTransitionDecisions({
    clamp,
    clampToPitch,
    cloneVector,
    computePassLaneClarity,
    distance,
    getActionSpaceValue,
    getAttackDirectionSign,
    getAttackingDepth,
    getAutoPilotRegainContext,
    getAutoPilotRoleStrength,
    getCarryLaneOpenSpaceScore,
    getNearestOpponentGapInCarryLane,
    getOffensiveRoleKey,
    getOpponentDensityAtPoint,
    getOpponentPressureAtPoint,
    getPitchLaneIndex,
    getPitchThreatProfile,
    getPlayerById,
    getPlayerPressureLoad,
    getRecentPossessionSteps,
    getRecordedStepActorIds,
    getRecordedStepDuration,
    getRecordedStepPattern,
    getRecordedStepPossessionTeamId,
    getTeamSupportCountAroundPoint,
    isFrontLineRole,
    isGoalkeeper,
    isSupportRole,
    isTransitionAttackStyle,
    lerp,
    pitch,
    state,
    teams,
    uniquePrincipleLabels,
  });
  const {
    getAutoPilotRecoveryFirstActionContext,
    getAutoPilotRecoveryFirstActionAdjustment,
    getAutoPilotPostRecoveryPhaseContext,
    getAutoPilotPostRecoveryPhaseAdjustment,
    getAutoPilotTransitionNumbersContext,
    getAutoPilotTransitionNumbersAdjustment,
  } = autoPilotTransitionDecisions;
  const autoPilotPressureDecisions = createGameSimulatorAutopilotPressureDecisions({
    chooseScoredCandidateWithVariation,
    clamp,
    clampToPitch,
    computePassLaneClarity,
    distance,
    getActionSpaceValue,
    getAttackDirectionSign,
    getAttackingGameSpaceProfile,
    getAutoPilotRoleStrength,
    getCarryLaneOpenSpaceScore,
    getNearestOpponentGapInCarryLane,
    getNearestOpponentGapToPoint,
    getOffensiveRoleKey,
    getOpponentBlockReadProfile,
    getOpponentDensityAtPoint,
    getOpponentPressureAtPoint,
    getPitchLaneIndex,
    getPitchLaneKey,
    getPitchThreatProfile,
    getPlayerBallControlPoint,
    getPlayerMagnetLabel,
    getPlayerPressureLoad,
    getTeamDensityAtPoint,
    getWideSideSign,
    isFrontLineRole,
    isGoalkeeper,
    isPassReceiverOffside,
    isWidePrincipleZone,
    lerp,
    pitch,
    state,
    teams,
    uniquePrincipleLabels,
  });
  const {
    getAutoPilotPressureEscapeContext,
    buildAutoPilotPressureTrapEscapeCandidate,
    getAutoPilotPressureEscapeAdjustment,
  } = autoPilotPressureDecisions;
  const autoPilotPatternDiversityDecisions = createGameSimulatorAutopilotPatternDiversityDecisions({
    clamp,
    distance,
    getAttackingThirdKey,
    getAutoPilotCandidatePattern,
    getPitchLaneIndex,
    getPitchLaneKey,
    getPitchThreatProfile,
    getPlayerPressureLoad,
    getPlayerTendency,
    getRecentLaneRepeatCount,
    getRecentPossessionSteps,
    getRecordedStepDuration,
    getRecordedStepPattern,
    isTransitionAttackStyle,
    uniquePrincipleLabels,
  });
  const {
    getAutoPilotPatternDiversityAdjustment,
    getAutoPilotRepetitionPenalty,
  } = autoPilotPatternDiversityDecisions;
  const autoPilotFlowDecisions = createGameSimulatorAutopilotFlowDecisions({
    clamp,
    distance,
    getActionSpaceValue,
    getAttackDirectionSign,
    getAutoPilotFlowContext,
    getAutoPilotRegainContext,
    getForwardProgressionWindow,
    getLastAutoPrincipleSet,
    getOffensiveRoleKey,
    getPitchLaneKey,
    getPlayerById,
    getPossessionRhythmContext,
    isFrontLineRole,
    isSupportRole,
    principleSetIncludes,
    teams,
  });
  const {
    getAutoPilotFlowAdjustment,
  } = autoPilotFlowDecisions;
  const autoPilotCarryEndProductDecisions = createGameSimulatorAutopilotCarryEndProductDecisions({
    clamp,
    distance,
    getActionSpaceValue,
    getAttackDirectionSign,
    getAttackingDepth,
    getAutoPilotFlowContext,
    getAutoPilotRoleStrength,
    getAutoPilotShotTarget,
    getLastAutoPrincipleSet,
    getOpponentGoalCenter,
    getPitchLaneKey,
    getPitchThreatProfile,
    getPlayerPressureLoad,
    getShotWindowProfile,
    principleSetIncludes,
    state,
    uniquePrincipleLabels,
  });
  const {
    getAutoPilotCarryEndProductContext,
    getAutoPilotCarryEndProductAdjustment,
  } = autoPilotCarryEndProductDecisions;
  const autoPilotSpacingBonusDecisions = createGameSimulatorAutopilotSpacingBonusDecisions({
    clamp,
    distance,
    getAttackDirectionSign,
    getAttackingThirdKey,
    getPitchLaneIndex,
    getPitchLaneKey,
    getRecentLaneRepeatCount,
  });
  const {
    getAutoPilotSpacingBonus,
  } = autoPilotSpacingBonusDecisions;
  const autoPilotIntentionModelDecisions = createGameSimulatorAutopilotIntentionModelDecisions({
    clamp,
    getAttackingDepth,
    getAutoPilotFlowContext,
    getAutoPilotRegainContext,
    getForwardFacingSpaceTwoContext,
    getForwardProgressionWindow,
    getOffensiveRoleKey,
    getPlayerTendency,
    getPossessionRhythmContext,
    teams,
  });
  const {
    mergeIntentionWeights,
    getAutoPilotIntentionModel,
  } = autoPilotIntentionModelDecisions;
  const autoPilotCandidatePrincipleMetricsDecisions = createGameSimulatorAutopilotCandidatePrincipleMetricsDecisions({
    clamp,
    distance,
    getActionSpaceValue,
    getActionThreatGain,
    getAttackDirectionSign,
    getAttackingDepth,
    getOffensiveRoleKey,
    getOpponentGoalCenter,
    getPitchLaneIndex,
    getPitchLaneKey,
    getPitchThreatProfile,
    getPlayerById,
    getPlayerPressureLoad,
    getPlayerTendency,
    pitch,
    teams,
  });
  const {
    getAutoPilotCandidatePrincipleMetrics,
  } = autoPilotCandidatePrincipleMetricsDecisions;

  return {
    getAutoPilotRecoveryFirstActionContext, getAutoPilotRecoveryFirstActionAdjustment,
    getAutoPilotPostRecoveryPhaseContext, getAutoPilotPostRecoveryPhaseAdjustment,
    getAutoPilotTransitionNumbersContext, getAutoPilotTransitionNumbersAdjustment,
    getAutoPilotPressureEscapeContext, buildAutoPilotPressureTrapEscapeCandidate,
    getAutoPilotPressureEscapeAdjustment, getAutoPilotPatternDiversityAdjustment,
    getAutoPilotRepetitionPenalty, getAutoPilotFlowAdjustment, getAutoPilotCarryEndProductContext,
    getAutoPilotCarryEndProductAdjustment, getAutoPilotSpacingBonus, mergeIntentionWeights,
    getAutoPilotIntentionModel, getAutoPilotCandidatePrincipleMetrics,
  };
}
