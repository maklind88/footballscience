const { createHash } = require("node:crypto");
const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { isAppStateDatabaseEnabled, readAppStateRecord, writeAppStateRecord } = require("./app-state-records-database.js");
const { isUuid } = require("./leaderboard-contract.js");
const { fetchRows } = require("./leaderboard-database.js");
const { readPerformanceRoster } = require("./performance-load-sources.js");
const { validActivityId } = require("./player-home-schedule.js");

const moduleId = "game-model";
const unavailable = "Player focus is temporarily unavailable.";
const conflict = () => ({ ok: false, status: 409, reason: "Player focus or squad access changed. Reload before publishing." });
const squad = () => readPerformanceRoster(undefined, { squadOnly: true });
const validPlayerId = id => typeof id === "string" && id.length > 0 && id.length <= 193 &&
  id === id.trim() && !/[\x00-\x1f\x7f]/.test(id);

function positionForSquadPlayer(player = {}) {
  const value = player.primaryRole ?? player.primary_role;
  const role = typeof value === "string" ? value.trim().toUpperCase() : "";
  if (["6", "8", "10"].includes(role)) return `CMF-${role}`;
  return role === "ST" ? "9" : role;
}

function check(condition) {
  if (!condition) throw new Error(unavailable);
}

function checkRows(result) {
  // fetchRows normalizes malformed payloads to an empty array. Never mistake
  // that for an empty recipient list or an untouched default action.
  check(result.ok && Array.isArray(result.rows) && (!Object.hasOwn(result, "data") || Array.isArray(result.data)));
}

function staffAccess(scope, action) {
  return scope?.ok && isUuid(scope.organizationId) && isUuid(scope.teamId) && isUuid(scope.actor?.id)
    && hasModulePermission(scope.actor, moduleId, action) && hasModulePermission(scope.actor, "player-profiles", "read");
}

async function accountLinks(params, readRows) {
  const result = await readRows("performance_player_accounts", {
    ...params, select: "organization_id,team_id,player_id,user_id,linked_at,revoked_at,demo_until",
    revoked_at: "is.null", demo_until: "is.null", limit: "501",
  });
  checkRows(result);
  check(result.rows.length < 501);
  const links = new Map();
  for (const row of result.rows) {
    check(row && isUuid(row.organization_id) && isUuid(row.team_id) && isUuid(row.user_id)
      && validPlayerId(row.player_id) && !links.has(row.player_id) && row.revoked_at === null && row.demo_until === null
      && typeof row.linked_at === "string" && Number.isFinite(Date.parse(row.linked_at)));
    links.set(row.player_id, row);
  }
  return links;
}

// All personal choices for one training share a CAS record. Its key is never a
// client app-state key. Each entry also has a per-player revision, even on clear.
async function readTraining({ organizationId, teamId }, { date, activityId }, readRecord) {
  check(isUuid(organizationId) && isUuid(teamId) && /^\d{4}-\d{2}-\d{2}$/.test(date) && validActivityId(activityId));
  const key = "fs-player-focus-v1:" + teamId + ":" + date + ":" + createHash("sha256").update(activityId).digest("hex");
  const { ok, entry } = await readRecord(key, organizationId);
  check(ok && (!entry || (entry.key === key && entry.organizationId === organizationId && entry.moduleId === moduleId
    && Number.isSafeInteger(entry.revision) && entry.revision > 0 && !entry.removed)));
  const saved = entry ? JSON.parse(entry.value) : { teamId, date, activityId, players: [] };
  check(saved.teamId === teamId && saved.date === date && saved.activityId === activityId && Array.isArray(saved.players));
  const players = new Map();
  for (const row of saved.players) {
    check(validPlayerId(row.playerId) && !players.has(row.playerId) && isUuid(row.userId)
      && Number.isSafeInteger(row.revision) && row.revision > 0 && Array.isArray(row.items) && row.items.length <= 2
      && row.items.every(item => typeof item.id === "string" && item.id.length <= 180 && /^[a-z0-9-]+$/.test(item.id)
        && Number.isSafeInteger(item.revision) && item.revision >= 0));
    players.set(row.playerId, row);
  }
  return { key, revision: entry?.revision ?? 0, players };
}

function matchesRecipient(row, account, positionId) {
  return !!account && row?.playerId === account.player_id && row.userId === account.user_id
    && row.linkedAt === account.linked_at && row.positionId === positionId;
}

// Never republish a changed seed, a newer custom revision, or an archived item.
function currentItems(row, items, gameModelActionForFocus) {
  return row.items.flatMap(({ id, revision, title, when }) => {
    const source = items.find(item => item.id === id);
    if (source?.revision !== revision) return [];
    const action = gameModelActionForFocus(items, id, row.positionId);
    return action && action.title === title && action.when === when ? [{ id, revision, title, when }] : [];
  });
}

async function staffTraining(scope, schedule, { readRoster = squad, readRows = fetchRows, readRecord = readAppStateRecord }) {
  const [roster, links, training, catalog] = await Promise.all([
    readRoster(),
    accountLinks({ organization_id: "eq." + scope.organizationId, team_id: "eq." + scope.teamId }, readRows),
    readTraining(scope, schedule, readRecord),
    import("../../src/modules/game-model/catalog.mjs"),
  ]);
  for (const link of links.values()) check(link.team_id === scope.teamId && link.organization_id === scope.organizationId);
  const positions = new Set(catalog.gameModelPositions.map(item => item.id));
  const focusPlayers = roster.flatMap(player => {
    const positionId = positionForSquadPlayer(player);
    if (!validPlayerId(player.id) || !positions.has(positionId) || typeof player.name !== "string" || !player.name.trim()) return [];
    return [{ id: player.id, name: player.name.trim(), positionId, linked: links.has(player.id) }];
  });
  return { focusPlayers, links, training, gameModelActionForFocus: catalog.gameModelActionForFocus };
}

