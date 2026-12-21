export function createAutopilotLiveDefensiveCohesion({
  buildDefensiveAutopilotTargets, clamp, clampToPitch, cloneVector, distance, getActionOrigin,
  getPlayerMagnetLabel, hasBallAction, isGoalkeeper, lerp, logEvent, pitch,
  rotatePlayerBodyAlongMovement, rotatePlayerBodyToward, teams, uniquePrincipleLabels, state,
  getOtherTeamId, getPlannedPossessionTeamId, getDefensiveLineX, getDefensiveLineCenterY,
  getDefensiveCompactLineIntegritySettings, clampToCircle, getEditableRadius,
  buildDefensiveAutoV2Intents, applyDefensiveAutoV2RelationshipLayer,
  applyOffensiveAutopilotForCurrentAction, getDefensiveAutopilotGroupsForTeam,
}) {
  function applyReachableDefensiveLineCohesion(
    teamId,
    plannedPositions,
    profile,
    ballPoint,
    presserId = null
  ) {
    if (!ballPoint || !profile || profile.phaseKey === "highPress" || profile.phaseKey === "setPiece") {
      return;
    }
    const groups = getDefensiveAutopilotGroupsForTeam(teamId, profile.phaseKey);
    const phaseWeights = {
      boxDefending: {
        center: 0.84,
        depth: 0.8,
        slot: 0.88,
        forwardSlot: 0.56,
      },
      lowBlock: {
        center: 0.78,
        depth: 0.72,
        slot: 0.84,
        forwardSlot: 0.52,
      },
      midBlock: {
        center: 0.48,
        depth: 0.42,
        slot: 0.54,
        forwardSlot: 0.34,
      },
    };
    const weights = phaseWeights[profile.phaseKey] ?? phaseWeights.midBlock;
    ["back", "midfield", "forward"].forEach((lineKey) => {
      const settings = getDefensiveCompactLineIntegritySettings(profile, lineKey);
      if (!settings) {
        return;
      }
      const linePlayers = (groups[lineKey] ?? []).filter(
        (player) => !isGoalkeeper(player) && plannedPositions.has(player.id)
      );
      if (linePlayers.length < 2) {
        return;
      }
      const currentPositions = linePlayers.map((player) => plannedPositions.get(player.id));
      const currentCenterY =
  currentPositions.reduce((total, point) => total + point.y, 0) / currentPositions.length;
      const currentLineX =
  currentPositions.reduce((total, point) => total + point.x, 0) / currentPositions.length;
      const lineWidth = settings.gap * (linePlayers.length - 1);
      const desiredCenterY = getDefensiveLineCenterY(lineKey, profile, ballPoint, lineWidth);
      const desiredLineX = getDefensiveLineX(teamId, lineKey, ballPoint, profile);
      const cohesiveCenterY = lerp(currentCenterY, desiredCenterY, weights.center);
      const cohesiveLineX = lerp(currentLineX, desiredLineX, weights.depth);
      const slotWeight = lineKey === "forward" ? weights.forwardSlot : weights.slot;
      linePlayers.forEach((player, index) => {
        const currentPosition = plannedPositions.get(player.id);
        const lineSlot = clampToPitch({
          x: cohesiveLineX,
          y: clamp(cohesiveCenterY - lineWidth / 2 + settings.gap * index, 3.1, pitch.width - 3.1),
        }, 2.2);
        const isPresser = presserId && player.id === presserId;
        const playerSlotWeight = isPresser ? slotWeight * settings.presserScale : slotWeight;
        const cohesiveTarget = clampToPitch({
          x: lerp(currentPosition.x, lineSlot.x, playerSlotWeight),
          y: lerp(currentPosition.y, lineSlot.y, playerSlotWeight),
        }, 2.2);
        const origin = getActionOrigin(player);
        const reachableCohesiveTarget = clampToPitch(
          clampToCircle(cohesiveTarget, origin, getEditableRadius(player)),
          2
        );
        plannedPositions.set(player.id, reachableCohesiveTarget);
      });
    });
  }
  function applyDefensiveAutopilotForCurrentAction(options = {}) {
    if (!state.defensiveAutopilot || !hasBallAction() || state.isRunning || state.sequence.isPlaying) {
      return false;
    }
    const possessionTeamId = getPlannedPossessionTeamId();
    const defensiveTeamId = getOtherTeamId(possessionTeamId);
    if (!defensiveTeamId) {
      return false;
    }
    const ballPoint = cloneVector(state.ball.target ?? state.draftStep?.target ?? state.ball.position);
    const { targets, presser, profile, protectionLabels, focusPoint } = buildDefensiveAutopilotTargets(defensiveTeamId, ballPoint);
    const orientationPoint = focusPoint ?? ballPoint;
    let movedPlayers = 0;
    let autoV2RelationshipLabels = [];
    if (state.draftStep) {
      state.draftStep.defensiveAutopilot = {
        teamId: defensiveTeamId,
        ballFocusPoint: cloneVector(orientationPoint),
        presserPlayerId: presser?.id ?? null,
        phaseKey: profile.phaseKey,
        phaseLabel: profile.phaseLabel,
        protectionLabels: protectionLabels ?? [],
      };
    }
    const plannedPositions = new Map();
    const defensivePlayers = state.players.filter((player) => player.team === defensiveTeamId);
    defensivePlayers.forEach((player) => {
      const target = targets.get(player.id);
      if (!target) {
        return;
      }
      if (!player.actionOrigin) {
        player.actionOrigin = cloneVector(player.position);
      }
      const origin = getActionOrigin(player);
      plannedPositions.set(
        player.id,
        clampToPitch(clampToCircle(target, origin, getEditableRadius(player)), 2)
      );
    });
    applyReachableDefensiveLineCohesion(
      defensiveTeamId,
      plannedPositions,
      profile,
      ballPoint,
      presser?.id ?? null
    );
    autoV2RelationshipLabels = applyDefensiveAutoV2RelationshipLayer(
      defensiveTeamId,
      plannedPositions,
      profile,
      ballPoint,
      presser ?? null
    );
    const defensiveIntents = buildDefensiveAutoV2Intents(
      defensiveTeamId,
      defensivePlayers,
      plannedPositions,
      profile,
      presser?.id ?? null
    );
    if (state.draftStep?.defensiveAutopilot) {
      state.draftStep.defensiveAutopilot.behaviorVersion = "v2";
      state.draftStep.defensiveAutopilot.intents = defensiveIntents;
      state.draftStep.defensiveAutopilot.protectionLabels = uniquePrincipleLabels([
        ...(protectionLabels ?? []),
        ...(autoV2RelationshipLabels ?? []),
      ]);
    }
    defensivePlayers.forEach((player) => {
      if (player.team !== defensiveTeamId) {
        return;
      }
      const reachableTarget = plannedPositions.get(player.id);
      if (!reachableTarget) {
        return;
      }
      if (!player.actionOrigin) {
        player.actionOrigin = cloneVector(player.position);
      }
      const previousPosition = cloneVector(player.position);
      if (distance(previousPosition, reachableTarget) > 0.03) {
        movedPlayers += 1;
      }
      player.position = reachableTarget;
      if (distance(previousPosition, reachableTarget) > 0.04) {
        rotatePlayerBodyAlongMovement(player, previousPosition, reachableTarget, 0.76);
      }
      rotatePlayerBodyToward(player, orientationPoint, presser?.id === player.id ? 0.62 : 0.42);
    });
    if (movedPlayers > 0 && !options.silent) {
      const presserText = presser ? ` ${getPlayerMagnetLabel(presser)} starts the pressure.` : "";
      const protectionText = protectionLabels?.length ? ` ${protectionLabels.join("; ")}.` : "";
      const relationshipText = autoV2RelationshipLabels?.length ? ` ${autoV2RelationshipLabels.join("; ")}.` : "";
      logEvent(
  `Defensive autopilot shaped ${teams[defensiveTeamId].name} into a compact ${profile.phaseLabel.toLowerCase()} from ${teams[defensiveTeamId].formation} / ${profile.styleLabel}.${presserText}${protectionText}${relationshipText}`
      );
    }
    return movedPlayers > 0;
  }
  function applyAutopilotsForCurrentAction(options = {}) {
    const offensiveApplied = applyOffensiveAutopilotForCurrentAction(options);
    const defensiveApplied = applyDefensiveAutopilotForCurrentAction(options);
    return offensiveApplied || defensiveApplied;
  }

  return {
    applyReachableDefensiveLineCohesion, applyDefensiveAutopilotForCurrentAction,
    applyAutopilotsForCurrentAction,
  };
}
