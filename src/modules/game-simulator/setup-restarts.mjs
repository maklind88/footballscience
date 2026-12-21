export function createSetupRestarts({
  angleBetween, clamp, clampToPitch, cloneVector, distance, getAttackDirectionSign,
  getOpponentGoalCenter, getOpponentPenaltySpot, getPlayerMagnetLabel, getTeamAttackAngle,
  invalidateAutoPilotPossessionPlan, isGoalkeeper, pitch, setPiecePhaseProfiles, teamRosterOrder,
  teams, state, getKickoffSpot, placePlayerWithControlPoint, getPlayerTeamId,
  setTeamFormationOnPlayers,
}) {
  function getGoalKickTakerId(teamId = "home", players = state.players) {
    const roster = teamRosterOrder[teamId] ?? [];
    return (
      players.find((player) => getPlayerTeamId(player) === teamId && isGoalkeeper(player))?.id ??
  roster[0] ??
  null
    );
  }
  function getGoalKickSpot(teamId = "home") {
    return {
      x: teamId === "home" ? 5.8 : pitch.length - 5.8,
      y: pitch.width / 2,
    };
  }
  function applyGoalKickSetup(targetState = state, { teamId = "home", resetFormations = false } = {}) {
    if (resetFormations) {
      setTeamFormationOnPlayers(targetState.players, "home", teams.home.formation);
      setTeamFormationOnPlayers(targetState.players, "away", teams.away.formation);
    }
    const takerId = getGoalKickTakerId(teamId, targetState.players);
    const taker = targetState.players.find((player) => player.id === takerId);
    const goalKickSpot = getGoalKickSpot(teamId);
    const facingAngle = getTeamAttackAngle(teamId);
    if (taker) {
      placePlayerWithControlPoint(taker, goalKickSpot, facingAngle);
      taker.actionOrigin = null;
      taker.movementProgress = 0;
    }
    targetState.selectedPlayerId = taker?.id ?? null;
    targetState.selectedPlayerIds = taker ? [taker.id] : [];
    targetState.matchPhase = "setPieces";
    targetState.restartPhase = {
      type: "goalKick",
      teamId,
      label: setPiecePhaseProfiles.goalKick.label,
    };
    targetState.ball.position = cloneVector(goalKickSpot);
    targetState.ball.startPosition = cloneVector(goalKickSpot);
    targetState.ball.target = cloneVector(goalKickSpot);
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
  function getCornerKickSpot(teamId = "home", sideY = 0) {
    return {
      x: teamId === "home" ? pitch.length - 0.65 : 0.65,
      y: sideY <= pitch.width / 2 ? 0.65 : pitch.width - 0.65,
    };
  }
  function getCornerKickTakerId(teamId = "home", sideY = 0, players = state.players) {
    const roster = teamRosterOrder[teamId] ?? [];
    const goalkeeperId = roster[0] ?? null;
    const cornerSpot = getCornerKickSpot(teamId, sideY);
    const teamPlayers = players
      .filter((player) => getPlayerTeamId(player) === teamId && player.id !== goalkeeperId)
      .map((player) => ({
        player,
        distanceToCorner: distance(player.position, cornerSpot),
        rosterIndex: roster.indexOf(player.id),
      }))
      .sort((a, b) => a.distanceToCorner - b.distanceToCorner || a.rosterIndex - b.rosterIndex);
    return teamPlayers[0]?.player.id ?? roster.find((id) => id !== goalkeeperId) ?? goalkeeperId ?? null;
  }
  function applyCornerSetup(targetState = state, { teamId = "home", sideY = 0, resetFormations = false } = {}) {
    if (resetFormations) {
      setTeamFormationOnPlayers(targetState.players, "home", teams.home.formation);
      setTeamFormationOnPlayers(targetState.players, "away", teams.away.formation);
    }
    const cornerSpot = getCornerKickSpot(teamId, sideY);
    const takerId = getCornerKickTakerId(teamId, sideY, targetState.players);
    const taker = targetState.players.find((player) => player.id === takerId);
    const deliveryTarget = getOpponentPenaltySpot(teamId);
    const facingAngle = angleBetween(cornerSpot, deliveryTarget);
    if (taker) {
      placePlayerWithControlPoint(taker, cornerSpot, facingAngle);
      taker.actionOrigin = null;
      taker.movementProgress = 0;
    }
    targetState.selectedPlayerId = taker?.id ?? null;
    targetState.selectedPlayerIds = taker ? [taker.id] : [];
    targetState.matchPhase = "setPieces";
    targetState.restartPhase = {
      type: "corner",
      teamId,
      label: setPiecePhaseProfiles.corner.label,
      sideY: cornerSpot.y,
    };
    targetState.ball.position = cloneVector(cornerSpot);
    targetState.ball.startPosition = cloneVector(cornerSpot);
    targetState.ball.target = cloneVector(cornerSpot);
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
  function getRestartTakerId(teamId = "home", point = getKickoffSpot(), players = state.players, preferredLabels = []) {
    const roster = teamRosterOrder[teamId] ?? [];
    const goalkeeperId = roster[0] ?? null;
    const preferred = new Set(preferredLabels);
    const candidates = players
      .filter((player) => getPlayerTeamId(player) === teamId && player.id !== goalkeeperId)
      .map((player) => {
        const label = getPlayerMagnetLabel(player);
        const rosterIndex = roster.indexOf(player.id);
        const setPieceBonus =
  (preferred.has(label) ? 0.72 : 0) +
  (label === "10" ? 0.24 : label === "9" ? 0.2 : label === "8" ? 0.16 : label === "W" ? 0.12 : 0);
        return {
          player,
          score: setPieceBonus - distance(player.position, point) * 0.016 - Math.max(rosterIndex, 0) * 0.006,
        };
      })
      .sort((a, b) => b.score - a.score);
    return candidates[0]?.player.id ?? roster.find((id) => id !== goalkeeperId) ?? goalkeeperId ?? null;
  }
  function applyFreeKickSetup(targetState = state, { teamId = "home", point = getKickoffSpot(), resetFormations = false } = {}) {
    if (resetFormations) {
      setTeamFormationOnPlayers(targetState.players, "home", teams.home.formation);
      setTeamFormationOnPlayers(targetState.players, "away", teams.away.formation);
    }
    const freeKickSpot = clampToPitch(point, 1.8);
    const takerId = getRestartTakerId(teamId, freeKickSpot, targetState.players, ["10", "8", "W", "9"]);
    const taker = targetState.players.find((player) => player.id === takerId);
    const facingAngle = angleBetween(freeKickSpot, getOpponentGoalCenter(teamId));
    if (taker) {
      placePlayerWithControlPoint(taker, freeKickSpot, facingAngle);
      taker.actionOrigin = null;
      taker.movementProgress = 0;
    }
    targetState.selectedPlayerId = taker?.id ?? null;
    targetState.selectedPlayerIds = taker ? [taker.id] : [];
    targetState.matchPhase = "setPieces";
    targetState.restartPhase = {
      type: "freeKick",
      teamId,
      label: setPiecePhaseProfiles.freeKick.label,
      point: cloneVector(freeKickSpot),
    };
    targetState.ball.position = cloneVector(freeKickSpot);
    targetState.ball.startPosition = cloneVector(freeKickSpot);
    targetState.ball.target = cloneVector(freeKickSpot);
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
  function applyPenaltySetup(targetState = state, { teamId = "home", resetFormations = false } = {}) {
    if (resetFormations) {
      setTeamFormationOnPlayers(targetState.players, "home", teams.home.formation);
      setTeamFormationOnPlayers(targetState.players, "away", teams.away.formation);
    }
    const penaltySpot = getOpponentPenaltySpot(teamId);
    const takerId = getRestartTakerId(teamId, penaltySpot, targetState.players, ["9", "10", "W", "8"]);
    const taker = targetState.players.find((player) => player.id === takerId);
    const facingAngle = angleBetween(penaltySpot, getOpponentGoalCenter(teamId));
    if (taker) {
      placePlayerWithControlPoint(taker, penaltySpot, facingAngle);
      taker.actionOrigin = null;
      taker.movementProgress = 0;
    }
    targetState.selectedPlayerId = taker?.id ?? null;
    targetState.selectedPlayerIds = taker ? [taker.id] : [];
    targetState.matchPhase = "setPieces";
    targetState.restartPhase = {
      type: "penalty",
      teamId,
      label: setPiecePhaseProfiles.penalty.label,
    };
    targetState.ball.position = cloneVector(penaltySpot);
    targetState.ball.startPosition = cloneVector(penaltySpot);
    targetState.ball.target = cloneVector(penaltySpot);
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
  function getThrowInSpot(point = state.ball.position, sideY = point?.y ?? 0) {
    const touchlineY = sideY <= pitch.width / 2 ? 0.65 : pitch.width - 0.65;
    return {
      x: clamp(point?.x ?? pitch.length / 2, 1.4, pitch.length - 1.4),
      y: touchlineY,
    };
  }
  function getThrowInTakerId(teamId = "home", point = state.ball.position, players = state.players) {
    const roster = teamRosterOrder[teamId] ?? [];
    const goalkeeperId = roster[0] ?? null;
    const throwSpot = getThrowInSpot(point, point?.y ?? 0);
    const sideSign = throwSpot.y <= pitch.width / 2 ? -1 : 1;
    const teamPlayers = players
      .filter((player) => getPlayerTeamId(player) === teamId && player.id !== goalkeeperId)
      .map((player) => {
        const label = getPlayerMagnetLabel(player);
        const wideRoleBonus = label === "LB" || label === "RB" || label === "WB" || label === "W" ? 2.2 : 0;
        const sideFit = sideSign < 0
          ? clamp((pitch.width / 2 - player.position.y) / (pitch.width / 2), 0, 1)
          : clamp((player.position.y - pitch.width / 2) / (pitch.width / 2), 0, 1);
        return {
          player,
          score:
  distance(player.position, throwSpot) -
  wideRoleBonus -
  sideFit * 2.4,
        };
      })
      .sort((a, b) => a.score - b.score);
    return teamPlayers[0]?.player.id ?? roster.find((id) => id !== goalkeeperId) ?? goalkeeperId ?? null;
  }
  function applyThrowInSetup(targetState = state, { teamId = "home", point = state.ball.position, sideY = point?.y ?? 0, resetFormations = false } = {}) {
    if (resetFormations) {
      setTeamFormationOnPlayers(targetState.players, "home", teams.home.formation);
      setTeamFormationOnPlayers(targetState.players, "away", teams.away.formation);
    }
    const throwSpot = getThrowInSpot(point, sideY);
    const takerId = getThrowInTakerId(teamId, throwSpot, targetState.players);
    const taker = targetState.players.find((player) => player.id === takerId);
    const facingTarget = {
      x: throwSpot.x + getAttackDirectionSign(teamId) * 7,
      y: pitch.width / 2,
    };
    const facingAngle = angleBetween(throwSpot, facingTarget);
    if (taker) {
      placePlayerWithControlPoint(taker, throwSpot, facingAngle);
      taker.actionOrigin = null;
      taker.movementProgress = 0;
    }
    targetState.selectedPlayerId = taker?.id ?? null;
    targetState.selectedPlayerIds = taker ? [taker.id] : [];
    targetState.matchPhase = "setPieces";
    targetState.restartPhase = {
      type: "throwIn",
      teamId,
      label: setPiecePhaseProfiles.throwIn.label,
      point: cloneVector(throwSpot),
      sideY: throwSpot.y,
    };
    targetState.ball.position = cloneVector(throwSpot);
    targetState.ball.startPosition = cloneVector(throwSpot);
    targetState.ball.target = cloneVector(throwSpot);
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

  return {
    getGoalKickTakerId, getGoalKickSpot, applyGoalKickSetup, getCornerKickSpot, getCornerKickTakerId,
    applyCornerSetup, getRestartTakerId, applyFreeKickSetup, applyPenaltySetup, getThrowInSpot,
    getThrowInTakerId, applyThrowInSetup,
  };
}