// Called only after the Session Schedule lookup verified the legacy squad tenant.
async function readFocusPlayers(scope, schedule, items, store = {}) {
  if (!staffAccess(scope, "read")) return { playersUnavailable: true };
  const { focusPlayers, links, training, gameModelActionForFocus } = await staffTraining(scope, schedule, store);
  const playerFocuses = focusPlayers.flatMap(({ id: playerId, positionId }) => {
    const row = training.players.get(playerId);
    if (!row) return [];
    const active = matchesRecipient(row, links.get(playerId), positionId);
    return [{ playerId, positionId, revision: row.revision, items: active ? currentItems(row, items, gameModelActionForFocus) : [] }];
  });
  return { focusPlayers, playerFocuses };
}

async function savePersonalFocus(scope, schedule, selection, items, store) {
  if (!staffAccess(scope, "write") || !scope.canEdit) return { ok: false, status: 403, reason: "Staff access required." };
  const { playerId, positionId, revision } = selection;
  const { focusPlayers, links, training } = await staffTraining(scope, schedule, store);
  const target = focusPlayers.find(p => p.id === playerId);
  const previous = training.players.get(playerId);
  if (!target?.linked || target.positionId !== positionId || (previous?.revision ?? 0) !== revision) return conflict();
  const account = links.get(playerId);
  // The same player RPC authorizes active accounts in this tenant. An empty
  // activity list checks eligibility without reading any player content.
  const verified = await store.rpc("read_player_game_model_session_focuses", {
    p_user_id: account.user_id, p_player_id: playerId, p_position_id: positionId, p_activity_ids: [],
  });
  if (!Array.isArray(verified) || verified.length) return conflict();
  const positionFocus = { playerId, positionId, revision: revision + 1, items };
  training.players.set(playerId, { ...positionFocus, userId: account.user_id, linkedAt: account.linked_at });
  const { activityId, date } = schedule;
  const value = JSON.stringify({ teamId: scope.teamId, date, activityId, players: [...training.players.values()] });
  const write = store.writeRecord ?? writeAppStateRecord;
  const result = await write({
    organizationId: scope.organizationId, key: training.key, moduleId, mergePolicy: "replace",
    revision: training.revision + 1, removed: false, value, updatedBy: scope.actor.id,
  }, training.revision);
  if (result.conflict) return conflict();
  check(result.ok && result.entry?.revision === training.revision + 1 && result.entry.value === value && result.entry.moduleId === moduleId
    && result.entry.key === training.key && result.entry.organizationId === scope.organizationId && !result.entry.removed);
  return { ok: true, positionFocus };
}

// Called only after the player position RPC authorized the signed-in account.
// Only query source actions actually referenced by this player's own overrides.
async function readOwnFocuses({ actor, player, date, activities, positionId }, {
  readRows = fetchRows, readRecord = readAppStateRecord,
} = {}) {
  check(isUuid(actor.id) && positionId === positionForSquadPlayer(player) && positionId !== "GK");
  // Legacy storage-only environments have no personal publications.
  if (readRecord === readAppStateRecord && !isAppStateDatabaseEnabled()) return new Map();
  const links = await accountLinks({ user_id: "eq." + actor.id }, readRows);
  const link = links.get(player.id);
  check(links.size === 1 && link?.user_id === actor.id);
  const scope = { organizationId: link.organization_id, teamId: link.team_id };
  const rows = new Map();
  await Promise.all(activities.map(async ({ id: activityId }) => {
    const record = await readTraining(scope, { date, activityId }, readRecord);
    const row = record.players.get(player.id);
    if (matchesRecipient(row, link, positionId) && row.items.length) rows.set(activityId, row);
  }));
  if (!rows.size) return rows;
  const ids = [...new Set([...rows.values()].flatMap(row => row.items.map(item => item.id)))];
  const { defaultGameModelItems, gameModelActionForFocus } = await import("../../src/modules/game-model/catalog.mjs");
  const result = await readRows("game_model_items", {
    organization_id: "eq." + scope.organizationId, team_id: "eq." + scope.teamId, id: "in.(" + ids.join(",") + ")",
    select: "id,organization_id,team_id,revision,title,when_text,sub_phase_id,kind,position_ids,archived",
  });
  checkRows(result);
  const sources = new Map(defaultGameModelItems.map(item => [item.id, item]));
  for (const row of result.rows) {
    check(ids.includes(row.id) && row.team_id === scope.teamId && row.organization_id === scope.organizationId
      && Number.isSafeInteger(row.revision) && row.revision > 0 && typeof row.archived === "boolean" && Array.isArray(row.position_ids));
    sources.set(row.id, { ...row, when: row.when_text, subPhaseId: row.sub_phase_id, positionIds: row.position_ids });
  }
  const items = [...sources.values()];
  return new Map([...rows].map(([id, row]) => [id, currentItems(row, items, gameModelActionForFocus)]));
}

module.exports = { readFocusPlayers, savePersonalFocus, readOwnFocuses, positionForSquadPlayer, validPlayerId };
