export function createSetupPlayerProfiles({
  clamp, competitionPhysicalProfiles, defaultKickoffTeamId, defaultPhysicalProfileKey,
  getIntelligenceArchetype, getPlayerMagnetLabel, getSprintArchetype, intelligenceLabelBoosts, pitch,
  playerTendencyTemplates, vec, state, roundTo,
}) {
  function getActivePhysicalProfileKey() {
    try {
      return state?.physicalProfile ?? defaultPhysicalProfileKey;
    } catch {
      return defaultPhysicalProfileKey;
    }
  }
  function getCompetitionPhysicalProfile(profileKey = null) {
    const resolvedKey = profileKey ?? getActivePhysicalProfileKey();
    return competitionPhysicalProfiles[resolvedKey] ?? competitionPhysicalProfiles[defaultPhysicalProfileKey];
  }
  function getCompetitionPhysicalLabel(profileKey = null) {
    return getCompetitionPhysicalProfile(profileKey).label;
  }
  function getRolePhysicalMultipliers(playerLike, profileKey = null) {
    const physicalProfile = getCompetitionPhysicalProfile(profileKey);
    const archetype = getSprintArchetype(playerLike);
    return physicalProfile.roleMultipliers?.[archetype.key] ?? {};
  }
  function buildPlayerPhysicalProfile(blueprint, profileKey = null) {
    const physicalProfile = getCompetitionPhysicalProfile(profileKey);
    const roleMultipliers = getRolePhysicalMultipliers(blueprint, physicalProfile.key);
    const baseMaxSpeed = blueprint.baseMaxSpeed ?? blueprint.maxSpeed;
    const baseAcceleration = blueprint.baseAcceleration ?? blueprint.acceleration;
    const baseReactionTime = blueprint.baseReactionTime ?? blueprint.reactionTime;
    const maxSpeedMultiplier =
  physicalProfile.maxSpeedMultiplier * (roleMultipliers.maxSpeedMultiplier ?? 1);
    const accelerationMultiplier =
  physicalProfile.accelerationMultiplier * (roleMultipliers.accelerationMultiplier ?? 1);
    const reactionTimeMultiplier =
  physicalProfile.reactionTimeMultiplier * (roleMultipliers.reactionTimeMultiplier ?? 1);
    const dribbleSpeedMultiplier =
  physicalProfile.dribbleSpeedMultiplier * (roleMultipliers.dribbleSpeedMultiplier ?? 1);
    return {
      key: physicalProfile.key,
      label: physicalProfile.label,
      archetypeKey: getSprintArchetype(blueprint).key,
      baseMaxSpeed,
      baseAcceleration,
      baseReactionTime,
      maxSpeed: roundTo(baseMaxSpeed * maxSpeedMultiplier, 1),
      acceleration: roundTo(baseAcceleration * accelerationMultiplier, 2),
      reactionTime: roundTo(baseReactionTime * reactionTimeMultiplier, 2),
      dribbleSpeedMultiplier,
      ballPowerMultiplier: physicalProfile.ballPowerMultiplier,
    };
  }
  function applyPhysicalProfileToPlayer(player, profileKey = null) {
    const physicalProfile = buildPlayerPhysicalProfile(player, profileKey);
    player.baseMaxSpeed = physicalProfile.baseMaxSpeed;
    player.baseAcceleration = physicalProfile.baseAcceleration;
    player.baseReactionTime = physicalProfile.baseReactionTime;
    player.maxSpeed = physicalProfile.maxSpeed;
    player.acceleration = physicalProfile.acceleration;
    player.reactionTime = physicalProfile.reactionTime;
    player.physicalProfile = physicalProfile;
  }
  function applyPhysicalProfileToPlayers(players, profileKey = null) {
    players.forEach((player) => applyPhysicalProfileToPlayer(player, profileKey));
  }
  function intelligenceScoreToMetric(intelligence, weight, floor = 0.44, ceiling = 0.96) {
    const normalized = clamp((intelligence - 60) / 25, 0, 1);
    return clamp(floor + normalized * 0.38 * weight, floor, ceiling);
  }
  function buildPlayerIntelligenceProfile(blueprint) {
    const archetype = getIntelligenceArchetype(blueprint);
    const intelligence = clamp(
      archetype.baseIntelligence + (intelligenceLabelBoosts[blueprint.shortLabel] ?? 0),
      68,
      90
    );
    const profile = {
      intelligence,
      perception: intelligenceScoreToMetric(intelligence, archetype.weights.perception),
      decisionSpeed: intelligenceScoreToMetric(intelligence, archetype.weights.decisionSpeed),
      decisionQuality: intelligenceScoreToMetric(intelligence, archetype.weights.decisionQuality),
      tacticalDiscipline: intelligenceScoreToMetric(intelligence, archetype.weights.tacticalDiscipline),
      technicalSecurity: intelligenceScoreToMetric(intelligence, archetype.weights.technicalSecurity),
      pressResistance: intelligenceScoreToMetric(intelligence, archetype.weights.pressResistance),
      composure: intelligenceScoreToMetric(intelligence, archetype.weights.composure),
    };
    profile.executionUnderPressure = clamp(
      profile.technicalSecurity * 0.5 +
  profile.pressResistance * 0.25 +
  profile.composure * 0.25,
      0.4,
      0.96
    );
    return profile;
  }
  function buildPlayerSprintProfile(blueprint) {
    const archetype = getSprintArchetype(blueprint);
    return {
      key: archetype.key,
      accelerationFactor: archetype.accelerationFactor,
      maxSpeedFactor: archetype.maxSpeedFactor,
      burstDistance: archetype.burstDistance,
      shortBurstBoost: archetype.shortBurstBoost,
    };
  }
  function getDefaultPlayerTendencyKey(blueprint) {
    const role = blueprint.role ?? "";
    const label = blueprint.shortLabel ?? "";
    if (/goalkeeper/i.test(role)) {
      return "ball-retainer";
    }
    if (/wing-back/i.test(role) || /back/i.test(role) || /^(LB|RB|LM|RM)$/i.test(label)) {
      return "overlap-runner";
    }
    if (/winger|forward/i.test(role) || /^(LW|RW)$/i.test(label)) {
      return "dribbler";
    }
    if (/striker|centre forward/i.test(role) || /^ST$/i.test(label)) {
      return "box-runner";
    }
    if (/holding midfielder/i.test(role) || label === "6") {
      return "ball-retainer";
    }
    if (/no\. 8|central midfielder|attacking midfielder/i.test(role) || label === "8" || label === "10") {
      return "pass-and-move";
    }
    if (/center back/i.test(role) || /^(LCB|RCB|CB)$/i.test(label)) {
      return "line-breaker";
    }
    return "balanced";
  }
  function buildPlayerTendencyProfile(blueprint) {
    const key = blueprint.tendencyKey ?? getDefaultPlayerTendencyKey(blueprint);
    const template = playerTendencyTemplates[key] ?? playerTendencyTemplates.balanced;
    return {
      key,
      label: template.label,
      dribble: template.dribble,
      passAndMove: template.passAndMove,
      earlyCross: template.earlyCross,
      overlap: template.overlap,
      lineBreakPass: template.lineBreakPass,
      retain: template.retain,
      boxRun: template.boxRun,
      switchPlay: template.switchPlay,
    };
  }
  function getPlayerTendency(player, tendencyKey) {
    return clamp(player?.tendencyProfile?.[tendencyKey] ?? 0.5, 0, 1);
  }
  function getKickoffSpot() {
    return vec(pitch.length / 2, pitch.width / 2);
  }
  function getKickoffTakerId(teamId = defaultKickoffTeamId) {
    return teamId === "away" ? "A9" : "H9";
  }
  function findTeamPlayerByMagnetLabel(teamId, label, players = state.players) {
    return players.find((player) => player.team === teamId && getPlayerMagnetLabel(player) === label) ?? null;
  }

  return {
    getActivePhysicalProfileKey, getCompetitionPhysicalProfile, getCompetitionPhysicalLabel,
    getRolePhysicalMultipliers, buildPlayerPhysicalProfile, applyPhysicalProfileToPlayer,
    applyPhysicalProfileToPlayers, intelligenceScoreToMetric, buildPlayerIntelligenceProfile,
    buildPlayerSprintProfile, getDefaultPlayerTendencyKey, buildPlayerTendencyProfile,
    getPlayerTendency, getKickoffSpot, getKickoffTakerId, findTeamPlayerByMagnetLabel,
  };
}
