import { createSetupPlayerProfiles } from "./setup-player-profiles.mjs";
import { createSetupKickoffShapes } from "./setup-kickoff-shapes.mjs";
import { createSetupRestarts } from "./setup-restarts.mjs";
import { createGameSimulatorEngineStateProxy } from "./engine-state-proxy.mjs";

export function createGameSimulatorSetupEngine(deps = {}) {
  const {
    angleBetween,
    ballRadiusMeters,
    chooseScoredCandidateWithVariation,
    chooseWeightedOption,
    clamp,
    clampToPitch,
    cloneVector,
    competitionPhysicalProfiles,
    defaultKickoffTeamId,
    defaultPhysicalProfileKey,
    defensiveAutopilotProfiles,
    defensivePhaseProfiles,
    distance,
    formationLayouts,
    getAttackDirectionSign,
    getDefensiveAutopilotLineKey,
    getDefensiveCompactLineIntegritySettings,
    getDefensiveGoalkeeperTarget,
    getDefensiveLineCenterY,
    getDefensiveLineX,
    getDefensiveUnitGap,
    getIntelligenceArchetype,
    getOffensiveAutopilotProfile,
    getOffensiveRoleKey,
    getOpponentGoalCenter,
    getOpponentPenaltySpot,
    getOtherTeamId,
    getPlayerMagnetLabel,
    getSprintArchetype,
    getTeamAttackAngle,
    getTeamAttackStyleProfile,
    getTeamDefenseStyleKey,
    getTeamDefenseStyleProfile,
    intelligenceLabelBoosts,
    invalidateAutoPilotPossessionPlan,
    isFrontLineRole,
    isGoalkeeper,
    normalize,
    pitch,
    playerRadiusMeters,
    playerTendencyTemplates,
    randomBetween,
    randomSign,
    resolvePreferredFoot,
    resolveWeakFootQuality,
    setPiecePhaseProfiles,
    squadBlueprints,
    teamRosterOrder,
    teams,
    vec,
    getState,
  } = deps;
  const state = createGameSimulatorEngineStateProxy(getState);

  function roundTo(value, decimals = 2) {
    const multiplier = 10 ** decimals;
    return Math.round(value * multiplier) / multiplier;
  }
  const {
    getActivePhysicalProfileKey, getCompetitionPhysicalProfile, getCompetitionPhysicalLabel,
    getRolePhysicalMultipliers, buildPlayerPhysicalProfile, applyPhysicalProfileToPlayer,
    applyPhysicalProfileToPlayers, intelligenceScoreToMetric, buildPlayerIntelligenceProfile,
    buildPlayerSprintProfile, getDefaultPlayerTendencyKey, buildPlayerTendencyProfile,
    getPlayerTendency, getKickoffSpot, getKickoffTakerId, findTeamPlayerByMagnetLabel,
  } = createSetupPlayerProfiles({
    clamp, competitionPhysicalProfiles, defaultKickoffTeamId, defaultPhysicalProfileKey,
    getIntelligenceArchetype, getPlayerMagnetLabel, getSprintArchetype, intelligenceLabelBoosts, pitch,
    playerTendencyTemplates, vec, state, roundTo,
  });

  const {
    getKickoffSupportId, chooseKickoffSupportId, getKickoffSupportPoint, kickoffOpeningProfiles,
    getRecentKickoffOpeningPenalty, rememberKickoffOpening, chooseKickoffOpeningProfile,
    clampKickoffPlayerToOwnHalf, applyKickoffShapeVariation, getKickoffDefensivePhaseKey,
    getKickoffDefensiveSetupProfile, applyKickoffDefensiveStructure, getBallControlOffsetMeters,
  } = createSetupKickoffShapes({
    angleBetween, ballRadiusMeters, chooseScoredCandidateWithVariation, chooseWeightedOption, clamp,
    clampToPitch, defaultKickoffTeamId, defensiveAutopilotProfiles, defensivePhaseProfiles,
    getAttackDirectionSign, getDefensiveAutopilotLineKey, getDefensiveCompactLineIntegritySettings,
    getDefensiveGoalkeeperTarget, getDefensiveLineCenterY, getDefensiveLineX, getDefensiveUnitGap,
    getOffensiveAutopilotProfile, getOffensiveRoleKey, getOtherTeamId, getPlayerMagnetLabel,
    getTeamAttackAngle, getTeamAttackStyleProfile, getTeamDefenseStyleKey, getTeamDefenseStyleProfile,
    isFrontLineRole, isGoalkeeper, pitch, playerRadiusMeters, randomBetween, randomSign,
    teamRosterOrder, teams, state, getKickoffSpot, getKickoffTakerId, findTeamPlayerByMagnetLabel,
    getPlayerTeamId, getFormationPositions,
  });

  function placePlayerWithControlPoint(player, controlPoint, facingAngle = getTeamAttackAngle(player.team)) {
    player.bodyAngle = facingAngle;
    player.position = getPlayerPositionForControlPoint(player, controlPoint, facingAngle);
    player.actionOrigin = null;
    player.movementProgress = 0;
  }
  function getPlayerPositionForControlPoint(player, controlPoint, facingAngle = getTeamAttackAngle(player.team)) {
    const controlOffset = getBallControlOffsetMeters();
    return clampToPitch({
      x: controlPoint.x - Math.cos(facingAngle) * controlOffset,
      y: controlPoint.y - Math.sin(facingAngle) * controlOffset,
    }, 2);
  }
  function getPlayerTeamId(player) {
    if (player?.team) {
      return player.team;
    }
    const blueprint = squadBlueprints.find((candidate) => candidate.id === player?.id);
    if (blueprint?.team) {
      return blueprint.team;
    }
    if (typeof player?.id === "string") {
      if (player.id.startsWith("H")) return "home";
      if (player.id.startsWith("A")) return "away";
    }
    return null;
  }
  function constrainPlayersForKickoff(players, kickoffTeamId = defaultKickoffTeamId) {
    const center = getKickoffSpot();
    const centerCircleBuffer = 10.2;
    players.forEach((player) => {
      if (player.id === getKickoffTakerId(kickoffTeamId)) {
        return;
      }
      const playerTeamId = getPlayerTeamId(player);
      const isHome = playerTeamId === "home";
      const ownHalfX = isHome
        ? Math.min(player.position.x, center.x - 1.8)
        : Math.max(player.position.x, center.x + 1.8);
      player.position = {
        x: ownHalfX,
        y: player.position.y,
      };
      if (playerTeamId !== kickoffTeamId && distance(player.position, center) < centerCircleBuffer) {
        const direction = normalize(center, player.position);
        const fallbackDirection = isHome ? vec(-1, 0) : vec(1, 0);
        const outward = Math.abs(direction.x) + Math.abs(direction.y) > 0 ? direction : fallbackDirection;
        player.position = clampToPitch({
          x: center.x + outward.x * centerCircleBuffer,
          y: center.y + outward.y * centerCircleBuffer,
        }, 2);
        player.position.x = isHome
          ? Math.min(player.position.x, center.x - 1.8)
          : Math.max(player.position.x, center.x + 1.8);
      }
      player.actionOrigin = null;
      player.movementProgress = 0;
    });
  }
  function applyKickoffSetup(targetState = state, { teamId = defaultKickoffTeamId, resetFormations = true } = {}) {
    if (resetFormations) {
      setTeamFormationOnPlayers(targetState.players, "home", teams.home.formation);
      setTeamFormationOnPlayers(targetState.players, "away", teams.away.formation);
    }
    const kickoffSpot = getKickoffSpot();
    const taker = targetState.players.find((player) => player.id === getKickoffTakerId(teamId));
    const supportId = chooseKickoffSupportId(teamId, targetState.players);
    const support = targetState.players.find((player) => player.id === supportId);
    const facingAngle = getTeamAttackAngle(teamId);
    const supportPoint = getKickoffSupportPoint(teamId, support);
    const takerFacingAngle = support ? angleBetween(kickoffSpot, supportPoint) : facingAngle;
    const supportFacingAngle = angleBetween(supportPoint, kickoffSpot);
    const openingProfile = chooseKickoffOpeningProfile(teamId);
    applyKickoffShapeVariation(targetState.players, teamId, new Set([taker?.id, support?.id].filter(Boolean)));
    applyKickoffDefensiveStructure(targetState.players, teamId);
    constrainPlayersForKickoff(targetState.players, teamId);
    if (support) {
      support.position = supportPoint;
      support.bodyAngle = supportFacingAngle;
      support.actionOrigin = null;
      support.movementProgress = 0;
    }
    if (taker) {
      placePlayerWithControlPoint(taker, kickoffSpot, takerFacingAngle);
    }
    targetState.selectedPlayerId = taker?.id ?? null;
    targetState.selectedPlayerIds = taker ? [taker.id] : [];
    targetState.matchPhase = "setPieces";
    targetState.restartPhase = {
      type: "kickoff",
      teamId,
      label: setPiecePhaseProfiles.kickoff.label,
      supportPlayerId: support?.id ?? null,
      openingKey: openingProfile.key,
      openingLabel: openingProfile.label,
    };
    targetState.ball.position = cloneVector(kickoffSpot);
    targetState.ball.startPosition = cloneVector(kickoffSpot);
    targetState.ball.target = cloneVector(kickoffSpot);
    targetState.ball.currentSpeed = 0;
    targetState.ball.launchSpeed = 0;
    targetState.ball.finalSpeed = 0;
    targetState.ball.deceleration = 0;
    targetState.ball.profileKey = null;
    targetState.ball.profileLabel = null;
    targetState.ball.profileMode = targetState.ballSpeedMode ?? "auto";
    targetState.ball.targetKind = null;
    targetState.ball.firstTouchMode = targetState.firstTouchMode ?? "auto";
    targetState.ball.flightStyle = "ground";
    targetState.ball.height = 0;
    targetState.ball.inTransit = false;
    targetState.ball.elapsedTravelTime = 0;
    targetState.ball.actionType = null;
    targetState.ball.ownerPlayerId = taker?.id ?? null;
    targetState.ball.initiatorPlayerId = null;
    targetState.ball.carrierPlayerId = null;
    targetState.ball.receiverPlayerId = null;
    targetState.ball.securePossession = null;
    invalidateAutoPilotPossessionPlan(targetState);
  }
  const {
    getGoalKickTakerId, getGoalKickSpot, applyGoalKickSetup, getCornerKickSpot, getCornerKickTakerId,
    applyCornerSetup, getRestartTakerId, applyFreeKickSetup, applyPenaltySetup, getThrowInSpot,
    getThrowInTakerId, applyThrowInSetup,
  } = createSetupRestarts({
    angleBetween, clamp, clampToPitch, cloneVector, distance, getAttackDirectionSign,
    getOpponentGoalCenter, getOpponentPenaltySpot, getPlayerMagnetLabel, getTeamAttackAngle,
    invalidateAutoPilotPossessionPlan, isGoalkeeper, pitch, setPiecePhaseProfiles, teamRosterOrder,
    teams, state, getKickoffSpot, placePlayerWithControlPoint, getPlayerTeamId,
    setTeamFormationOnPlayers,
  });

  function getFormationPositions(formation, teamId) {
    const layout = formationLayouts[formation] ?? formationLayouts["4-3-3"];
    return layout.map(([x, y]) =>
      teamId === "home" ? vec(x, y) : vec(pitch.length - x, y)
    );
  }
  function setTeamFormationOnPlayers(players, teamId, formation) {
    const roster = teamRosterOrder[teamId];
    const positions = getFormationPositions(formation, teamId);
    roster.forEach((playerId, index) => {
      const player = players.find((candidate) => candidate.id === playerId);
      const target = positions[index];
      if (player && target) {
        player.position = cloneVector(target);
        player.actionOrigin = null;
        player.movementProgress = 0;
      }
    });
  }
  function createPlayer(blueprint, physicalProfileKey = defaultPhysicalProfileKey) {
    const intelligenceProfile = buildPlayerIntelligenceProfile(blueprint);
    const sprintProfile = buildPlayerSprintProfile(blueprint);
    const tendencyProfile = buildPlayerTendencyProfile(blueprint);
    const physicalProfile = buildPlayerPhysicalProfile(blueprint, physicalProfileKey);
    const preferredFoot = resolvePreferredFoot(blueprint);
    const weakFootQuality = resolveWeakFootQuality(blueprint);
    return {
      id: blueprint.id,
      shortLabel: blueprint.shortLabel,
      role: blueprint.role,
      team: blueprint.team,
      color: teams[blueprint.team].color,
      accent: teams[blueprint.team].accent,
      position: vec(blueprint.position[0], blueprint.position[1]),
      bodyAngle: getTeamAttackAngle(blueprint.team),
      baseMaxSpeed: physicalProfile.baseMaxSpeed,
      baseAcceleration: physicalProfile.baseAcceleration,
      baseReactionTime: physicalProfile.baseReactionTime,
      maxSpeed: physicalProfile.maxSpeed,
      acceleration: physicalProfile.acceleration,
      reactionTime: physicalProfile.reactionTime,
      intelligence: intelligenceProfile.intelligence,
      intelligenceProfile,
      sprintProfile,
      physicalProfile,
      tendencyProfile,
      preferredFoot,
      weakFootQuality,
      actionOrigin: null,
      movementProgress: 0,
    };
  }
  function resetPlayerMovementProgress(players = state.players) {
    players.forEach((player) => {
      player.movementProgress = 0;
      player.autoV2Velocity = null;
      player.autoV2LastElapsed = 0;
    });
  }

  return {
    applyCornerSetup,
    applyFreeKickSetup,
    applyGoalKickSetup,
    applyKickoffSetup,
    applyKickoffDefensiveStructure,
    applyKickoffShapeVariation,
    applyPenaltySetup,
    applyPhysicalProfileToPlayer,
    applyPhysicalProfileToPlayers,
    applyThrowInSetup,
    buildPlayerIntelligenceProfile,
    buildPlayerPhysicalProfile,
    buildPlayerSprintProfile,
    buildPlayerTendencyProfile,
    chooseKickoffOpeningProfile,
    chooseKickoffSupportId,
    clampKickoffPlayerToOwnHalf,
    constrainPlayersForKickoff,
    createPlayer,
    findTeamPlayerByMagnetLabel,
    getActivePhysicalProfileKey,
    getBallControlOffsetMeters,
    getCompetitionPhysicalLabel,
    getCompetitionPhysicalProfile,
    getCornerKickSpot,
    getCornerKickTakerId,
    getDefaultPlayerTendencyKey,
    getFormationPositions,
    getGoalKickSpot,
    getGoalKickTakerId,
    getKickoffDefensivePhaseKey,
    getKickoffDefensiveSetupProfile,
    getKickoffSpot,
    getKickoffSupportId,
    getKickoffSupportPoint,
    getKickoffTakerId,
    getPlayerPositionForControlPoint,
    getPlayerTeamId,
    getPlayerTendency,
    getRecentKickoffOpeningPenalty,
    getRestartTakerId,
    getRolePhysicalMultipliers,
    getThrowInSpot,
    getThrowInTakerId,
    intelligenceScoreToMetric,
    kickoffOpeningProfiles,
    placePlayerWithControlPoint,
    rememberKickoffOpening,
    resetPlayerMovementProgress,
    roundTo,
    setTeamFormationOnPlayers,
  };
}
