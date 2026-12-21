export function createSetupKickoffShapes({
  angleBetween, ballRadiusMeters, chooseScoredCandidateWithVariation, chooseWeightedOption, clamp,
  clampToPitch, defaultKickoffTeamId, defensiveAutopilotProfiles, defensivePhaseProfiles,
  getAttackDirectionSign, getDefensiveAutopilotLineKey, getDefensiveCompactLineIntegritySettings,
  getDefensiveGoalkeeperTarget, getDefensiveLineCenterY, getDefensiveLineX, getDefensiveUnitGap,
  getOffensiveAutopilotProfile, getOffensiveRoleKey, getOtherTeamId, getPlayerMagnetLabel,
  getTeamAttackAngle, getTeamAttackStyleProfile, getTeamDefenseStyleKey, getTeamDefenseStyleProfile,
  isFrontLineRole, isGoalkeeper, pitch, playerRadiusMeters, randomBetween, randomSign,
  teamRosterOrder, teams, state, getKickoffSpot, getKickoffTakerId, findTeamPlayerByMagnetLabel,
  getPlayerTeamId, getFormationPositions,
}) {
  function getKickoffSupportId(teamId = defaultKickoffTeamId, players = state.players) {
    return (
      findTeamPlayerByMagnetLabel(teamId, "6", players)?.id ??
  findTeamPlayerByMagnetLabel(teamId, "8", players)?.id ??
  findTeamPlayerByMagnetLabel(teamId, "10", players)?.id ??
  (teamId === "away" ? "A8" : "H6")
    );
  }
  function chooseKickoffSupportId(teamId = defaultKickoffTeamId, players = state.players) {
    const formation = teams[teamId]?.formation ?? "4-3-3";
    const styleProfile = getTeamAttackStyleProfile(teamId);
    const candidates = players
      .filter((player) => getPlayerTeamId(player) === teamId && !isGoalkeeper(player) && player.id !== getKickoffTakerId(teamId))
      .map((player) => {
        const label = getPlayerMagnetLabel(player);
        const roleKey = getOffensiveRoleKey(player, formation);
        const roleScore =
  roleKey === "pivot"
    ? 1.1 + styleProfile.shortSupport * 0.5
    : roleKey === "connector"
      ? 0.92 + styleProfile.tempo * 0.42
      : roleKey === "secondStriker"
        ? 0.68 + styleProfile.directness * 0.44
        : roleKey === "wideBack"
          ? 0.42 + styleProfile.widthMultiplier * 0.18
          : 0.16;
        const labelScore =
  label === "6"
    ? 0.38
    : label === "8"
      ? 0.32
      : label === "10"
        ? 0.28 + styleProfile.directness * 0.16
        : 0;
        return {
          player,
          score: roleScore + labelScore + randomBetween(-0.18, 0.22),
        };
      })
      .filter((candidate) => candidate.score >= 0.32);
    return chooseScoredCandidateWithVariation(candidates, styleProfile, {
      tolerance: 0.95,
      temperature: 0.36,
    })?.player.id ?? getKickoffSupportId(teamId, players);
  }
  function getKickoffSupportPoint(teamId, support = null) {
    const kickoffSpot = getKickoffSpot();
    const styleProfile = getTeamAttackStyleProfile(teamId);
    const sign = getAttackDirectionSign(teamId);
    const label = getPlayerMagnetLabel(support);
    const diagonalPreference =
  label === "8" || label === "10"
    ? 1
    : styleProfile.directness >= 0.62
      ? 0.8
      : 0.45;
    const side = randomSign();
    const dropDistance = randomBetween(4.7, 7.4) + (styleProfile.shortSupport - 0.5) * 0.9;
    const diagonalDistance = randomBetween(1.4, 5.8) * diagonalPreference;
    return clampToPitch({
      x: kickoffSpot.x - sign * dropDistance,
      y: kickoffSpot.y + side * diagonalDistance,
    }, 2);
  }
  const kickoffOpeningProfiles = {
    "secure-backline": {
      key: "secure-backline",
      label: "secure back-line opening",
      receiverRoles: ["rest", "gk", "pivot"],
      firstTouchMode: "inside",
      weight: (profile) =>
        0.36 + profile.shortSupport * 0.4 + profile.recycleWindow * 0.34 + (profile.directness < 0.5 ? 0.18 : 0),
    },
    "pivot-turnout": {
      key: "pivot-turnout",
      label: "pivot turnout",
      receiverRoles: ["pivot", "connector", "rest"],
      firstTouchMode: "forward",
      weight: (profile) =>
        0.32 + profile.shortSupport * 0.28 + profile.tempo * 0.24 + profile.lineBreakBias * 0.18,
    },
    "wide-release": {
      key: "wide-release",
      label: "wide release",
      receiverRoles: ["wideBack", "connector", "wideForward"],
      firstTouchMode: "inside",
      weight: (profile) =>
        0.22 + profile.widthDiscipline * 0.34 + profile.overlapBias * 0.32 + profile.crossBias * 0.22 + profile.switchBias * 0.12,
    },
    "weak-side-shift": {
      key: "weak-side-shift",
      label: "weak-side shift",
      receiverRoles: ["wideBack", "pivot", "connector"],
      firstTouchMode: "inside",
      weight: (profile) =>
        0.2 + profile.switchBias * 0.46 + profile.widthDiscipline * 0.2 + (profile.directness < 0.58 ? 0.12 : 0),
    },
    "vertical-second-touch": {
      key: "vertical-second-touch",
      label: "vertical second touch",
      receiverRoles: ["connector", "secondStriker", "wideBack", "pivot"],
      firstTouchMode: "forward",
      weight: (profile) =>
        0.16 + profile.directness * 0.44 + profile.lineBreakBias * 0.34 + profile.progressionUrgency * 0.26 + profile.tempo * 0.12,
    },
  };
  const kickoffOpeningMemory = {
    home: [],
    away: [],
  };
  function getRecentKickoffOpeningPenalty(teamId, openingKey) {
    if (!teamId || !openingKey) {
      return 0;
    }
    return (kickoffOpeningMemory[teamId] ?? []).reduce((penalty, key, index) => {
      if (key !== openingKey) {
        return penalty;
      }
      return penalty + (index === 0 ? 0.52 : 0.18 / (index + 0.75));
    }, 0);
  }
  function rememberKickoffOpening(teamId, openingKey) {
    if (!teamId || !openingKey || !kickoffOpeningMemory[teamId]) {
      return;
    }
    const memory = kickoffOpeningMemory[teamId];
    memory.unshift(openingKey);
    if (memory.length > 10) {
      memory.length = 10;
    }
  }
  function chooseKickoffOpeningProfile(teamId) {
    const profile = getOffensiveAutopilotProfile(teamId, getKickoffSpot(), "setPiece");
    const entries = Object.entries(kickoffOpeningProfiles);
    const selectedEntry = chooseWeightedOption(entries, ([key, opening]) => {
      const repeatPenalty = getRecentKickoffOpeningPenalty(teamId, key);
      return opening.weight(profile) + randomBetween(-0.05, 0.12) - repeatPenalty;
    });
    const [, opening] = selectedEntry ?? entries[0];
    rememberKickoffOpening(teamId, opening.key);
    return opening;
  }
  function clampKickoffPlayerToOwnHalf(point, teamId) {
    const center = getKickoffSpot();
    const isHome = teamId === "home";
    return {
      x: isHome
        ? clamp(point.x, 2, center.x - 1.8)
        : clamp(point.x, center.x + 1.8, pitch.length - 2),
      y: clamp(point.y, 2, pitch.width - 2),
    };
  }
  function applyKickoffShapeVariation(players, kickoffTeamId, protectedIds = new Set()) {
    const center = getKickoffSpot();
    players.forEach((player) => {
      const teamId = getPlayerTeamId(player);
      if (!teamId || protectedIds.has(player.id)) {
        return;
      }
      const attackSign = getAttackDirectionSign(teamId);
      const isKickoffTeam = teamId === kickoffTeamId;
      const roleKey = getOffensiveRoleKey(player, teams[teamId]?.formation);
      const attackProfile = getTeamAttackStyleProfile(teamId);
      const defenseProfile = getTeamDefenseStyleProfile(teamId);
      let xShift = randomBetween(-1.2, 1.2);
      let yShift = randomBetween(-2.1, 2.1);
      if (isKickoffTeam) {
        const stretch =
  (attackProfile.directness - 0.5) * 2.6 +
  (attackProfile.tempo - 0.5) * 1.5;
        const widthPull =
  roleKey === "wideBack" || roleKey === "wideForward"
    ? randomBetween(0.4, 2.4) * Math.sign(player.position.y - center.y || randomSign())
    : 0;
        const frontPush = isFrontLineRole(roleKey) ? randomBetween(0.6, 2.6) : 0;
        const restDrop = roleKey === "rest" || roleKey === "pivot" ? randomBetween(-1.8, 0.6) : 0;
        xShift += attackSign * (stretch + frontPush + restDrop);
        yShift += widthPull;
      } else {
        const pressIntent = defenseProfile.pressingIntensity ?? 0.5;
        const lineIntent = defenseProfile.preferredPhase === "highPress"
          ? 2.8
          : defenseProfile.preferredPhase === "lowBlock" || defenseProfile.preferredPhase === "boxDefending"
            ? -1.8
            : 0.4;
        const compactPull = defenseProfile.blockWidthMultiplier <= 0.92 ? 0.18 : 0.08;
        xShift += attackSign * (lineIntent + pressIntent * randomBetween(0.2, 1.8));
        yShift += (center.y - player.position.y) * compactPull + randomBetween(-1.1, 1.1);
      }
      player.position = clampKickoffPlayerToOwnHalf({
        x: player.position.x + xShift,
        y: player.position.y + yShift,
      }, teamId);
      player.bodyAngle = getTeamAttackAngle(teamId);
    });
  }
  function getKickoffDefensivePhaseKey(teamId) {
    const preferredPhase = getTeamDefenseStyleProfile(teamId).preferredPhase;
    if (preferredPhase === "highPress") {
      return "highPress";
    }
    if (preferredPhase === "lowBlock" || preferredPhase === "boxDefending") {
      return "lowBlock";
    }
    return "midBlock";
  }
  function getKickoffDefensiveSetupProfile(teamId, phaseKey = getKickoffDefensivePhaseKey(teamId)) {
    const formation = teams[teamId]?.formation ?? "4-3-3";
    const formationProfile = defensiveAutopilotProfiles[formation] ?? defensiveAutopilotProfiles["4-3-3"];
    const referenceProfile = defensiveAutopilotProfiles["4-3-3"];
    const phaseProfile = defensivePhaseProfiles[phaseKey] ?? defensivePhaseProfiles.midBlock;
    const styleKey = getTeamDefenseStyleKey(teamId);
    const styleProfile = getTeamDefenseStyleProfile(teamId);
    const gapWeight = phaseProfile.formationGapWeight ?? 0.4;
    const widthWeight = phaseProfile.formationWidthWeight ?? 0.45;
    return {
      ...phaseProfile,
      formation,
      phaseKey,
      phaseLabel: phaseProfile.label,
      styleKey,
      styleLabel: styleProfile.label,
      stylePrincipleLabel: styleProfile.principleLabel,
      threatResponse: {},
      lineActionAdjustment: {
        mode: "hold",
        shift: 0,
        heightDelta: 0,
        label: null,
      },
      pressingIntensity: styleProfile.pressingIntensity,
      tackleIntent: styleProfile.tackleIntent,
      blockWidth: clamp(
        (phaseProfile.blockWidth + (formationProfile.blockWidth - referenceProfile.blockWidth) * widthWeight) *
  styleProfile.blockWidthMultiplier,
        phaseProfile.minBlockWidth,
        phaseProfile.maxBlockWidth
      ),
      ballSideShift: clamp(
        phaseProfile.ballSideShift +
  (formationProfile.ballSideShift - referenceProfile.ballSideShift) * 0.45 +
  styleProfile.ballSideShiftOffset,
        0.36,
        0.82
      ),
      wideCompression: clamp(
        phaseProfile.wideCompression +
  (formationProfile.wideCompression - referenceProfile.wideCompression) * 0.35,
        0.7,
        0.92
      ),
      backToBall: clamp(
        phaseProfile.backToBall +
  (formationProfile.backToBall - referenceProfile.backToBall) * gapWeight +
  styleProfile.backToBallOffset,
        5,
        30
      ),
      backToMidfield: clamp(
        phaseProfile.backToMidfield +
  (formationProfile.backToMidfield - referenceProfile.backToMidfield) * gapWeight +
  styleProfile.lineGapOffset,
        4.5,
        12.5
      ),
      midfieldToForward: clamp(
        phaseProfile.midfieldToForward +
  (formationProfile.midfieldToForward - referenceProfile.midfieldToForward) * gapWeight +
  styleProfile.lineGapOffset,
        4.5,
        12.5
      ),
      pressOffset: clamp(
        (phaseProfile.pressOffset + (formationProfile.pressOffset - referenceProfile.pressOffset) * 0.35) *
  styleProfile.pressOffsetMultiplier,
        0.55,
        2.7
      ),
      maxBackLineFromOwnGoal: clamp(
        phaseProfile.maxBackLineFromOwnGoal +
  (formationProfile.maxBackLineFromOwnGoal - referenceProfile.maxBackLineFromOwnGoal) * 0.35 +
  styleProfile.lineHeightOffset,
        phaseProfile.minBackLineFromOwnGoal + 3,
        pitch.length - 8
      ),
      minBackLineFromOwnGoal: clamp(
        (phaseProfile.minBackLineFromOwnGoal ?? 9) + styleProfile.lineHeightOffset,
        7,
        pitch.length - 22
      ),
    };
  }
  function applyKickoffDefensiveStructure(players, kickoffTeamId) {
    const defendingTeamId = getOtherTeamId(kickoffTeamId);
    if (!defendingTeamId) {
      return;
    }
    const kickoffSpot = getKickoffSpot();
    const phaseKey = getKickoffDefensivePhaseKey(defendingTeamId);
    const profile = getKickoffDefensiveSetupProfile(defendingTeamId, phaseKey);
    const formation = teams[defendingTeamId]?.formation ?? "4-3-3";
    const roster = teamRosterOrder[defendingTeamId] ?? [];
    const basePositions = getFormationPositions(formation, defendingTeamId);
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
      .filter((player) => getPlayerTeamId(player) === defendingTeamId)
      .forEach((player) => {
        groups[getDefensiveAutopilotLineKey(player, formation, phaseKey)].push(player);
      });
    Object.values(groups).forEach((group) => {
      group.sort((a, b) => (baseYById.get(a.id) ?? a.position.y) - (baseYById.get(b.id) ?? b.position.y));
    });
    groups.gk.forEach((player) => {
      const target = getDefensiveGoalkeeperTarget(defendingTeamId, kickoffSpot, profile);
      player.position = clampKickoffPlayerToOwnHalf(target, defendingTeamId);
      player.bodyAngle = angleBetween(player.position, kickoffSpot);
      player.actionOrigin = null;
      player.movementProgress = 0;
    });
    ["back", "midfield", "forward"].forEach((lineKey) => {
      const linePlayers = groups[lineKey].filter((player) => !isGoalkeeper(player));
      if (!linePlayers.length) {
        return;
      }
      const integritySettings = getDefensiveCompactLineIntegritySettings(profile, lineKey);
      const gap =
  integritySettings?.gap ??
  clamp(getDefensiveUnitGap(profile, lineKey), lineKey === "forward" ? 8.5 : 8, lineKey === "forward" ? 12 : 10.5);
      const lineWidth = gap * Math.max(0, linePlayers.length - 1);
      const lineX = getDefensiveLineX(defendingTeamId, lineKey, kickoffSpot, profile);
      const centerY = getDefensiveLineCenterY(lineKey, profile, kickoffSpot, lineWidth);
      linePlayers.forEach((player, index) => {
        const slot = {
          x: lineX,
          y: clamp(centerY - lineWidth / 2 + gap * index, 3.2, pitch.width - 3.2),
        };
        player.position = clampKickoffPlayerToOwnHalf(clampToPitch(slot, 2.2), defendingTeamId);
        player.bodyAngle = angleBetween(player.position, kickoffSpot);
        player.actionOrigin = null;
        player.movementProgress = 0;
      });
    });
  }
  function getBallControlOffsetMeters() {
    return playerRadiusMeters * 0.72 + ballRadiusMeters * 0.48;
  }

  return {
    getKickoffSupportId, chooseKickoffSupportId, getKickoffSupportPoint, kickoffOpeningProfiles,
    getRecentKickoffOpeningPenalty, rememberKickoffOpening, chooseKickoffOpeningProfile,
    clampKickoffPlayerToOwnHalf, applyKickoffShapeVariation, getKickoffDefensivePhaseKey,
    getKickoffDefensiveSetupProfile, applyKickoffDefensiveStructure, getBallControlOffsetMeters,
  };
}
