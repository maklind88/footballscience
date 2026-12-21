export function goalSideOf(sign, point, meters) {
  return { x: point.x - sign * meters, y: point.y };
}

export function createReachableTargetSetter({
  clampToCircle, clampToPitch, distance, getActionOrigin, getEditableRadius,
}) {
  return function setReachableTarget(plannedPositions, player, target) {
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
  };
}
