import { createLiveDefensiveRelationships } from "./live-defensive-relationships.mjs";
import { createGameSimulatorEngineStateProxy } from "./engine-state-proxy.mjs";

export function createGameSimulatorAutopilotLiveDefensiveAutoV2(deps = {}) {
  const {
    angleBetween,
    clamp,
    clampToPitch,
    clampToCircle,
    cloneVector,
    distance,
    getActionOrigin,
    getDefendingDirectionSign,
    getDefensiveAutopilotGroupsForTeam,
    getDefensiveAutopilotLineKey,
    getDefensiveAutopilotProfile,
    getDefensiveDribblePressTarget,
    getDefensiveLineCenterY,
    getDefensiveLineDistanceFromOwnGoal,
    getDefensiveLineX,
    getDefensivePhaseKey,
    getDefensiveUnitGap,
    getDistanceFromOwnGoal,
    getDribblePressureReference,
    getEditableRadius,
    getPlayerDecisionContext,
    getPlayerFacingAngle,
    getWideSideSign,
    isGoalkeeper,
    lerp,
    normalizeAngle,
    pitch,
    rotatePlayerBodyAlongMovement,
    rotatePlayerBodyToward,
    teams,
    uniquePrincipleLabels,
    getState,
  } = deps;
  const state = createGameSimulatorEngineStateProxy(getState);

  function getDefensiveAutopilotFocusPoint(actionMeta, fallbackPoint = state.ball.target) {
    if (!actionMeta?.defensiveAutopilot?.teamId) {
      return null;
    }
    return actionMeta.defensiveAutopilot.ballFocusPoint
      ? cloneVector(actionMeta.defensiveAutopilot.ballFocusPoint)
      : cloneVector(fallbackPoint ?? actionMeta.target ?? state.ball.target);
  }
  function isDefensiveAutopilotPlayer(player, actionMeta) {
    return (
      !!player &&
    !!actionMeta?.defensiveAutopilot?.teamId &&
    player.team === actionMeta.defensiveAutopilot.teamId
    );
  }
  function isDefensiveDribblePresser(player, actionMeta) {
    return (
      !!player &&
    actionMeta?.actionType === "dribble" &&
    isDefensiveAutopilotPlayer(player, actionMeta) &&
    player.id === actionMeta.defensiveAutopilot?.presserPlayerId
    );
  }
  function getLiveDefensiveDribblePressTarget(player, actionMeta, fallbackTarget) {
    if (!isDefensiveDribblePresser(player, actionMeta)) {
      return fallbackTarget;
    }
    const reference = getDribblePressureReference(actionMeta);
    if (!reference) {
      return fallbackTarget;
    }
    const profile = getDefensiveAutopilotProfile(
      player.team,
      actionMeta.target ?? reference.targetPoint,
      actionMeta.defensiveAutopilot?.phaseKey ?? null
    );
    return getDefensiveDribblePressTarget(player, reference, profile, state.ball.position);
  }
  function cloneDefensiveAutopilotIntents(intents = null) {
    if (!intents || typeof intents !== "object") {
      return null;
    }
    return Object.fromEntries(
      Object.entries(intents).map(([playerId, intent]) => [
        playerId,
        {
          type: intent?.type ?? "protect-space",
          label: intent?.label ?? "Protect space",
          urgency: Number.isFinite(intent?.urgency) ? intent.urgency : 0.5,
          lineKey: intent?.lineKey ?? null,
          relationship: intent?.relationship ?? null,
        },
      ])
    );
  }
  function getDefensiveAutoV2Intent(player, actionMeta, targetPosition = null) {
    const storedIntent = actionMeta?.defensiveAutopilot?.intents?.[player.id];
    if (storedIntent) {
      return {
        type: storedIntent.type ?? "protect-space",
        label: storedIntent.label ?? "Protect space",
        urgency: Number.isFinite(storedIntent.urgency) ? storedIntent.urgency : 0.5,
        lineKey: storedIntent.lineKey ?? getDefensiveAutopilotLineKey(
          player,
          teams[player.team]?.formation,
          actionMeta?.defensiveAutopilot?.phaseKey ?? "midBlock"
        ),
        relationship: storedIntent.relationship ?? null,
      };
    }
    const phaseKey = actionMeta?.defensiveAutopilot?.phaseKey ?? getDefensivePhaseKey(player.team, targetPosition ?? state.ball.position);
    const lineKey = getDefensiveAutopilotLineKey(player, teams[player.team]?.formation, phaseKey);
    const presserId = actionMeta?.defensiveAutopilot?.presserPlayerId ?? null;
    if (presserId && player.id === presserId) {
      return {
        type: "press-ball",
        label: "Press ball",
        urgency: phaseKey === "highPress" ? 1 : 0.88,
        lineKey,
        relationship: "nearest pressure",
      };
    }
    if (lineKey === "back") {
      return {
        type: phaseKey === "highPress" ? "recover-goal-side" : "protect-space",
        label: phaseKey === "highPress" ? "Recover goal-side" : "Protect space",
        urgency: phaseKey === "boxDefending" ? 0.66 : 0.58,
        lineKey,
        relationship: "hold back-line relation",
      };
    }
    if (lineKey === "midfield") {
      const centralDistance = Math.abs((targetPosition?.y ?? player.position.y) - pitch.width / 2);
      return {
        type: centralDistance < pitch.width * 0.18 ? "screen-central-lane" : "cover-lane",
        label: centralDistance < pitch.width * 0.18 ? "Screen central lane" : "Cover lane",
        urgency: phaseKey === "lowBlock" || phaseKey === "boxDefending" ? 0.7 : 0.76,
        lineKey,
        relationship: "protect pass lane",
      };
    }
    return {
      type: phaseKey === "highPress" ? "cover-lane" : "support-behind",
      label: phaseKey === "highPress" ? "Cover lane" : "Support behind",
      urgency: phaseKey === "highPress" ? 0.82 : 0.62,
      lineKey,
      relationship: "cover behind pressure",
    };
  }
  function buildDefensiveAutoV2Intents(teamId, defensivePlayers, plannedPositions, profile, presserId = null) {
    const phaseKey = profile?.phaseKey ?? "midBlock";
    const intents = {};
    defensivePlayers.forEach((player) => {
      const lineKey = getDefensiveAutopilotLineKey(player, teams[teamId]?.formation, phaseKey);
      let intent;
      if (presserId && player.id === presserId) {
        intent = {
          type: "press-ball",
          label: "Press ball",
          urgency: phaseKey === "highPress" ? 1 : 0.9,
          lineKey,
          relationship: "nearest pressure",
        };
      } else if (lineKey === "back") {
        intent = {
          type: profile?.lineActionAdjustment?.mode === "drop" ? "recover-goal-side" : "protect-space",
          label: profile?.lineActionAdjustment?.mode === "drop" ? "Recover goal-side" : "Protect space",
          urgency: phaseKey === "boxDefending" ? 0.66 : 0.58,
          lineKey,
          relationship: "hold back-line relation",
        };
      } else if (lineKey === "midfield") {
        const target = plannedPositions.get(player.id) ?? player.position;
        const centralDistance = Math.abs(target.y - pitch.width / 2);
        intent = {
          type: centralDistance < pitch.width * 0.18 ? "screen-central-lane" : "cover-lane",
          label: centralDistance < pitch.width * 0.18 ? "Screen central lane" : "Cover lane",
          urgency: phaseKey === "lowBlock" || phaseKey === "boxDefending" ? 0.7 : 0.76,
          lineKey,
          relationship: "protect pass lane",
        };
      } else {
        intent = {
          type: phaseKey === "highPress" ? "cover-lane" : "support-behind",
          label: phaseKey === "highPress" ? "Cover lane" : "Support behind",
          urgency: phaseKey === "highPress" ? 0.82 : 0.62,
          lineKey,
          relationship: "cover behind pressure",
        };
      }
      intents[player.id] = intent;
    });
    return intents;
  }
  function setReachableDefensiveAutoV2Target(plannedPositions, player, target) {
    if (!player || !target || !plannedPositions.has(player.id)) {
      return false;
    }
    const origin = getActionOrigin(player);
    const nextTarget = clampToPitch(
      clampToCircle(target, origin, getEditableRadius(player)),
      2
    );
    if (distance(plannedPositions.get(player.id), nextTarget) <= 0.04) {
      return false;
    }
    plannedPositions.set(player.id, nextTarget);
    return true;
  }
  const {
    applyDefensiveAutoV2BackLineRelationship, applyDefensiveAutoV2MidfieldPressCover,
    applyDefensiveAutoV2PressTether, applyDefensiveAutoV2AntiMagnetRelationships,
    applyDefensiveAutoV2RelationshipLayer,
  } = createLiveDefensiveRelationships({
    clamp, distance, getDefendingDirectionSign, getDefensiveAutopilotGroupsForTeam,
    getDefensiveLineCenterY, getDefensiveLineDistanceFromOwnGoal, getDefensiveLineX,
    getDefensiveUnitGap, getDistanceFromOwnGoal, getWideSideSign, isGoalkeeper, lerp, pitch,
    uniquePrincipleLabels, setReachableDefensiveAutoV2Target,
  });

  function getDefensiveAutoV2FrameDt(player, elapsed) {
    const previousElapsed = Number.isFinite(player.autoV2LastElapsed) ? player.autoV2LastElapsed : 0;
    let frameDt = elapsed - previousElapsed;
    if (!Number.isFinite(frameDt) || frameDt <= 0 || frameDt > 0.12) {
      frameDt = 0.05;
    }
    player.autoV2LastElapsed = elapsed;
    return frameDt;
  }
  function moveDefensiveAutoV2Player(player, targetPosition, actionMeta, intent, elapsed, focusPoint = null) {
    if (!targetPosition) {
      return;
    }
    const context = getPlayerDecisionContext(player);
    const frameDt = getDefensiveAutoV2FrameDt(player, elapsed);
    const runTime = Math.max(0, elapsed - context.reactionTime * (intent.type === "press-ball" ? 0.42 : 0.78));
    if (runTime <= 0) {
      if (focusPoint) {
        rotatePlayerBodyToward(player, focusPoint, 0.08);
      }
      return;
    }
    const previousPosition = cloneVector(player.position);
    const remaining = distance(previousPosition, targetPosition);
    if (remaining <= 0.025) {
      player.position = cloneVector(targetPosition);
      player.autoV2Velocity = { x: 0, y: 0 };
      if (focusPoint) {
        rotatePlayerBodyToward(player, focusPoint, intent.type === "press-ball" ? 0.42 : 0.3);
      }
      return;
    }
    const currentVelocity = player.autoV2Velocity ?? { x: 0, y: 0 };
    const currentSpeed = Math.hypot(currentVelocity.x, currentVelocity.y);
    const currentAngle =
    currentSpeed > 0.05
      ? Math.atan2(currentVelocity.y, currentVelocity.x)
      : getPlayerFacingAngle(player);
    const desiredAngle = angleBetween(previousPosition, targetPosition);
    const intentUrgency = clamp(intent.urgency ?? 0.65, 0.35, 1.08);
    const turnRate =
    (intent.type === "press-ball" ? 3.9 : intent.lineKey === "back" ? 2.35 : 2.9) *
    (0.74 + context.profile.tacticalDiscipline * 0.24 + context.profile.perception * 0.18);
    const angleDelta = normalizeAngle(desiredAngle - currentAngle);
    const limitedAngle = currentAngle + clamp(angleDelta, -turnRate * frameDt, turnRate * frameDt);
    const brakeDistance = intent.type === "press-ball" ? 1.35 : intent.lineKey === "back" ? 2.35 : 1.85;
    const maxSpeed =
    context.maxSpeed *
    (intent.type === "press-ball" ? 0.94 : intent.lineKey === "back" ? 0.62 : 0.72) *
    intentUrgency;
    const acceleration =
    context.acceleration *
    (intent.type === "press-ball" ? 1.04 : intent.lineKey === "back" ? 0.72 : 0.84);
    const brakingSpeed = Math.sqrt(Math.max(0, 2 * acceleration * Math.max(0, remaining - brakeDistance * 0.32)));
    const desiredSpeed = clamp(Math.min(maxSpeed, brakingSpeed), 0, maxSpeed);
    const nextSpeed = currentSpeed + clamp(desiredSpeed - currentSpeed, -acceleration * 1.34 * frameDt, acceleration * frameDt);
    const nextVelocity = {
      x: Math.cos(limitedAngle) * nextSpeed,
      y: Math.sin(limitedAngle) * nextSpeed,
    };
    const rawNext = {
      x: previousPosition.x + nextVelocity.x * frameDt,
      y: previousPosition.y + nextVelocity.y * frameDt,
    };
    const nextPosition = clampToPitch(
      distance(rawNext, targetPosition) < Math.max(0.05, nextSpeed * frameDt * 0.7)
        ? targetPosition
        : rawNext,
      2
    );
    player.position = nextPosition;
    player.autoV2Velocity = nextVelocity;
    player.movementProgress = distance(getActionOrigin(player), nextPosition);
    if (distance(previousPosition, nextPosition) > 0.004) {
      rotatePlayerBodyAlongMovement(player, previousPosition, nextPosition, intent.type === "press-ball" ? 0.36 : 0.28);
    } else if (focusPoint) {
      rotatePlayerBodyToward(player, focusPoint, 0.16);
    }
  }
  function alignArrivedDefensiveAutopilotPlayers(actionMeta, targetMap, focusPoint = null) {
    const defensiveFocusPoint = focusPoint ?? getDefensiveAutopilotFocusPoint(actionMeta);
    if (!targetMap || !defensiveFocusPoint) {
      return;
    }
    state.players.forEach((player) => {
      if (!isDefensiveAutopilotPlayer(player, actionMeta)) {
        return;
      }
      const targetPosition = targetMap.get(player.id);
      if (!targetPosition || distance(player.position, targetPosition) > 0.12) {
        return;
      }
      rotatePlayerBodyToward(player, defensiveFocusPoint, 0.92);
    });
  }

  return {
    getDefensiveAutopilotFocusPoint,
    isDefensiveAutopilotPlayer,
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
  };
}
