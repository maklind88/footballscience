import { createActionSpaceFieldMetrics } from "./action-space-field-metrics.mjs";
import { createActionSpaceReceptionMetrics } from "./action-space-reception-metrics.mjs";
import { createGameSimulatorEngineStateProxy } from "./engine-state-proxy.mjs";

export function createGameSimulatorActionSpaceMetrics(deps = {}) {
  const {
    angleBetween,
    angleDifference,
    autoBallProfiles,
    autoDribbleProfiles,
    ballRadiusMeters,
    blendAngles,
    buildPlayerIntelligenceProfile,
    clamp,
    clampToPitch,
    cloneVector,
    computeTimeToCoverDistance,
    defensiveAggressionPresets,
    distance,
    firstTouchModes,
    getActionSpeed,
    getAutoPilotFlowContext,
    getAutoPilotRoleStrength,
    getBallAwareBodyAngle,
    getBallControlOffsetMeters,
    getBallOwner,
    getCompetitionPhysicalProfile,
    getDefensiveAutopilotLineKey,
    getDefensivePhaseKey,
    getFootUsageScore,
    getGoalkeeperForTeam,
    getNearestOpponentGap,
    getOffensiveAutopilotProfile,
    getOffensiveRoleKey,
    getOtherTeamId,
    getPitchLaneIndex,
    getPitchLaneKey,
    getPlannedPossessionTeamId,
    getPlayerBallControlPoint,
    getPlayerById,
    getPlayerDecisionContext,
    getPlayerFacingAngle,
    getPlayerMagnetLabel,
    getPlayerPressureLoad,
    getPlayerTendency,
    getTeamAttackAngle,
    getTeamSupportCountAroundPoint,
    getWideSideSign,
    isFrontLineRole,
    isSupportRole,
    keepSecurePossessionOnlyForOwner,
    lerp,
    moveTowards,
    normalize,
    normalizeAngle,
    pitch,
    pitchSurfacePresets,
    playerRadiusMeters,
    projectPointOnSegmentWithRatio,
    rotatePlayerBodyTowardAngle,
    setSecurePossessionAfterControlledTouch,
    subtract,
    teams,
    uniquePrincipleLabels,
    vec,
    weatherPresets,
    getState,
  } = deps;
  const state = createGameSimulatorEngineStateProxy(getState);

  function getRemainingBallDistance() {
    if (state.ball.trackDistanceTotal > 0 && (state.ball.actionType !== "dribble" || state.ball.dribblePath)) {
      return Math.max(0, state.ball.trackDistanceTotal - state.ball.trackDistanceCovered);
    }
    return distance(state.ball.position, state.ball.target);
  }
  function hasBallAction() {
    return state.ball.actionType !== null && (getRemainingBallDistance() > 0.05 || state.ball.inTransit);
  }
  function getActionOrigin(player) {
    return player.actionOrigin ?? player.position;
  }
  function getProjectedActionDuration() {
    if (state.sequence.phase === "transition" && state.sequence.transition) {
      return state.sequence.transition.duration;
    }
    if (!hasBallAction()) {
      return 0;
    }
    return state.ball.elapsedTravelTime + getRemainingBallTravelTime();
  }
  function getCurrentActionDuration() {
    if (state.sequence.phase === "transition" && state.sequence.transition) {
      return state.sequence.transition.elapsed;
    }
    return hasBallAction() ? state.ball.elapsedTravelTime : 0;
  }
  function getActionInitiator() {
    if (state.ball.actionType === "dribble") {
      return getPlayerById(state.ball.carrierPlayerId ?? state.ball.initiatorPlayerId);
    }
    return getPlayerById(state.ball.initiatorPlayerId);
  }
  const {
    getAttackDirectionSign, getAttackingDepth, getOpponentGoalCenter, getDepthZoneKey,
    getDepthZoneLabel, getLaneLabel, getGoldenZoneScore, isGoldenZone, getMedianNumber,
    getDepthQuantile, getOpponentLineDepthsForAttackingTeam, getAttackingGameSpaceProfile,
    getPitchSpaceProfile, getPitchThreatProfile, getOpponentPressureAtPoint,
    getNearestOpponentGapToPoint, getOpponentsBypassedByAction, getFootballSpacePriority,
    getActionSpaceValue, getOrientationTurnDelay, getOrientationMovementProfile,
    getCoverShadowInfluence, getReceiveOrientationScore, getBestReceiveBodyAngle,
    getReceiveFootUsageScore, applyBestReceiveBodyAngle, getOpponentGoalSide, getGoalLineX,
    getGoalDirectionSign, isBetweenGoalPosts, getGoalNetDisplayPoint, resolveShotTarget,
    getOwnGoalCenter, getOpponentPenaltySpot, getSecondLastOpponentLineX, getOffsideInfo,
    isPassReceiverOffside, isWideChannel, isBylineZone, isInsideOpponentBox, isInsideOwnBox,
    isCutbackTarget, isGoalkeeper, getTeamDensityAtPoint, getOpponentDensityAtPoint,
    getSpaceDominanceProfile, getAutoPilotSpaceDominanceAdjustment, getBallProfileDistanceRatio,
    getPitchSurfacePreset, getWeatherPreset, getDefensiveAggressionPreset, isAerialFlightStyle,
    getFlightStyleLabel, resolveBallCurveDirection, getBallTravelProgress, getBallTravelPoint,
    materializeBallProfile, getManualBallProfile, getDribbleRoleFamily, resolveAutoDribbleProfile,
    getNearestOpponentGapInCarryLane, getCarryLaneOpenSpaceScore, getCarryRunwayRoleCap,
    getCarryRunwayProfile, getRunwayCarryTarget, getBreakawayCarryTarget, getOpenGrassCarryContext,
    getQuadraticPoint, buildSampledCurvePath, getSampledPathPoint, buildDribbleCarryPath,
    getDribbleCarryPathPoint, setDribbleCarryPathForBall, getLiveDribbleSpeed, resolveAutoBallProfile,
    resolveBallActionProfile, resolveRecordedStepProfile, applyResolvedBallProfile, getBallProfileLabel,
    getDisplayedBallSpeed, getRemainingBallTravelTime, updateBallFlightHeight,
    getBallFlightControlFactor, getActionThreatGain, isPlayerFacingForward,
    getForwardFacingSpaceTwoContext, getAutoPilotSpaceTwoAdvantageAdjustment,
    getForwardProgressionWindow,
  } = createActionSpaceFieldMetrics({
    angleBetween, angleDifference, autoBallProfiles, autoDribbleProfiles, blendAngles,
    buildPlayerIntelligenceProfile, clamp, clampToPitch, cloneVector, defensiveAggressionPresets,
    distance, getActionSpeed, getAutoPilotRoleStrength, getBallOwner, getCompetitionPhysicalProfile,
    getDefensiveAutopilotLineKey, getDefensivePhaseKey, getFootUsageScore, getOffensiveAutopilotProfile,
    getOffensiveRoleKey, getOtherTeamId, getPitchLaneKey, getPlannedPossessionTeamId,
    getPlayerBallControlPoint, getPlayerById, getPlayerDecisionContext, getPlayerFacingAngle,
    getPlayerMagnetLabel, getPlayerPressureLoad, getPlayerTendency, getTeamAttackAngle, getWideSideSign,
    isFrontLineRole, lerp, moveTowards, normalize, normalizeAngle, pitch, pitchSurfacePresets,
    projectPointOnSegmentWithRatio, subtract, teams, uniquePrincipleLabels, vec, weatherPresets, state,
    getRemainingBallDistance, hasBallAction,
  });

  const {
    getPotentialPassReceiverAtTarget, getPassLaneRiskProfile, computePassLaneClarity,
    getAutoPilotGameSpaceAdjustment, getAutoPilotSpatialDecisionAdjustment, getGoalMouthTarget,
    getShotAngleQuality, getShotBlockRisk, getGoalkeeperTargetOpenness, computeShotLaneClarity,
    getShotWindowProfile, getDeterministicShotNoise, resolveExecutedShotTarget, getFirstTouchModeLabel,
    resolveFirstTouchMode, getFirstTouchDirectionAngle, getFirstTouchDistance,
    clearAutoPilotReceiveMomentum, setAutoPilotReceiveMomentum, getAutoPilotReceiveMomentum,
    getAutoPilotReceiveMomentumAdjustment, getAutoPilotFirstActionAfterReceiveAdjustment,
    getAutoPilotReceiveFlowContext, getAutoPilotReceiveFlowAdjustment,
    getReceiveContinuationCarryTarget, buildAutoPilotReceiveContinuationCandidate,
    applyControlledFirstTouch, shouldUseAutoPilotActiveFirstTouch,
  } = createActionSpaceReceptionMetrics({
    angleBetween, angleDifference, ballRadiusMeters, blendAngles, clamp, clampToPitch, cloneVector,
    computeTimeToCoverDistance, distance, firstTouchModes, getAutoPilotFlowContext,
    getAutoPilotRoleStrength, getBallControlOffsetMeters, getFootUsageScore, getGoalkeeperForTeam,
    getNearestOpponentGap, getOffensiveRoleKey, getOtherTeamId, getPitchLaneIndex, getPitchLaneKey,
    getPlayerBallControlPoint, getPlayerById, getPlayerDecisionContext, getPlayerFacingAngle,
    getPlayerMagnetLabel, getPlayerPressureLoad, getPlayerTendency, getTeamAttackAngle,
    getTeamSupportCountAroundPoint, isFrontLineRole, isSupportRole, keepSecurePossessionOnlyForOwner,
    lerp, normalizeAngle, pitch, playerRadiusMeters, projectPointOnSegmentWithRatio,
    rotatePlayerBodyTowardAngle, setSecurePossessionAfterControlledTouch, teams, uniquePrincipleLabels,
    state, getAttackDirectionSign, getAttackingDepth, getOpponentGoalCenter,
    getAttackingGameSpaceProfile, getPitchSpaceProfile, getPitchThreatProfile, getActionSpaceValue,
    getCoverShadowInfluence, getBestReceiveBodyAngle, getOpponentGoalSide, getGoalLineX,
    getGoalDirectionSign, isPassReceiverOffside, isWideChannel, isGoalkeeper, getTeamDensityAtPoint,
    getOpponentDensityAtPoint, isAerialFlightStyle, getNearestOpponentGapInCarryLane,
    getCarryLaneOpenSpaceScore, resolveAutoBallProfile, isPlayerFacingForward,
    getForwardProgressionWindow,
  });

  function getLiveBallFocusPoint() {
    if (!state.ball.inTransit) {
      const owner = getBallOwner();
      if (owner) {
        return getPlayerBallControlPoint(owner);
      }
    }
    return state.ball.position;
  }
  function getSpacePassTargetPoint() {
    if (state.ball.actionType === "pass" && !state.ball.receiverPlayerId && state.ball.target) {
      return state.ball.target;
    }
    if (state.draftStep?.actionType === "pass" && !state.draftStep.receiverPlayerId && state.draftStep.target) {
      return state.draftStep.target;
    }
    return null;
  }
  function getPlayerOrientationFocus(player) {
    const liveBallPoint = getLiveBallFocusPoint();
    const spacePassTarget = getSpacePassTargetPoint();
    if (!player || !spacePassTarget) {
      return {
        point: liveBallPoint,
        influenceRange: 11.5,
      };
    }
    const distanceToTarget = distance(player.position, spacePassTarget);
    const distanceToLiveBall = distance(player.position, liveBallPoint);
    const shouldPrioritizeTargetSpace =
distanceToTarget <= 15.5 ||
distanceToTarget <= distanceToLiveBall + 2.4;
    return {
      point: shouldPrioritizeTargetSpace ? spacePassTarget : liveBallPoint,
      influenceRange: shouldPrioritizeTargetSpace ? 14.5 : 11.5,
    };
  }
  function getActiveMovementTarget(playerId) {
    if (state.sequence.isPlaying && state.sequence.phase === "action" && state.sequence.actionTargets?.has(playerId)) {
      return state.sequence.actionTargets.get(playerId);
    }
    if (state.sequence.isPlaying && state.sequence.phase === "transition" && state.sequence.transition?.playerTargets?.has(playerId)) {
      return state.sequence.transition.playerTargets.get(playerId).end;
    }
    if (state.isRunning && state.activeActionTargets?.has(playerId)) {
      return state.activeActionTargets.get(playerId);
    }
    return null;
  }
  function isPlayerReservedForReceiveShape(player) {
    if (!player) {
      return false;
    }
    if (state.ball.actionType === "pass" && state.ball.receiverPlayerId === player.id) {
      return true;
    }
    if (state.draftStep?.actionType === "pass" && state.draftStep.receiverPlayerId === player.id) {
      return true;
    }
    if (state.sequence.isPlaying && state.sequence.phase === "action") {
      const step = state.sequence.steps[state.sequence.playbackIndex];
      if (step?.actionType === "pass" && step.receiverPlayerId === player.id) {
        return true;
      }
    }
    return false;
  }
  function applyNearbyBallOrientation(dt) {
    const isLivePhase = state.isRunning || state.sequence.isPlaying;
    const draggedPlayerIds = new Set(
      state.drag?.type === "player"
        ? state.drag.playerIds ?? [state.drag.playerId].filter(Boolean)
        : []
    );
    state.players.forEach((player) => {
      if (draggedPlayerIds.has(player.id)) {
        return;
      }
      if (state.ball.ownerPlayerId === player.id || state.ball.carrierPlayerId === player.id) {
        return;
      }
      if (isPlayerReservedForReceiveShape(player)) {
        return;
      }
      const activeMovementTarget = getActiveMovementTarget(player.id);
      if (activeMovementTarget && distance(player.position, activeMovementTarget) > 0.08) {
        return;
      }
      const { point: focusPoint, influenceRange } = getPlayerOrientationFocus(player);
      if (!focusPoint) {
        return;
      }
      const distanceToBall = distance(player.position, focusPoint);
      const proximity = clamp(1 - (distanceToBall - 2.2) / influenceRange, 0, 1);
      if (proximity <= 0.001) {
        return;
      }
      const blend = clamp(
        dt * (isLivePhase ? 0.42 + proximity * 1.15 : 0.7 + proximity * 2.2),
        0,
        isLivePhase ? 0.07 : 0.12
      );
      const desiredAngle = getBallAwareBodyAngle(player, focusPoint);
      const maxTurn = dt * (isLivePhase ? 0.58 + proximity * 1.05 : 0.95 + proximity * 1.8);
      rotatePlayerBodyTowardAngle(player, desiredAngle, blend, maxTurn);
    });
  }


  return {
    getRemainingBallDistance,
    hasBallAction,
    getActionOrigin,
    getProjectedActionDuration,
    getCurrentActionDuration,
    getActionInitiator,
    getOrientationTurnDelay,
    getOrientationMovementProfile,
    getCoverShadowInfluence,
    getReceiveOrientationScore,
    getBestReceiveBodyAngle,
    getReceiveFootUsageScore,
    applyBestReceiveBodyAngle,
    getFirstTouchModeLabel,
    resolveFirstTouchMode,
    getFirstTouchDirectionAngle,
    getFirstTouchDistance,
    clearAutoPilotReceiveMomentum,
    setAutoPilotReceiveMomentum,
    getAutoPilotReceiveMomentum,
    getAutoPilotReceiveMomentumAdjustment,
    getAutoPilotFirstActionAfterReceiveAdjustment,
    getAutoPilotReceiveFlowContext,
    getAutoPilotReceiveFlowAdjustment,
    getReceiveContinuationCarryTarget,
    buildAutoPilotReceiveContinuationCandidate,
    applyControlledFirstTouch,
    shouldUseAutoPilotActiveFirstTouch,
    getLiveBallFocusPoint,
    getSpacePassTargetPoint,
    getPlayerOrientationFocus,
    getActiveMovementTarget,
    isPlayerReservedForReceiveShape,
    applyNearbyBallOrientation,
    getPotentialPassReceiverAtTarget,
    getPassLaneRiskProfile,
    computePassLaneClarity,
    getGoalMouthTarget,
    getShotAngleQuality,
    getShotBlockRisk,
    getGoalkeeperTargetOpenness,
    computeShotLaneClarity,
    getShotWindowProfile,
    getDeterministicShotNoise,
    resolveExecutedShotTarget,
    getAttackDirectionSign,
    getAttackingDepth,
    getOpponentGoalCenter,
    getDepthZoneKey,
    getDepthZoneLabel,
    getLaneLabel,
    getGoldenZoneScore,
    isGoldenZone,
    getMedianNumber,
    getDepthQuantile,
    getOpponentLineDepthsForAttackingTeam,
    getAttackingGameSpaceProfile,
    getPitchSpaceProfile,
    getPitchThreatProfile,
    getOpponentPressureAtPoint,
    getNearestOpponentGapToPoint,
    getOpponentsBypassedByAction,
    getFootballSpacePriority,
    getActionSpaceValue,
    getTeamDensityAtPoint,
    getOpponentDensityAtPoint,
    getSpaceDominanceProfile,
    getAutoPilotSpaceDominanceAdjustment,
    getAutoPilotGameSpaceAdjustment,
    getAutoPilotSpatialDecisionAdjustment,
    getActionThreatGain,
    isPlayerFacingForward,
    getForwardFacingSpaceTwoContext,
    getAutoPilotSpaceTwoAdvantageAdjustment,
    getForwardProgressionWindow,
    getOpponentGoalSide,
    getGoalLineX,
    getGoalDirectionSign,
    isBetweenGoalPosts,
    getGoalNetDisplayPoint,
    resolveShotTarget,
    getOwnGoalCenter,
    getOpponentPenaltySpot,
    getSecondLastOpponentLineX,
    getOffsideInfo,
    isPassReceiverOffside,
    isWideChannel,
    isBylineZone,
    isInsideOpponentBox,
    isInsideOwnBox,
    isCutbackTarget,
    isGoalkeeper,
    getBallProfileDistanceRatio,
    getPitchSurfacePreset,
    getWeatherPreset,
    getDefensiveAggressionPreset,
    isAerialFlightStyle,
    getFlightStyleLabel,
    resolveBallCurveDirection,
    getBallTravelProgress,
    getBallTravelPoint,
    materializeBallProfile,
    getManualBallProfile,
    getDribbleRoleFamily,
    resolveAutoDribbleProfile,
    getNearestOpponentGapInCarryLane,
    getCarryLaneOpenSpaceScore,
    getCarryRunwayRoleCap,
    getCarryRunwayProfile,
    getRunwayCarryTarget,
    getBreakawayCarryTarget,
    getOpenGrassCarryContext,
    getQuadraticPoint,
    buildSampledCurvePath,
    getSampledPathPoint,
    buildDribbleCarryPath,
    getDribbleCarryPathPoint,
    setDribbleCarryPathForBall,
    getLiveDribbleSpeed,
    resolveAutoBallProfile,
    resolveBallActionProfile,
    resolveRecordedStepProfile,
    applyResolvedBallProfile,
    getBallProfileLabel,
    getDisplayedBallSpeed,
    getRemainingBallTravelTime,
    updateBallFlightHeight,
    getBallFlightControlFactor,
  };
}
