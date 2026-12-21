import { inReviewScope, originalsOf, wasInSeason } from "./scope.mjs";

// Use the same source identity as activation. Original line numbers are local to one season.
function keysFor(item) {
  return item.reflectionId ? ["note/" + item.reflectionId]
    : item.blockIds.map(id => "original/" + item.sourceSeasonId + "/" + id);
}

export function nextSeason(seasons, season) {
  const later = seasons.filter(s => s.startsOn > season.endsOn && s.startsOn <= s.endsOn)
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  // With two equally near future seasons there is no unique destination.
  return later[0]?.startsOn === later[1]?.startsOn ? undefined : later[0];
}

// Rebuild this list from the owner's snapshot at submission. Titles, sources and links
// never come back from the client. One linked thread represents one decision.
export function carryPlan(model, seasonId) {
  const scoped = row => inReviewScope(model, row);
  const seasons = model.seasons.filter(scoped);
  const source = seasons.find(s => s.id === seasonId);
  const target = source && nextSeason(seasons, source);
  if (!target) return { candidates: [] };

  const notes = new Map(model.reflections.filter(n => scoped(n) && !n.archivedAt).map(n => [n.id, n]));
  const documents = new Set(originalsOf(model).filter(doc => scoped(doc) && !doc.archivedAt).map(doc => doc.seasonId));
  const occupied = new Set();
  const candidates = [];
  for (const item of model.followUps) {
    if (scoped(item) && wasInSeason(item, target.id)) for (const key of keysFor(item)) occupied.add(key);
  }
  for (const item of model.followUps) {
    if (item.seasonId !== source.id || !scoped(item) || item.archivedAt ||
        !["open", "closed"].includes(item.status) || !item.agreement?.trim() ||
        !seasons.some(s => s.id === item.sourceSeasonId)) continue;
    const note = notes.get(item.reflectionId);
    if (item.reflectionId ? note?.seasonId !== item.sourceSeasonId :
        !documents.has(item.sourceSeasonId) || !item.blockIds.length) continue;
    const keys = keysFor(item);
    if (keys.some(key => occupied.has(key))) continue;
    for (const key of keys) occupied.add(key);
    const last = item.history.findLast(entry => scoped(entry) && !entry.archivedAt &&
      (entry.seasonId || item.seasonId) === source.id && scoped(entry.summary) && entry.summary.topic === "Next season");
    const latest = item.history.findLast(entry => scoped(entry) && !entry.archivedAt);
    const detail = last?.summary.text || latest?.nextFocus || note?.lesson || item.focus;
    candidates.push({ key: "follow/" + item.id, title: item.agreement, item, note,
      detail: [item.status === "open" ? "Continue" : "Start again", detail].filter(Boolean).join(" · "),
      cadence: item.cadence || "", intervalDays: item.intervalDays, priority: !!last || note?.direction === "Next season" });
  }
  for (const note of notes.values()) {
    const key = "note/" + note.id;
    if (note.seasonId !== source.id || occupied.has(key)) continue;
    const title = note.decision || note.text;
    candidates.push({ key, note, title, detail: note.lesson || note.direction || "Reflection",
      cadence: "", priority: note.direction === "Next season" });
  }
  candidates.sort((a, b) => Number(b.priority) - Number(a.priority));
  return { target, candidates };
}
