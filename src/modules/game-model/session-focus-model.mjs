import { gameModelPositions, gameModelSubPhases } from "./catalog.mjs";

const names = ["Left back", "Centre back", "Right back", "Holding midfielder", "Central midfielder",
  "Attacking midfielder", "Left wing", "Right wing", "Striker"];
const positions = gameModelPositions.map(({ id, label }, index) => ({
  key: "position:" + id, positionId: id, name: names[index], role: label,
}));
const roles = new Map(positions.map(position => [position.positionId, position]));
const phases = new Map(gameModelSubPhases.map(phase => [phase.id, phase.label]));

export function createFocusState() {
  return {
    activityId: "", mode: "", target: "", query: "", search: "", phase: "", drafts: new Map(),
    detail: false, status: "", error: "", conflict: false,
  };
}

function matchPublication(target, saved, byId) {
  const live = (saved?.items ?? []).filter(({ id, revision }) => {
    const item = byId.get(id);
    return item?.revision === revision && item.positionIds.includes(target.positionId);
  });
  return { ...target, live, revision: saved?.revision ?? 0, outdated: (saved?.items?.length ?? 0) > live.length };
}

// Squad determines who belongs to a position. A personal publication replaces
// the position default only for that recipient in this training.
export function focusOverview(catalog) {
  const actions = (catalog?.items ?? []).filter(item => item.kind === "individual-action" && !item.archived
    && Array.isArray(item.positionIds) && phases.has(item.subPhaseId));
  const byId = new Map(actions.map(item => [item.id, item]));
  const defaults = positions.map(position => matchPublication(position,
    catalog?.positionFocuses?.find(item => item.positionId === position.positionId), byId));
  const players = (catalog?.focusPlayers ?? []).filter(row => roles.has(row.positionId)).map(row => {
    const { id, positionId, name, linked } = row;
    const target = { key: "player:" + id, playerId: id, positionId, role: roles.get(positionId).role, name, linked };
    const saved = catalog.playerFocuses?.find(item => item.playerId === id && item.positionId === positionId);
    const player = matchPublication(target, saved, byId);
    const inherited = defaults.find(item => item.positionId === positionId).live;
    return { ...player, inherited, effective: linked ? (player.live.length ? player.live : inherited) : [] };
  }).sort((a, b) => Number(b.linked) - Number(a.linked) || a.name.localeCompare(b.name, "en"));
  for (const position of defaults) {
    const members = players.filter(player => player.positionId === position.positionId && player.linked);
    position.personal = members.filter(player => player.live.length);
    position.recipients = members.filter(player => !player.live.length);
  }
  const linked = players.filter(player => player.linked);
  return {
    actions, players, positions: defaults, rosterKnown: Array.isArray(catalog?.focusPlayers),
    covered: linked.filter(player => player.effective.length).length, linked: linked.length,
    published: defaults.filter(position => position.live.length).length,
  };
}

export function focusSelection(overview, state) {
  const rows = overview[state.mode] ?? [];
  const target = rows.find(item => item.key === state.target);
  if (!target) return null;
  const candidates = overview.actions.filter(item => item.positionIds.includes(target.positionId))
    .map(item => ({ ...item, phaseLabel: phases.get(item.subPhaseId) }));
  const draft = state.drafts.get(target.key);
  const selected = (draft ?? target.live).flatMap(({ id, revision }) => {
    const action = candidates.find(item => item.id === id && item.revision === revision);
    return action ? [action] : [];
  });
  const changed = Boolean(draft && (target.outdated || selected.length !== target.live.length ||
    selected.some((item, index) => item.id !== target.live[index]?.id)));
  const removing = changed && !selected.length;
  const inherited = Boolean(target.linked && !selected.length && target.inherited?.length);
  const preview = inherited ? target.inherited : selected;
  return { target, candidates, selected, preview, changed, inherited, removing };
}

export function publicationPayload({ target, selected }) {
  return {
    positionId: target.positionId, revision: target.revision,
    ...(target.playerId ? { playerId: target.playerId } : {}),
    items: selected.map(({ id, revision }) => ({ id, revision })),
  };
}
