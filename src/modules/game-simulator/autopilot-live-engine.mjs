import { createAutopilotLiveSupport } from "./autopilot-live-support.mjs";
import { createAutopilotLiveOffside } from "./autopilot-live-offside.mjs";
import { createAutopilotLiveDefensiveCohesion } from "./autopilot-live-defensive-cohesion.mjs";
import { createGameSimulatorEngineStateProxy } from "./engine-state-proxy.mjs";

export function createGameSimulatorAutopilotLiveEngine(deps = {}) {
  const {
    angleBetween,
    angleDifference,
    buildDefensiveAutopilotTargets,
    buildOffensiveAutopilotTargets,
    clamp,
    clampToPitch,
    cloneVector,
    computePassLaneClarity,
    defensiveAutopilotProfiles,
    defensivePhaseProfiles,
    distance,
    getActionInitiator,
    getActionOrigin,
    getActionSpaceValue,
    getAttackDirectionSign,
    getAttackingDepth,
    getAttackStyleRhythmProfile,
    getAttackingGameSpaceProfile,
    getAutoPilotRoleStrength,
    getBallNearSupportTriangleTarget,
    getCurrentActionDuration,
    getDefensiveDribblePressTarget,
    getDefensiveThreatResponse,
    getDribblePressureReference,
    getFormationPositions,
    getKickoffDefensivePhaseKey,
    getOpponentPressureAtPoint,
    getOrientationTurnDelay,
    getOrientationMovementProfile,
    getOwnGoalCenter,
    getPitchSurfacePreset,
    getPitchThreatProfile,
    getPlayerBallControlPoint,
    getPlayerById,
    getPlayerDecisionContext,
    getPlayerFacingAngle,
    getPlayerMagnetLabel,
    getPlayerPressureLoad,
    getProjectedActionDuration,
    getSecondLastOpponentLineX,
    getTeamAttackAngle,
    getTeamAttackStyleKey,
    getTeamAttackStyleProfile,
    getTeamDefenseStyleKey,
    getTeamDefenseStyleProfile,
    getWeatherPreset,
    getWideSideSign,
    hasBallAction,
    isAerialFlightStyle,
    isGoalkeeper,
    isWidePrincipleZone,
    lerp,
    logEvent,
    materializeBallProfile,
    moveTowards,
    normalize,
    normalizeAngle,
    offensiveAutopilotProfiles,
    offensivePhaseProfiles,
    pitch,
    resolveBallCurveDirection,
    rotatePlayerBodyAlongMovement,
    rotatePlayerBodyToward,
    teamRosterOrder,
    teams,
    uniquePrincipleLabels,
    updateActionPlayers,
    getState,
  } = deps;
  const state = createGameSimulatorEngineStateProxy(getState);

  const {
    getOffensiveAutopilotFocusPoint, isOffensiveAutopilotPlayer, getOtherTeamId,
    getPlannedPossessionTeamId, getDefendingDirectionSign, getDepthX, getDistanceFromOwnGoal,
    getOffensivePhaseKey, getOffensiveAutopilotProfile, getOffensiveRoleKey, getPitchLaneKey,
    getPitchLaneIndex, getAttackingThirdKey, getLaneCenterY, getSideLaneKeys, getDefensivePhaseKey,
    getDefensiveAutopilotLineKey, getDefensiveAutopilotProfile, getDefensiveLineActionAdjustment,
    getDefensiveLineDistanceFromOwnGoal, getDefensiveLineX, getDefensiveLineWidth,
    getDefensiveLineCenterY, enforceDefensiveUnitCompactness, getDefensiveUnitGap,
    enforceDefensiveBlockGeometryLock, enforceDefensiveLineStaggering, enforceDefensiveLineChainSpacing,
    enforceDefensiveVerticalBlockConnections, enforceDefensiveMeasuredBlockEnvelope,
    enforceDefensiveCollectiveShiftCohesion, getDefensiveCompactLineIntegritySettings,
    enforceDefensiveCompactLineIntegrity, computeReachDistance, computeTimeToCoverDistance,
    shouldUseCurvedRecoveryRun, getCurvedRecoveryWaypoint, shouldUseOffBallCounterMovementRun,
    getOffBallCounterMovementWaypoint, buildMovementPath, getMovementPathPoint, getSnapshotPlayerMap,
    getRecordedStepEndSnapshot, getRecordedStepDuration, snapshotsMatch, createTransitionPlan,
    clampToCircle, getEditableRadius, cloneOffensiveAutopilotIntents, cloneAutoV2DecisionTriggers,
    scanAutoV2DecisionTriggers, weightOffensiveAutoV2Intent, getOffensiveAutoV2Intent,
    setReachableOffensiveAutoV2Target, pickOffensiveAutoV2Player, applyOffensiveAutoV2RelationshipLayer,
    buildOffensiveAutoV2Intents, getDefensiveAutopilotFocusPoint, isDefensiveAutopilotPlayer,
    isDefensiveDribblePresser, getLiveDefensiveDribblePressTarget, cloneDefensiveAutopilotIntents,
    getDefensiveAutoV2Intent, buildDefensiveAutoV2Intents, setReachableDefensiveAutoV2Target,
    applyDefensiveAutoV2BackLineRelationship, applyDefensiveAutoV2MidfieldPressCover,
    applyDefensiveAutoV2PressTether, applyDefensiveAutoV2AntiMagnetRelationships,
    applyDefensiveAutoV2RelationshipLayer, getDefensiveAutoV2FrameDt, moveDefensiveAutoV2Player,
    alignArrivedDefensiveAutopilotPlayers, getActionSpeed, configureBallTravelProfile,
    getActionDistance, getRequestedActionMode, getRecentPossessionSteps,
    getRecordedStepPossessionTeamId, getPossessionRhythmContext, getLaneForSideSign,
    getWideOverlapPrincipleFit, getWideOverlapRunTarget, moveOffensiveAutoV2Player,
  } = createAutopilotLiveSupport({
    angleBetween, angleDifference, clamp, clampToPitch, cloneVector, defensiveAutopilotProfiles,
    defensivePhaseProfiles, distance, getActionInitiator, getActionOrigin, getActionSpaceValue,
    getAttackDirectionSign, getAttackingDepth, getAttackStyleRhythmProfile,
    getAttackingGameSpaceProfile, getAutoPilotRoleStrength, getBallNearSupportTriangleTarget,
    getCurrentActionDuration, getDefensiveDribblePressTarget, getDefensiveThreatResponse,
    getDribblePressureReference, getKickoffDefensivePhaseKey, getOpponentPressureAtPoint,
    getOrientationTurnDelay, getOrientationMovementProfile, getOwnGoalCenter, getPitchSurfacePreset,
    getPitchThreatProfile, getPlayerById, getPlayerDecisionContext, getPlayerFacingAngle,
    getPlayerMagnetLabel, getPlayerPressureLoad, getProjectedActionDuration, getTeamAttackAngle,
    getTeamAttackStyleKey, getTeamAttackStyleProfile, getTeamDefenseStyleKey,
    getTeamDefenseStyleProfile, getWeatherPreset, getWideSideSign, hasBallAction, isAerialFlightStyle,
    isGoalkeeper, isWidePrincipleZone, lerp, materializeBallProfile, moveTowards, normalize,
    normalizeAngle, offensiveAutopilotProfiles, offensivePhaseProfiles, pitch,
    resolveBallCurveDirection, rotatePlayerBodyAlongMovement, rotatePlayerBodyToward, teams,
    uniquePrincipleLabels, getState, state, getDefensiveAutopilotGroupsForTeam,
  });

  function completeLiveActionPlayersBeforeCommit(focusPoint = state.ball.position) {
    if (!state.activeActionTargets || !state.draftStep) {
      return;
    }
    updateActionPlayers(state.activeActionTargets, state.draftStep);
    alignArrivedDefensiveAutopilotPlayers(
      state.draftStep,
      state.activeActionTargets,
      focusPoint
    );
  }
  const {
    getDefensiveOffsideLineControlContext, enforceDefensiveOffsideLineControl,
  } = createAutopilotLiveOffside({
    clamp, clampToPitch, cloneVector, computePassLaneClarity, distance, getActionSpaceValue,
    getAttackDirectionSign, getAttackingDepth, getOwnGoalCenter, getPitchThreatProfile,
    getPlayerBallControlPoint, getPlayerById, getPlayerPressureLoad, getSecondLastOpponentLineX,
    getWideSideSign, isGoalkeeper, lerp, pitch, state, getOtherTeamId, getDefendingDirectionSign,
    getDistanceFromOwnGoal, getDefensiveLineDistanceFromOwnGoal, getDefensiveUnitGap,
  });

  function applyOffensiveAutopilotForCurrentAction(options = {}) {
    if (!state.offensiveAutopilot || !hasBallAction() || state.isRunning || state.sequence.isPlaying) {
      return false;
    }
    const possessionTeamId = getPlannedPossessionTeamId();
    if (!possessionTeamId) {
      return false;
    }
    const ballPoint = cloneVector(state.ball.target ?? state.draftStep?.target ?? state.ball.position);
    if (state.restartPhase?.type === "kickoff") {
      const profile = getOffensiveAutopilotProfile(possessionTeamId, ballPoint, "setPiece");
      if (state.draftStep) {
        state.draftStep.offensiveAutopilot = {
          teamId: possessionTeamId,
          ballFocusPoint: cloneVector(ballPoint),
          runnerPlayerId: null,
          phaseKey: profile.phaseKey,
          phaseLabel: profile.phaseLabel,
        };
      }
      return false;
    }
    const { targets, runner, profile, principle } = buildOffensiveAutopilotTargets(possessionTeamId, ballPoint);
    let movedPlayers = 0;
    let autoV2RelationshipLabels = [];
    const autoV2DecisionTriggers = scanAutoV2DecisionTriggers(
      possessionTeamId,
      ballPoint,
      state.draftStep,
      profile
    );
    if (state.draftStep) {
      state.draftStep.offensiveAutopilot = {
        teamId: possessionTeamId,
        ballFocusPoint: cloneVector(ballPoint),
        runnerPlayerId: runner?.id ?? null,
        phaseKey: profile.phaseKey,
        phaseLabel: profile.phaseLabel,
        principleKey: principle?.key ?? null,
        principleLabel: principle?.label ?? null,
        triggers: autoV2DecisionTriggers,
      };
    }
    const plannedPositions = new Map();
    const attackingPlayers = state.players.filter((player) => player.team === possessionTeamId);
    attackingPlayers.forEach((player) => {
      if (player.team !== possessionTeamId) {
        return;
      }
      const target = targets.get(player.id);
      if (!target) {
        return;
      }
      if (!player.actionOrigin) {
        player.actionOrigin = cloneVector(player.position);
      }
      const origin = getActionOrigin(player);
      const reachableTarget = clampToPitch(
        clampToCircle(target, origin, getEditableRadius(player)),
        2
      );
      plannedPositions.set(player.id, reachableTarget);
    });
    autoV2RelationshipLabels = applyOffensiveAutoV2RelationshipLayer(
      possessionTeamId,
      plannedPositions,
      profile,
      ballPoint,
      state.draftStep,
      runner ?? null
    );
    const offensiveIntents = buildOffensiveAutoV2Intents(
      possessionTeamId,
      attackingPlayers,
      plannedPositions,
      profile,
      ballPoint,
      state.draftStep,
      runner?.id ?? null
    );
    if (state.draftStep?.offensiveAutopilot) {
      state.draftStep.offensiveAutopilot.behaviorVersion = "v2";
      state.draftStep.offensiveAutopilot.triggers = autoV2DecisionTriggers;
      state.draftStep.offensiveAutopilot.intents = offensiveIntents;
      const autoV2PrincipleLabel = uniquePrincipleLabels([
        principle?.label,
        ...(autoV2RelationshipLabels ?? []),
      ]).join("; ");
      state.draftStep.offensiveAutopilot.principleLabel = autoV2PrincipleLabel || (principle?.label ?? null);
    }
    attackingPlayers.forEach((player) => {
      const reachableTarget = plannedPositions.get(player.id);
      if (!reachableTarget) {
        return;
      }
      const previousPosition = cloneVector(player.position);
      if (distance(previousPosition, reachableTarget) > 0.03) {
        movedPlayers += 1;
      }
      player.position = reachableTarget;
      if (distance(previousPosition, reachableTarget) > 0.04) {
        rotatePlayerBodyAlongMovement(player, previousPosition, reachableTarget, 0.72);
      }
      rotatePlayerBodyToward(player, ballPoint, runner?.id === player.id ? 0.38 : 0.52);
    });
    if (movedPlayers > 0 && !options.silent) {
      const runnerText = runner ? ` ${getPlayerMagnetLabel(runner)} attacks depth.` : "";
      const principleText = principle ? ` ${principle.label}.` : "";
      const relationshipText = autoV2RelationshipLabels?.length ? ` ${autoV2RelationshipLabels.join("; ")}.` : "";
      logEvent(
`Offensive autopilot shaped ${teams[possessionTeamId].name} into ${profile.phaseLabel.toLowerCase()} support from ${teams[possessionTeamId].formation} / ${profile.styleLabel}: ${profile.principleLabel}.${runnerText}${principleText}${relationshipText}`
      );
    }
    return movedPlayers > 0;
  }
  function getDefensiveAutopilotGroupsForTeam(teamId, phaseKey, players = state.players) {
    const formation = teams[teamId]?.formation ?? "4-3-3";
    const roster = teamRosterOrder[teamId] ?? [];
    const basePositions = getFormationPositions(formation, teamId);
    const baseYById = new Map(
      roster.map((playerId, index) => [playerId, basePositions[index]?.y ?? pitch.width / 2])
    );
    const groups = {
      gk: [],
      back: [],
      midfield: [],
      forward: [],
    };
    players
      .filter((player) => player.team === teamId)
      .forEach((player) => {
        groups[getDefensiveAutopilotLineKey(player, formation, phaseKey)].push(player);
      });
    Object.values(groups).forEach((group) => {
      group.sort((a, b) => (baseYById.get(a.id) ?? a.position.y) - (baseYById.get(b.id) ?? b.position.y));
    });
    return groups;
  }
  const {
    applyReachableDefensiveLineCohesion, applyDefensiveAutopilotForCurrentAction,
    applyAutopilotsForCurrentAction,
  } = createAutopilotLiveDefensiveCohesion({
    buildDefensiveAutopilotTargets, clamp, clampToPitch, cloneVector, distance, getActionOrigin,
    getPlayerMagnetLabel, hasBallAction, isGoalkeeper, lerp, logEvent, pitch,
    rotatePlayerBodyAlongMovement, rotatePlayerBodyToward, teams, uniquePrincipleLabels, state,
    getOtherTeamId, getPlannedPossessionTeamId, getDefensiveLineX, getDefensiveLineCenterY,
    getDefensiveCompactLineIntegritySettings, clampToCircle, getEditableRadius,
    buildDefensiveAutoV2Intents, applyDefensiveAutoV2RelationshipLayer,
    applyOffensiveAutopilotForCurrentAction, getDefensiveAutopilotGroupsForTeam,
  });

  return {
    getDefensiveAutopilotFocusPoint,
    getOffensiveAutopilotFocusPoint,
    isDefensiveAutopilotPlayer,
    isOffensiveAutopilotPlayer,
    isDefensiveDribblePresser,
    getLiveDefensiveDribblePressTarget,
    cloneDefensiveAutopilotIntents,
    getDefensiveAutoV2Intent,
    buildDefensiveAutoV2Intents,
    setReachableDefensiveAutoV2Target,
    applyDefensiveAutoV2BackLineRelationship,
    applyDefensiveAutoV2MidfieldPressCover,
    applyDefensiveAutoV2PressTether,
    applyDefensiveAutoV2AntiMagnetRelationships,
    applyDefensiveAutoV2RelationshipLayer,
    getDefensiveAutoV2FrameDt,
    moveDefensiveAutoV2Player,
    alignArrivedDefensiveAutopilotPlayers,
    completeLiveActionPlayersBeforeCommit,
    getActionSpeed,
    configureBallTravelProfile,
    getActionDistance,
    getRequestedActionMode,
    computeReachDistance,
    computeTimeToCoverDistance,
    shouldUseCurvedRecoveryRun,
    getCurvedRecoveryWaypoint,
    shouldUseOffBallCounterMovementRun,
    getOffBallCounterMovementWaypoint,
    buildMovementPath,
    getMovementPathPoint,
    getSnapshotPlayerMap,
    getRecordedStepEndSnapshot,
    getRecordedStepDuration,
    snapshotsMatch,
    createTransitionPlan,
    clampToCircle,
    getEditableRadius,
    getOtherTeamId,
    getPlannedPossessionTeamId,
    getDefendingDirectionSign,
    getDepthX,
    getDistanceFromOwnGoal,
    getOffensivePhaseKey,
    getOffensiveAutopilotProfile,
    getOffensiveRoleKey,
    getPitchLaneKey,
    getPitchLaneIndex,
    getAttackingThirdKey,
    getLaneCenterY,
    getSideLaneKeys,
    getRecentPossessionSteps,
    getRecordedStepPossessionTeamId,
    getPossessionRhythmContext,
    getLaneForSideSign,
    getWideOverlapPrincipleFit,
    getWideOverlapRunTarget,
    cloneOffensiveAutopilotIntents,
    cloneAutoV2DecisionTriggers,
    scanAutoV2DecisionTriggers,
    weightOffensiveAutoV2Intent,
    getOffensiveAutoV2Intent,
    setReachableOffensiveAutoV2Target,
    pickOffensiveAutoV2Player,
    applyOffensiveAutoV2RelationshipLayer,
    buildOffensiveAutoV2Intents,
    moveOffensiveAutoV2Player,
    getDefensivePhaseKey,
    getDefensiveAutopilotLineKey,
    getDefensiveAutopilotProfile,
    getDefensiveLineActionAdjustment,
    getDefensiveLineDistanceFromOwnGoal,
    getDefensiveLineX,
    getDefensiveLineWidth,
    getDefensiveLineCenterY,
    enforceDefensiveUnitCompactness,
    getDefensiveUnitGap,
    enforceDefensiveBlockGeometryLock,
    enforceDefensiveLineStaggering,
    enforceDefensiveLineChainSpacing,
    enforceDefensiveVerticalBlockConnections,
    enforceDefensiveMeasuredBlockEnvelope,
    enforceDefensiveCollectiveShiftCohesion,
    getDefensiveCompactLineIntegritySettings,
    enforceDefensiveCompactLineIntegrity,
    getDefensiveOffsideLineControlContext,
    enforceDefensiveOffsideLineControl,
    applyOffensiveAutopilotForCurrentAction,
    getDefensiveAutopilotGroupsForTeam,
    applyReachableDefensiveLineCohesion,
    applyDefensiveAutopilotForCurrentAction,
    applyAutopilotsForCurrentAction,
  };
}
