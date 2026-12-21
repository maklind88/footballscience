import { createDecisionVariation } from "./decision-variation.mjs";
export function createGameSimulatorGeometryHelpers(deps = {}) {
  const {
    formationMagnetLabels,
    getActionSpaceValue,
    getAutoPilotCandidatePattern,
    getAutoPilotRoleStrength,
    getBallControlOffsetMeters,
    getPitchLaneIndex,
    getPitchThreatProfile,
    getPlayerDecisionContext,
    getPlayerTeamId,
    getPlayerTendency,
    getRecentPossessionSteps,
    getRecordedStepPattern,
    intelligenceRoleArchetypes,
    isTransitionAttackStyle,
    pitch,
    sprintRoleArchetypes,
    teamRosterOrder,
    teams,
  } = deps;

  function getPlayerMagnetLabel(player) {
    if (!player) {
      return "";
    }
    const teamId = getPlayerTeamId(player);
    const roster = teamRosterOrder[teamId] ?? [];
    const slotIndex = roster.indexOf(player.id);
    const formation = teams[teamId]?.formation;
    const formationLabels = formationMagnetLabels[formation];
    if (slotIndex >= 0 && formationLabels?.[slotIndex]) {
      return formationLabels[slotIndex];
    }
    const role = player.role ?? "";
    const shortLabel = player.shortLabel ?? "";
    if (/goalkeeper/i.test(role) || shortLabel === "GK") return "GK";
    if (/center back/i.test(role) || /^(LCB|RCB|CB)$/i.test(shortLabel)) return "CB";
    if (/wing-back/i.test(role) || /^(LM|RM)$/i.test(shortLabel)) return "WB";
    if (/left back/i.test(role) || shortLabel === "LB") return "LB";
    if (/right back/i.test(role) || shortLabel === "RB") return "RB";
    if (/back/i.test(role) && !/center back/i.test(role)) {
      return player.position.y <= pitch.width / 2 ? "LB" : "RB";
    }
    if (shortLabel === "6" || /holding midfielder/i.test(role)) return "6";
    if (shortLabel === "10" || /attacking midfielder/i.test(role)) return "10";
    if (shortLabel === "8" || /no\. 8|central midfielder/i.test(role)) return "8";
    if (/striker|centre forward/i.test(role) || /^ST$/i.test(shortLabel)) return "9";
    if (/winger|forward/i.test(role) || /^(LW|RW)$/i.test(shortLabel)) return "W";
    return shortLabel;
  }
  function vec(x, y) {
    return { x, y };
  }
  function cloneVector(point) {
    return { x: point.x, y: point.y };
  }
  function cloneSecurePossession(securePossession) {
    if (!securePossession) {
      return null;
    }
    return {
      ...securePossession,
      opponentPlayerIds: Array.isArray(securePossession.opponentPlayerIds)
        ? [...securePossession.opponentPlayerIds]
        : undefined,
      point: securePossession.point ? cloneVector(securePossession.point) : null,
      escapePoint: securePossession.escapePoint ? cloneVector(securePossession.escapePoint) : null,
    };
  }
  function cloneGoalEvent(goal) {
    if (!goal) {
      return null;
    }
    return {
      scoringTeamId: goal.scoringTeamId ?? null,
      concedingTeamId: goal.concedingTeamId ?? null,
      side: goal.side ?? null,
      scoredAt: Number.isFinite(goal.scoredAt) ? goal.scoredAt : 0,
      point: goal.point ? cloneVector(goal.point) : null,
      displayPoint: goal.displayPoint ? cloneVector(goal.displayPoint) : null,
    };
  }
  function cloneShotPlacement(placement) {
    if (!placement) {
      return null;
    }
    return {
      intendedTarget: placement.intendedTarget ? cloneVector(placement.intendedTarget) : null,
      executedTarget: placement.executedTarget ? cloneVector(placement.executedTarget) : null,
      errorMeters: Number.isFinite(placement.errorMeters) ? placement.errorMeters : 0,
      missRisk: Number.isFinite(placement.missRisk) ? placement.missRisk : 0,
      executionQuality: Number.isFinite(placement.executionQuality) ? placement.executionQuality : 0,
      pressure: Number.isFinite(placement.pressure) ? placement.pressure : 0,
      angleQuality: Number.isFinite(placement.angleQuality) ? placement.angleQuality : 0,
      blockRisk: Number.isFinite(placement.blockRisk) ? placement.blockRisk : 0,
      goalDistance: Number.isFinite(placement.goalDistance) ? placement.goalDistance : 0,
    };
  }
  function subtract(a, b) {
    return {
      x: a.x - b.x,
      y: a.y - b.y,
    };
  }
  function clamp(value, min, max) { return Math.max(min, Math.min(max, value)); }
  function lerp(start, end, ratio) { return start + (end - start) * ratio; }
  function randomBetween(min, max) { return min + Math.random() * (max - min); }
  function randomSign() { return Math.random() < 0.5 ? -1 : 1; }
  function addPointNoise(point, radiusMeters = 0, inset = pitch.inset) {
    if (!point || radiusMeters <= 0) {
      return point ? cloneVector(point) : point;
    }
    const angle = randomBetween(0, Math.PI * 2);
    const radius = Math.sqrt(Math.random()) * radiusMeters;
    return clampToPitch({
      x: point.x + Math.cos(angle) * radius,
      y: point.y + Math.sin(angle) * radius,
    }, inset);
  }
  function chooseWeightedOption(options, getWeight) {
    const weighted = options
      .map((option) => ({
        option,
        weight: Math.max(0, getWeight(option)),
      }))
      .filter((entry) => entry.weight > 0);
    if (!weighted.length) {
      return options[0] ?? null;
    }
    const totalWeight = weighted.reduce((total, entry) => total + entry.weight, 0);
    let cursor = Math.random() * totalWeight;
    for (const entry of weighted) {
      cursor -= entry.weight;
      if (cursor <= 0) {
        return entry.option;
      }
    }
    return weighted[weighted.length - 1].option;
  }
  const {
    getNaturalDecisionDiversityWeight, getAutoPilotDecisionPersonalityWeight,
    chooseScoredCandidateWithVariation,
  } = createDecisionVariation({
    getActionSpaceValue, getAutoPilotCandidatePattern, getAutoPilotRoleStrength, getPitchLaneIndex,
    getPitchThreatProfile, getPlayerDecisionContext, getPlayerTendency, getRecentPossessionSteps,
    getRecordedStepPattern, isTransitionAttackStyle, clamp, randomBetween, chooseWeightedOption,
    getPlayerBallControlPoint,
  });

  function clampToPitch(point, inset = pitch.inset) {
    return {
      x: clamp(point.x, inset, pitch.length - inset),
      y: clamp(point.y, inset, pitch.width - inset),
    };
  }
  function distance(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function normalize(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const length = Math.sqrt(dx * dx + dy * dy);
    if (length === 0) {
      return { x: 0, y: 0 };
    }
    return {
      x: dx / length,
      y: dy / length,
    };
  }
  function moveTowards(from, to, maxDistance) {
    const remaining = distance(from, to);
    if (remaining <= maxDistance) {
      return cloneVector(to);
    }
    const direction = normalize(from, to);
    return {
      x: from.x + direction.x * maxDistance,
      y: from.y + direction.y * maxDistance,
    };
  }
  function normalizeAngle(angle) {
    let next = angle;
    while (next > Math.PI) {
      next -= Math.PI * 2;
    }
    while (next < -Math.PI) {
      next += Math.PI * 2;
    }
    return next;
  }
  function angleBetween(from, to) { return Math.atan2(to.y - from.y, to.x - from.x); }
  function angleDifference(a, b) { return Math.abs(normalizeAngle(a - b)); }
  function getTeamAttackAngle(teamId) { return teamId === "home" ? 0 : Math.PI; }
  function getPlayerFacingAngle(player) { return Number.isFinite(player.bodyAngle) ? player.bodyAngle : getTeamAttackAngle(player.team); }
  function rotatePlayerBodyToward(player, targetPoint, blend = 1) {
    if (!targetPoint) {
      return;
    }
    const desiredAngle = angleBetween(player.position, targetPoint);
    const currentAngle = getPlayerFacingAngle(player);
    const delta = normalizeAngle(desiredAngle - currentAngle);
    player.bodyAngle = normalizeAngle(currentAngle + delta * clamp(blend, 0, 1));
  }
  function rotatePlayerBodyTowardAngle(player, desiredAngle, blend = 1, maxTurn = Infinity) {
    if (!player || !Number.isFinite(desiredAngle)) {
      return;
    }
    const currentAngle = getPlayerFacingAngle(player);
    let delta = normalizeAngle(desiredAngle - currentAngle);
    if (Number.isFinite(maxTurn)) {
      delta = clamp(delta, -Math.abs(maxTurn), Math.abs(maxTurn));
    }
    player.bodyAngle = normalizeAngle(currentAngle + delta * clamp(blend, 0, 1));
  }
  function rotatePlayerBodyAlongMovement(player, fromPoint, toPoint, blend = 1) {
    if (!player || !fromPoint || !toPoint || distance(fromPoint, toPoint) <= 0.001) {
      return;
    }
    const desiredAngle = angleBetween(fromPoint, toPoint);
    const currentAngle = getPlayerFacingAngle(player);
    const delta = normalizeAngle(desiredAngle - currentAngle);
    player.bodyAngle = normalizeAngle(currentAngle + delta * clamp(blend, 0, 1));
  }
  function getBallAwareBodyAngle(player, focusPoint) {
    if (!player || !focusPoint) {
      return player ? getPlayerFacingAngle(player) : 0;
    }
    const ballAngle = angleBetween(player.position, focusPoint);
    const nextPlayAngle = getTeamAttackAngle(player.team);
    const attackBias = clamp(
      normalizeAngle(nextPlayAngle - ballAngle) * 0.26,
      -Math.PI / 7.5,
      Math.PI / 7.5
    );
    return normalizeAngle(ballAngle + attackBias);
  }
  function getPlayerBallControlPoint(player) {
    const facingAngle = getPlayerFacingAngle(player);
    const controlOffset = getBallControlOffsetMeters();
    return clampToPitch({
      x: player.position.x + Math.cos(facingAngle) * controlOffset,
      y: player.position.y + Math.sin(facingAngle) * controlOffset,
    });
  }
  function getPreferredFootOffsetAngle(player) { return player?.preferredFoot === "left" ? Math.PI / 7.5 : -Math.PI / 7.5; }
  function getFootUsageScore(player, referenceAngle, baseAngle = getPlayerFacingAngle(player)) {
    if (!player || !Number.isFinite(referenceAngle)) {
      return 0.82;
    }
    const preferredPocketAngle = normalizeAngle(baseAngle + getPreferredFootOffsetAngle(player));
    const alternatePocketAngle = normalizeAngle(baseAngle - getPreferredFootOffsetAngle(player));
    const preferredAlignment = 1 - angleDifference(referenceAngle, preferredPocketAngle) / Math.PI;
    const alternateAlignment = 1 - angleDifference(referenceAngle, alternatePocketAngle) / Math.PI;
    const weakFootQuality = clamp(player.weakFootQuality ?? 0.68, 0.45, 0.92);
    return clamp(
      Math.max(preferredAlignment, alternateAlignment * weakFootQuality),
      0.2,
      1
    );
  }
  function blendAngles(angleA, angleB, weightA = 0.5, weightB = 0.5) {
    const x = Math.cos(angleA) * weightA + Math.cos(angleB) * weightB;
    const y = Math.sin(angleA) * weightA + Math.sin(angleB) * weightB;
    if (Math.abs(x) <= 0.0001 && Math.abs(y) <= 0.0001) {
      return angleA;
    }
    return Math.atan2(y, x);
  }
  function projectPointOnSegment(point, segmentStart, segmentEnd) {
    const dx = segmentEnd.x - segmentStart.x;
    const dy = segmentEnd.y - segmentStart.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) {
      return cloneVector(segmentStart);
    }
    const t = clamp(
      ((point.x - segmentStart.x) * dx + (point.y - segmentStart.y) * dy) / lengthSquared,
      0,
      1
    );
    return {
      x: segmentStart.x + dx * t,
      y: segmentStart.y + dy * t,
    };
  }
  function projectPointOnSegmentWithRatio(point, segmentStart, segmentEnd) {
    const dx = segmentEnd.x - segmentStart.x;
    const dy = segmentEnd.y - segmentStart.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) {
      return {
        point: cloneVector(segmentStart),
        ratio: 0,
      };
    }
    const ratio = clamp(
      ((point.x - segmentStart.x) * dx + (point.y - segmentStart.y) * dy) / lengthSquared,
      0,
      1
    );
    return {
      point: {
        x: segmentStart.x + dx * ratio,
        y: segmentStart.y + dy * ratio,
      },
      ratio,
    };
  }
  function formatTime(seconds) {
    return `${seconds.toFixed(2)} s`;
  }
  function formatSpeed(value) {
    return `${value.toFixed(1)} m/s`;
  }
  function formatMeters(value) {
    return `${value.toFixed(1)} m`;
  }
  function getIntelligenceArchetype(blueprint) {
    return (
      intelligenceRoleArchetypes.find((archetype) =>
        archetype.test(blueprint.role, blueprint.shortLabel)
      ) ?? intelligenceRoleArchetypes[intelligenceRoleArchetypes.length - 1]
    );
  }
  function getSprintArchetype(blueprint) {
    const roleLabel = blueprint?.team
      ? getPlayerMagnetLabel(blueprint) || blueprint.shortLabel
      : blueprint?.shortLabel;
    return (
      sprintRoleArchetypes.find((archetype) =>
        archetype.test(blueprint.role, roleLabel)
      ) ?? sprintRoleArchetypes[sprintRoleArchetypes.length - 1]
    );
  }

  return {
    getPlayerMagnetLabel,
    vec,
    cloneVector,
    cloneSecurePossession,
    cloneGoalEvent,
    cloneShotPlacement,
    subtract,
    clamp,
    lerp,
    randomBetween,
    randomSign,
    addPointNoise,
    chooseWeightedOption,
    getNaturalDecisionDiversityWeight,
    getAutoPilotDecisionPersonalityWeight,
    chooseScoredCandidateWithVariation,
    clampToPitch,
    distance,
    normalize,
    moveTowards,
    normalizeAngle,
    angleBetween,
    angleDifference,
    getTeamAttackAngle,
    getPlayerFacingAngle,
    rotatePlayerBodyToward,
    rotatePlayerBodyTowardAngle,
    rotatePlayerBodyAlongMovement,
    getBallAwareBodyAngle,
    getPlayerBallControlPoint,
    getPreferredFootOffsetAngle,
    getFootUsageScore,
    blendAngles,
    projectPointOnSegment,
    projectPointOnSegmentWithRatio,
    formatTime,
    formatSpeed,
    formatMeters,
    getIntelligenceArchetype,
    getSprintArchetype,
  };
}
