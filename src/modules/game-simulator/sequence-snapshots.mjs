export function createSequenceSnapshots({
  applyPhysicalProfileToPlayers, applyTeamIdentities, buildPlayerTendencyProfile,
  clearAutoPilotReceiveMomentum, cloneAutoV2DecisionTriggers, cloneDefensiveAutopilotIntents,
  cloneGoalEvent, cloneOffensiveAutopilotIntents, cloneRestartPhase, cloneSecurePossession,
  cloneShotPlacement, cloneTeamIdentities, cloneTeamIdentity, cloneVector,
  competitionPhysicalProfiles, createPlayer, getPlayerFacingAngle, getSelectedPlayerIds,
  playerTendencyTemplates, setSelectedPlayers, setTeamFormationOnPlayers, squadBlueprints, teams,
  state,
}) {
  function captureSnapshot() {
    return {
      selectedPlayerId: state.selectedPlayerId,
      selectedPlayerIds: getSelectedPlayerIds(),
      matchPhase: state.matchPhase ?? "inPossession",
      restartPhase: cloneRestartPhase(state.restartPhase),
      formations: {
        home: teams.home.formation,
        away: teams.away.formation,
      },
      physicalProfile: state.physicalProfile,
      teamIdentities: cloneTeamIdentities(),
      ball: {
        position: cloneVector(state.ball.position),
        ownerPlayerId: state.ball.ownerPlayerId,
        securePossession: cloneSecurePossession(state.ball.securePossession),
      },
      players: state.players.map((player) => ({
        id: player.id,
        position: cloneVector(player.position),
        bodyAngle: getPlayerFacingAngle(player),
        tendencyKey: player.tendencyProfile?.key ?? null,
      })),
    };
  }
  function applySnapshot(snapshot) {
    if (snapshot.formations) {
      teams.home.formation = snapshot.formations.home ?? teams.home.formation;
      teams.away.formation = snapshot.formations.away ?? teams.away.formation;
    }
    if (snapshot.teamIdentities) {
      applyTeamIdentities(snapshot.teamIdentities);
    }
    if (snapshot.physicalProfile && competitionPhysicalProfiles[snapshot.physicalProfile]) {
      state.physicalProfile = snapshot.physicalProfile;
    }
    applyPhysicalProfileToPlayers(state.players, state.physicalProfile);
    const positions = new Map(snapshot.players.map((player) => [player.id, player.position]));
    state.players.forEach((player) => {
      const snapshotPosition = positions.get(player.id);
      if (snapshotPosition) {
        player.position = cloneVector(snapshotPosition);
      }
      const snapshotPlayer = snapshot.players.find((entry) => entry.id === player.id);
      if (snapshotPlayer && Number.isFinite(snapshotPlayer.bodyAngle)) {
        player.bodyAngle = snapshotPlayer.bodyAngle;
      }
      if (snapshotPlayer?.tendencyKey && playerTendencyTemplates[snapshotPlayer.tendencyKey]) {
        player.tendencyProfile = buildPlayerTendencyProfile({
          ...player,
          tendencyKey: snapshotPlayer.tendencyKey,
        });
      }
      player.actionOrigin = null;
      player.movementProgress = 0;
    });
    const snapshotSelectedPlayerIds = "selectedPlayerIds" in snapshot
      ? snapshot.selectedPlayerIds ?? []
      : snapshot.selectedPlayerId
        ? [snapshot.selectedPlayerId]
        : [];
    const snapshotPrimarySelectedId = "selectedPlayerId" in snapshot
      ? snapshot.selectedPlayerId ?? snapshotSelectedPlayerIds[0] ?? null
      : snapshotSelectedPlayerIds[0] ?? null;
    state.matchPhase = snapshot.matchPhase ?? "inPossession";
    state.restartPhase = cloneRestartPhase(snapshot.restartPhase);
    setSelectedPlayers(snapshotSelectedPlayerIds, snapshotPrimarySelectedId);
    state.ball.position = cloneVector(snapshot.ball.position);
    state.ball.startPosition = cloneVector(snapshot.ball.position);
    state.ball.target = cloneVector(snapshot.ball.position);
    state.ball.currentSpeed = 0;
    state.ball.launchSpeed = 0;
    state.ball.finalSpeed = 0;
    state.ball.deceleration = 0;
    state.ball.profileKey = null;
    state.ball.profileLabel = null;
    state.ball.profileMode = state.ballSpeedMode;
    state.ball.targetKind = null;
    state.ball.firstTouchMode = state.firstTouchMode;
    state.ball.flightStyle = "ground";
    state.ball.peakHeight = 0;
    state.ball.height = 0;
    state.ball.controlHeightThreshold = 0.12;
    state.ball.landingPhaseStart = 0.58;
    state.ball.curveAmount = 0;
    state.ball.curveDirection = 1;
    state.ball.spinRate = 0;
    state.ball.spinAngle = 0;
    state.ball.trackDistanceTotal = 0;
    state.ball.trackDistanceCovered = 0;
    state.ball.dribblePath = null;
    state.ball.bounceCount = 0;
    state.ball.inTransit = false;
    state.ball.elapsedTravelTime = 0;
    state.ball.actionType = null;
    state.ball.initiatorPlayerId = snapshot.ball.ownerPlayerId ?? null;
    state.ball.laneClarity = 0.84;
    state.ball.executionQuality = 0.84;
    state.ball.shotPlacement = null;
    state.ball.claimRadius = 2.2;
    state.ball.controlRadius = 1.4;
    state.ball.carrierPlayerId = null;
    state.ball.receiverPlayerId = null;
    state.ball.recoveryDuration = 0;
    state.ball.ownerPlayerId = snapshot.ball.ownerPlayerId ?? null;
    state.ball.securePossession = cloneSecurePossession(snapshot.ball.securePossession);
    clearAutoPilotReceiveMomentum(state.ball.ownerPlayerId);
  }
  function cloneSnapshot(snapshot) {
    return {
      selectedPlayerId: snapshot.selectedPlayerId,
      selectedPlayerIds: [...(snapshot.selectedPlayerIds ?? [snapshot.selectedPlayerId].filter(Boolean))],
      matchPhase: snapshot.matchPhase ?? "inPossession",
      restartPhase: cloneRestartPhase(snapshot.restartPhase),
      formations: {
        home: snapshot.formations.home,
        away: snapshot.formations.away,
      },
      physicalProfile: snapshot.physicalProfile ?? state.physicalProfile,
      teamIdentities: {
        home: cloneTeamIdentity(snapshot.teamIdentities?.home ?? teams.home.identity),
        away: cloneTeamIdentity(snapshot.teamIdentities?.away ?? teams.away.identity),
      },
      ball: {
        position: cloneVector(snapshot.ball.position),
        ownerPlayerId: snapshot.ball.ownerPlayerId ?? null,
        securePossession: cloneSecurePossession(snapshot.ball.securePossession),
      },
      players: snapshot.players.map((player) => ({
        id: player.id,
        position: cloneVector(player.position),
        bodyAngle: Number.isFinite(player.bodyAngle) ? player.bodyAngle : undefined,
        tendencyKey: player.tendencyKey ?? null,
      })),
    };
  }
  function cloneSequenceStep(step) {
    return {
      id: step.id,
      matchPhase: step.matchPhase ?? null,
      restartPhase: cloneRestartPhase(step.restartPhase),
      actionType: step.actionType,
      autoGenerated: !!step.autoGenerated,
      autoPrinciples: [...(step.autoPrinciples ?? [])],
      target: cloneVector(step.target),
      speed: step.speed,
      speedMode: step.speedMode ?? "manual",
      profileKey: step.profileKey ?? null,
      profileLabel: step.profileLabel ?? null,
      targetKind: step.targetKind ?? null,
      intendedTarget: step.intendedTarget ? cloneVector(step.intendedTarget) : null,
      shotPlacement: cloneShotPlacement(step.shotPlacement),
      nextRestartPhase: cloneRestartPhase(step.nextRestartPhase),
      goal: cloneGoalEvent(step.goal),
      recoveryDuration: step.recoveryDuration ?? 0,
      firstTouchMode: step.firstTouchMode ?? "auto",
      carrierPlayerId: step.carrierPlayerId ?? null,
      receiverPlayerId: step.receiverPlayerId ?? null,
      defensiveAutopilot: step.defensiveAutopilot
        ? {
          teamId: step.defensiveAutopilot.teamId ?? null,
          ballFocusPoint: step.defensiveAutopilot.ballFocusPoint
            ? cloneVector(step.defensiveAutopilot.ballFocusPoint)
            : cloneVector(step.target),
          presserPlayerId: step.defensiveAutopilot.presserPlayerId ?? null,
          phaseKey: step.defensiveAutopilot.phaseKey ?? null,
          phaseLabel: step.defensiveAutopilot.phaseLabel ?? null,
          behaviorVersion: step.defensiveAutopilot.behaviorVersion ?? null,
          intents: cloneDefensiveAutopilotIntents(step.defensiveAutopilot.intents),
        }
        : null,
      offensiveAutopilot: step.offensiveAutopilot
        ? {
          teamId: step.offensiveAutopilot.teamId ?? null,
          ballFocusPoint: step.offensiveAutopilot.ballFocusPoint
            ? cloneVector(step.offensiveAutopilot.ballFocusPoint)
            : cloneVector(step.target),
          runnerPlayerId: step.offensiveAutopilot.runnerPlayerId ?? null,
          phaseKey: step.offensiveAutopilot.phaseKey ?? null,
          phaseLabel: step.offensiveAutopilot.phaseLabel ?? null,
          principleKey: step.offensiveAutopilot.principleKey ?? null,
          principleLabel: step.offensiveAutopilot.principleLabel ?? null,
          behaviorVersion: step.offensiveAutopilot.behaviorVersion ?? null,
          intents: cloneOffensiveAutopilotIntents(step.offensiveAutopilot.intents),
          triggers: cloneAutoV2DecisionTriggers(step.offensiveAutopilot.triggers),
        }
        : null,
      beforeSnapshot: cloneSnapshot(step.beforeSnapshot),
      afterSnapshot: step.afterSnapshot ? cloneSnapshot(step.afterSnapshot) : null,
    };
  }
  function buildSnapshotFromFormations({
    homeFormation,
    awayFormation,
    overrides = {},
    ball,
    selectedPlayerId = state.selectedPlayerId,
    selectedPlayerIds = selectedPlayerId ? [selectedPlayerId] : [],
  }) {
    const players = squadBlueprints.map((blueprint) => createPlayer(blueprint, state.physicalProfile));
    setTeamFormationOnPlayers(players, "home", homeFormation);
    setTeamFormationOnPlayers(players, "away", awayFormation);
    players.forEach((player) => {
      const override = overrides[player.id];
      if (override) {
        player.position = cloneVector(override);
      }
    });
    return {
      selectedPlayerId,
      selectedPlayerIds: [...selectedPlayerIds],
      matchPhase: state.matchPhase ?? "inPossession",
      restartPhase: cloneRestartPhase(state.restartPhase),
      formations: {
        home: homeFormation,
        away: awayFormation,
      },
      physicalProfile: state.physicalProfile,
      teamIdentities: cloneTeamIdentities(),
      ball: {
        position: cloneVector(ball.position),
        ownerPlayerId: ball.ownerPlayerId ?? null,
        securePossession: cloneSecurePossession(ball.securePossession),
      },
      players: players.map((player) => ({
        id: player.id,
        position: cloneVector(player.position),
        bodyAngle: getPlayerFacingAngle(player),
        tendencyKey: player.tendencyProfile?.key ?? null,
      })),
    };
  }
  function withSnapshotOverrides(
    snapshot,
    { overrides = {}, ball = null, selectedPlayerId, selectedPlayerIds } = {}
  ) {
    const next = cloneSnapshot(snapshot);
    const positions = new Map(next.players.map((player) => [player.id, player]));
    Object.entries(overrides).forEach(([playerId, point]) => {
      const player = positions.get(playerId);
      if (player) {
        player.position = cloneVector(point);
      }
    });
    if (ball) {
      if (ball.position) {
        next.ball.position = cloneVector(ball.position);
      }
      if ("ownerPlayerId" in ball) {
        next.ball.ownerPlayerId = ball.ownerPlayerId ?? null;
      }
    }
    if (selectedPlayerId) {
      next.selectedPlayerId = selectedPlayerId;
    }
    if (selectedPlayerIds) {
      next.selectedPlayerIds = [...selectedPlayerIds];
    } else if (selectedPlayerId) {
      next.selectedPlayerIds = [selectedPlayerId];
    }
    return next;
  }

  return {
    captureSnapshot, applySnapshot, cloneSnapshot, cloneSequenceStep, buildSnapshotFromFormations,
    withSnapshotOverrides,
  };
}
