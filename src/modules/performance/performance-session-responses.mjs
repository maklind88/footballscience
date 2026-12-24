function sessionRpe(view, activityId, players, automatic) {
  if (!view || view.phase !== "ready") return null;
  const playerIds = new Set(players.map(({ id }) => id));
  const ratings = new Map(
    view.rpe
      .filter((row) => row.activityId === activityId && playerIds.has(row.playerId))
      .map(({ playerId, rating }) => [playerId, rating]),
  );
  if (automatic) {
    for (const id of view.linkedPlayerIds) {
      if (playerIds.has(id) && !ratings.has(id)) ratings.set(id, null);
    }
  }
  return ratings;
}

export function sessionResponses(view, activityId, players, activity) {
  const ratings = sessionRpe(view, activityId, players, activity?.autoRpe);
  const answered = ratings ? [...ratings.values()].filter(Number.isInteger) : [];
  const average = answered.length ? answered.reduce((sum, rating) => sum + rating, 0) / answered.length : null;
  const status =
    view?.phase === "loading"
      ? "Loading responses…"
      : view?.phase === "error"
        ? "Responses are temporarily unavailable."
        : !ratings
          ? ""
          : activity?.autoRpe
            ? `Available in the player app · ${answered.length} of ${ratings.size} eligible players responded`
            : ratings.size
              ? `${answered.length} of ${ratings.size} assigned players responded`
              : !activity
                ? "No RPE requests"
                : activity.canOpen === false
                  ? "RPE opens after the activity."
                  : "RPE has not been opened for this activity.";
  return { ratings, status, average };
}
