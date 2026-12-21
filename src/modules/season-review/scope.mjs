export function inReviewScope(model, row) {
  return row && ["actorId", "clubId", "teamId"].every(key =>
    model[key] && (row[key] === undefined || row[key] === model[key]));
}

export function wasInSeason(item, id) {
  return item.seasonId === id || item.history.some(record => record.seasonId === id) ||
    (item.reschedules || []).some(move => move.seasonId === id);
}

export function originalsOf(model) {
  if (Array.isArray(model.documents)) return model.documents;
  return [model.document, ...(model.additionalOriginals || [])].filter(Boolean);
}
