export function createLiveDefensiveRelationships({
  clamp, distance, getDefendingDirectionSign, getDefensiveAutopilotGroupsForTeam,
  getDefensiveLineCenterY, getDefensiveLineDistanceFromOwnGoal, getDefensiveLineX,
  getDefensiveUnitGap, getDistanceFromOwnGoal, getWideSideSign, isGoalkeeper, lerp, pitch,
  uniquePrincipleLabels, setReachableDefensiveAutoV2Target,
}) {
  function applyDefensiveAutoV2BackLineRelationship(
    teamId,
    plannedPositions,
    groups,
    profile,
    ballPoint,
    presserId = null
  ) {
    const backs = (groups.back ?? [])
      .filter((player) => !isGoalkeeper(player) && plannedPositions.has(player.id))
      .sort((a, b) => plannedPositions.get(a.id).y - plannedPositions.get(b.id).y);
    if (backs.length < 2) {
      return [];
    }
    const desiredGap = clamp(
      getDefensiveUnitGap(profile, "back"),
      profile.phaseKey === "boxDefending" ? 7 : profile.phaseKey === "lowBlock" ? 7.6 : 8.2,
      profile.phaseKey === "highPress" ? 11.6 : 9.8
    );
    const lineWidth = desiredGap * (backs.length - 1);
    const lineX = getDefensiveLineX(teamId, "back", ballPoint, profile);
    const centerY = getDefensiveLineCenterY("back", profile, ballPoint, lineWidth);
    let adjusted = false;
    backs.forEach((player, index) => {
      const current = plannedPositions.get(player.id);
      const isPresser = presserId && player.id === presserId;
      const slot = {
        x: lineX,
        y: clamp(centerY - lineWidth / 2 + desiredGap * index, 3.1, pitch.width - 3.1),
      };
      const relationshipWeight =
      profile.phaseKey === "boxDefending"
        ? 0.82
        : profile.phaseKey === "lowBlock"
          ? 0.74
          : profile.phaseKey === "highPress"
            ? 0.46
            : 0.62;
      const weight = isPresser ? relationshipWeight * 0.36 : relationshipWeight;
      adjusted = setReachableDefensiveAutoV2Target(plannedPositions, player, {
        x: lerp(current.x, slot.x, weight),
        y: lerp(current.y, slot.y, weight),
      }) || adjusted;
    });
    return adjusted ? ["Auto v2: back line stays connected"] : [];
  }
  function applyDefensiveAutoV2MidfieldPressCover(
    teamId,
    plannedPositions,
    groups,
    profile,
    ballPoint,
    presser = null
  ) {
    if (!presser || !plannedPositions.has(presser.id)) {
      return [];
    }
    const midfielders = (groups.midfield ?? [])
      .filter((player) => !isGoalkeeper(player) && player.id !== presser.id && plannedPositions.has(player.id))
      .sort((a, b) => {
        const aTarget = plannedPositions.get(a.id);
        const bTarget = plannedPositions.get(b.id);
        return Math.abs(aTarget.y - ballPoint.y) - Math.abs(bTarget.y - ballPoint.y);
      });
    if (!midfielders.length) {
      return [];
    }
    const sign = getDefendingDirectionSign(teamId);
    const ownGoalX = teamId === "home" ? 0 : pitch.length;
    const pressTarget = plannedPositions.get(presser.id);
    const pressDepth = getDistanceFromOwnGoal(teamId, pressTarget);
    const screenDepth = clamp(
      pressDepth - (profile.phaseKey === "highPress" ? 6.2 : profile.phaseKey === "midBlock" ? 5.2 : 4.2),
      profile.minBackLineFromOwnGoal + 5.8,
      Math.max(profile.minBackLineFromOwnGoal + 6.2, getDefensiveLineDistanceFromOwnGoal(teamId, "midfield", ballPoint, profile))
    );
    const screenX = ownGoalX + sign * screenDepth;
    const screenPlayers = midfielders.slice(0, Math.min(2, midfielders.length));
    let adjusted = false;
    screenPlayers.forEach((player, index) => {
      const current = plannedPositions.get(player.id);
      const side = index === 0 ? 0 : Math.sign(current.y - ballPoint.y) || getWideSideSign(ballPoint) || 1;
      const screenY = clamp(
        lerp(current.y, ballPoint.y + side * (index === 0 ? 0 : 7.2), 0.62),
        5.2,
        pitch.width - 5.2
      );
      const weight =
      profile.phaseKey === "boxDefending"
        ? 0.78
        : profile.phaseKey === "lowBlock"
          ? 0.7
          : profile.phaseKey === "highPress"
            ? 0.42
            : 0.58;
      adjusted = setReachableDefensiveAutoV2Target(plannedPositions, player, {
        x: lerp(current.x, screenX, weight),
        y: screenY,
      }) || adjusted;
    });
    return adjusted ? ["Auto v2: midfield covers behind press"] : [];
  }
  function applyDefensiveAutoV2PressTether(
    teamId,
    plannedPositions,
    groups,
    profile,
    ballPoint,
    presser = null
  ) {
    if (!presser || !plannedPositions.has(presser.id)) {
      return [];
    }
    const supportPool = [...(groups.midfield ?? []), ...(groups.back ?? [])]
      .filter((player) => !isGoalkeeper(player) && player.id !== presser.id && plannedPositions.has(player.id));
    if (!supportPool.length) {
      return [];
    }
    const pressTarget = plannedPositions.get(presser.id);
    const nearestSupport = supportPool
      .map((player) => ({
        player,
        target: plannedPositions.get(player.id),
        gap: distance(pressTarget, plannedPositions.get(player.id)),
      }))
      .sort((a, b) => a.gap - b.gap)[0];
    const maxSupportGap =
    profile.phaseKey === "highPress"
      ? 13.8
      : profile.phaseKey === "midBlock"
        ? 11.8
        : 9.8;
    if (!nearestSupport || nearestSupport.gap <= maxSupportGap) {
      return [];
    }
    const sign = getDefendingDirectionSign(teamId);
    const ownGoalX = teamId === "home" ? 0 : pitch.length;
    const pressDepth = getDistanceFromOwnGoal(teamId, pressTarget);
    const supportDepth = clamp(
      pressDepth - (profile.phaseKey === "highPress" ? 5.4 : 4.2),
      profile.minBackLineFromOwnGoal + 4,
      profile.maxBackLineFromOwnGoal + 12
    );
    const tetherTarget = {
      x: ownGoalX + sign * supportDepth,
      y: lerp(nearestSupport.target.y, pressTarget.y, 0.48),
    };
    const adjusted = setReachableDefensiveAutoV2Target(
      plannedPositions,
      nearestSupport.player,
      tetherTarget
    );
    return adjusted ? ["Auto v2: press has close cover"] : [];
  }
  function applyDefensiveAutoV2AntiMagnetRelationships(
    teamId,
    plannedPositions,
    groups,
    profile,
    ballPoint,
    presser = null
  ) {
    const labels = [];
    ["back", "midfield", "forward"].forEach((lineKey) => {
      const players = (groups[lineKey] ?? [])
        .filter((player) => !isGoalkeeper(player) && player.id !== presser?.id && plannedPositions.has(player.id));
      if (!players.length) {
        return;
      }
      const lineWidth = getDefensiveUnitGap(profile, lineKey) * Math.max(0, players.length - 1);
      const lineX = getDefensiveLineX(teamId, lineKey, ballPoint, profile);
      const centerY = getDefensiveLineCenterY(lineKey, profile, ballPoint, lineWidth);
      const ballPullLimit =
      lineKey === "forward"
        ? 13.5
        : lineKey === "midfield"
          ? 10.8
          : 8.2;
      players.forEach((player, index) => {
        const current = plannedPositions.get(player.id);
        const overPulledToBall = distance(current, ballPoint) < ballPullLimit;
        if (!overPulledToBall) {
          return;
        }
        const spreadRatio = players.length === 1 ? 0.5 : index / (players.length - 1);
        const relationshipSlot = {
          x: lineX,
          y: clamp(centerY - lineWidth / 2 + lineWidth * spreadRatio, 3.2, pitch.width - 3.2),
        };
        const weight = lineKey === "back" ? 0.64 : lineKey === "midfield" ? 0.5 : 0.34;
        if (setReachableDefensiveAutoV2Target(plannedPositions, player, {
          x: lerp(current.x, relationshipSlot.x, weight),
          y: lerp(current.y, relationshipSlot.y, weight),
        })) {
          labels.push("Auto v2: non-pressers hold team shape");
        }
      });
    });
    return uniquePrincipleLabels(labels);
  }
  function applyDefensiveAutoV2RelationshipLayer(
    teamId,
    plannedPositions,
    profile,
    ballPoint,
    presser = null
  ) {
    if (!teamId || !plannedPositions?.size || !profile || !ballPoint) {
      return [];
    }
    const groups = getDefensiveAutopilotGroupsForTeam(teamId, profile.phaseKey);
    return uniquePrincipleLabels([
      ...applyDefensiveAutoV2MidfieldPressCover(teamId, plannedPositions, groups, profile, ballPoint, presser),
      ...applyDefensiveAutoV2PressTether(teamId, plannedPositions, groups, profile, ballPoint, presser),
      ...applyDefensiveAutoV2BackLineRelationship(teamId, plannedPositions, groups, profile, ballPoint, presser?.id ?? null),
      ...applyDefensiveAutoV2AntiMagnetRelationships(teamId, plannedPositions, groups, profile, ballPoint, presser),
    ]);
  }

  return {
    applyDefensiveAutoV2BackLineRelationship, applyDefensiveAutoV2MidfieldPressCover,
    applyDefensiveAutoV2PressTether, applyDefensiveAutoV2AntiMagnetRelationships,
    applyDefensiveAutoV2RelationshipLayer,
  };
}
