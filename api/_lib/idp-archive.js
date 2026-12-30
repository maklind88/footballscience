const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { buildTeamParams, patchRows, selectRows } = require("./idp-database-core.js");
const { isUuid } = require("./leaderboard-contract.js");
const { membershipCoversTeam } = require("./leaderboard-scope.js");
const { resolvePlatformActorScope } = require("./platform-identity.js");
const { resolvePerformanceTeam, readPerformanceRoster } = require("./performance-load-sources.js");

// resolvePerformanceTeam verifies membership of the tenant that owns these legacy IDP keys.
const scope = { organizationId: "club-ncc", teamId: "team-ncc-first" };
const sources = {
  focus: { table: "idp_focuses", action: "focus", archived: "Archived", active: "Active",
    fields: "focus_level,description,category" },
  goal: { table: "idp_development_goals", action: "development_goal", archived: "archived", active: "active",
    fields: "focus_id,goal_role,description,category,metric_label,current_value,target_value,unit,cadence" },
  exercise: { table: "idp_development_interventions", action: "development_intervention", archived: "archived", active: "active",
    fields: "focus_id,objective,coaching_cue" },
};
const common = "id,organization_id,team_id,player_id,profile_id,title,status,row_version,created_at,updated_at,deleted_at,deleted_by,updated_by";
const failure = (status, reason) => ({ status, payload: { ok: false, reason } });
const denied = failure(403, "IDP access is required for this player and action.");
const unavailable = failure(503, "Could not load the archive. Refresh History before trying again.");
const changed = failure(409, "This item has changed. Refresh History and try again.");
const occupied = failure(409, "This focus slot is already in use. Move or archive the current focus first.");
const validDate = value => typeof value === "string" && Number.isFinite(Date.parse(value));

function parameters(playerId, fields) {
  const params = buildTeamParams(scope);
  params.set("player_id", "eq." + playerId);
  params.set("select", fields);
  return params;
}

function belongsToPlayer(row, playerId) {
  return row?.organization_id === scope.organizationId && row.team_id === scope.teamId && row.player_id === playerId;
}

async function allPages(readRows, table, params) {
  const rows = [];
  params.set("order", "id.asc");
  params.set("limit", "200");
  for (;;) {
    params.set("offset", String(rows.length));
    const result = await readRows(table, new URLSearchParams(params));
    if (!result.ok || !Array.isArray(result.payload)) throw new Error("Archive unavailable");
    rows.push(...result.payload);
    if (result.payload.length < 200) return rows;
  }
}

// Prior versions used identical columns for archived and deleted focuses. An
// ambiguous soft deletion must never be mistaken for an archive.
async function legacyArchiveIds(readRows, playerId, rows) {
  if (!rows.some(row => row.status === "Archived" && row.deleted_at && !lifecycle(row).length)) return new Set();
  const params = parameters(playerId, "organization_id,team_id,player_id,entity_id,action");
  params.set("entity_type", "eq.idp_focus");
  params.set("action", "in.(focus.archived,focus.deleted)");
  const events = await allPages(readRows, "idp_audit_events", params);
  const archived = new Set();
  const deleted = new Set();
  for (const entry of events) {
    if (!belongsToPlayer(entry, playerId)) continue;
    if (entry.action === "focus.archived") archived.add(entry.entity_id);
    if (entry.action === "focus.deleted") deleted.add(entry.entity_id);
  }
  for (const id of deleted) archived.delete(id);
  return archived;
}

function lifecycle(row) {
  const series = row.metadata?.idpLifecycleV1 ?? row.lifecycle ?? [];
  if (!Array.isArray(series) || series.some(e => !validDate(e?.at)
    || !["archived", "reactivated", "deleted"].includes(e.event))) throw new Error("Unknown history format");
  return series;
}

function historyFor(row, kind, proven) {
  const events = lifecycle(row);
  const last = events.at(-1);
  if (last?.event === "deleted") return null;
  if (row.status !== sources[kind].archived) return row.deleted_at ? null : events;
  if (last?.event === "archived") return events;
  if (kind === "focus" && row.deleted_at && !proven.has(row.id)) return null;
  // Status-only archives and rows created before the lifecycle marker.
  return [...events, { event: "archived", at: row.deleted_at || row.updated_at,
    by: row.deleted_by || row.updated_by, title: row.title }];
}

// Store the history on the original row in the same version-checked update as
// the state transition. A failed secondary audit write cannot lose a cycle.
function archiveFields(row, actorId, kind) {
  const at = new Date().toISOString();
  const event = { event: "archived", at, by: actorId, title: row.title };
  const prior = lifecycle(row);
  return {
    status: sources[kind].archived,
    deleted_at: at, deleted_by: actorId, updated_by: actorId,
    metadata: { ...row.metadata, idpLifecycleV1: prior.at(-1)?.event === "archived" ? prior : [...prior, event] },
  };
}

function projectItem(row, kind, entry) {
  const item = { kind, id: row.id, rowVersion: row.row_version, title: row.title, createdAt: row.created_at,
    archivedAt: entry.at, archivedBy: entry.by };
  for (const field of sources[kind].fields.split(",")) {
    item[field.replace(/_([a-z])/g, (_, c) => c.toUpperCase())] = row[field] ?? null;
  }
  return item;
}

async function readArchive(context) {
  const { readRows, playerId, profileId } = context;
  const items = [], events = [];
  const groups = await Promise.all(Object.entries(sources).map(async ([kind, source]) => {
    const params = parameters(playerId, [common, source.fields, "lifecycle:metadata->idpLifecycleV1"].join(","));
    params.set("profile_id", "eq." + profileId);
    const rows = await allPages(readRows, source.table, params);
    return { kind, source, rows };
  }));
  for (const { kind, source, rows } of groups) {
    const proven = kind === "focus" ? await legacyArchiveIds(readRows, playerId, rows) : null;
    for (const row of rows) {
      if (!belongsToPlayer(row, playerId) || row.profile_id !== profileId || !isUuid(row.id)) continue;
      const series = historyFor(row, kind, proven);
      if (!series?.length) continue;
      for (const entry of series) {
        events.push({ kind, id: row.id, event: entry.event, at: entry.at, by: entry.by, title: entry.title });
      }
      if (row.status === source.archived) items.push(projectItem(row, kind, series.at(-1)));
    }
  }
  items.sort((a, b) => Date.parse(b.archivedAt) - Date.parse(a.archivedAt));
  return { items, events };
}

async function focusSlotTaken({ playerId, profileId, readRows }, row) {
  const params = parameters(playerId, "id");
  params.set("profile_id", "eq." + profileId);
  params.set("focus_level", "eq." + row.focus_level);
  params.set("deleted_at", "is.null");
  params.set("status", "in.(Active,Needs Evidence,Ready For Review,Reviewed)");
  params.set("limit", "1");
  const active = await readRows(sources.focus.table, params);
  if (!active.ok || !Array.isArray(active.payload)) throw new Error("Could not check active focuses");
  return active.payload.length > 0;
}

async function changeArchive(context, body) {
  const { kind, operation, id, rowVersion } = body;
  const { playerId, profileId, actorId, readRows, patch, audit } = context;
  const source = sources[kind];
  const removing = operation === "delete";
  const params = parameters(playerId, common + ",metadata" + (kind === "focus" ? ",focus_level" : ""));
  params.set("id", "eq." + id);
  params.set("profile_id", "eq." + profileId);
  params.set("status", "eq." + source.archived);
  params.set("row_version", "eq." + rowVersion);
  const found = await readRows(source.table, new URLSearchParams(params));
  if (!found.ok) return unavailable;
  const row = found.payload[0];
  if (found.payload.length !== 1 || !belongsToPlayer(row, playerId) || row.id !== id || row.profile_id !== profileId
    || row.row_version !== rowVersion || row.status !== source.archived) return changed;
  const proven = kind === "focus" ? await legacyArchiveIds(readRows, playerId, [row]) : null;
  const previous = historyFor(row, kind, proven);
  if (!previous) return changed;
  if (kind === "focus" && !removing && await focusSlotTaken(context, row)) return occupied;

  const at = new Date().toISOString();
  const event = removing ? "deleted" : "reactivated";
  const entry = { event, at, by: actorId, title: row.title };
  const fields = {
    metadata: { ...row.metadata, idpLifecycleV1: [...previous, entry] },
    updated_by: actorId,
    ...(removing ? { deleted_at: at, deleted_by: actorId } : {
      status: source.active, deleted_at: null, deleted_by: null,
      ...(kind === "focus" ? { completed_at: null } : {}),
    }),
  };
  params.set("deleted_at", row.deleted_at ? "not.is.null" : "is.null");
  params.set("select", "id,row_version,status");
  const saved = await patch(source.table, params, fields);
  // The partial unique index also protects the slot if two coaches raced.
  if (!saved.ok && saved.status === 409) return kind === "focus" && !removing ? occupied : changed;
  if (!saved.ok) return unavailable;
  if (saved.payload?.length !== 1 || saved.payload[0]?.id !== id) return changed;
  let auditPending = false;
  try {
    const result = await audit({ ...scope, actorId }, {
      playerId, action: source.action + "." + event, entityType: "idp_" + source.action, entityId: id,
      changedFields: Object.keys(fields), beforeSummary: { title: row.title, status: row.status },
      afterSummary: { title: row.title, status: fields.status || row.status },
    });
    auditPending = !result?.ok;
  } catch { auditPending = true; }
  return { status: 200, payload: { ok: true, playerId, kind, id, operation, auditPending } };
}

// IDP's general delete permission also covers coaches. Removing an archive
// entry additionally requires a current admin assignment for this tenant.
function administersArchive(actor, platform, team) {
  const { bootstrapRole, profile } = platform.actor;
  if (!["admin", "club-admin"].includes(bootstrapRole) || actor.role !== bootstrapRole
    || (profile && profile.status !== "active")) return false;
  const owner = platform.scope.teams?.find(row => row.id === team.teamId
    && row.organizationId === team.organizationId && row.status === "active");
  if (!owner || (profile?.primaryClubId && profile.primaryClubId !== owner.clubId)) return false;
  if (bootstrapRole === "club-admin" && (!isUuid(owner.clubId)
    || !platform.scope.clubs?.some(club => club.id === owner.clubId
      && club.organizationId === owner.organizationId && club.status === "active"))) return false;
  return platform.scope.memberships?.some(member =>
    member.role === bootstrapRole && member.relationship === "staff" && !member.teamId
    && member.organizationId === owner.organizationId && membershipCoversTeam(member, owner)
    && (bootstrapRole === "admin" ? member.scope === "organization" && !member.clubId : member.scope === "club")
  ) === true;
}

function validCommand(body) {
  return body && typeof body === "object" && Object.keys(body).length === 4
    && typeof body.kind === "string" && Object.hasOwn(sources, body.kind)
    && typeof body.id === "string" && body.id === body.id.trim() && isUuid(body.id)
    && Number.isSafeInteger(body.rowVersion) && body.rowVersion > 0
    && (body.operation === "reactivate" || body.operation === "delete");
}

async function handleIdpArchive({ actor, query, body }, {
  readScope = resolvePlatformActorScope, resolveTeam = resolvePerformanceTeam,
  readRoster = () => readPerformanceRoster(undefined, { squadOnly: true }),
  readRows = selectRows, patch = patchRows, audit,
} = {}) {
  const write = body !== undefined;
  const mode = write ? "write" : "read";
  const playerId = query.get("playerId");
  if (!isUuid(actor?.id) || actor.status !== "active" || actor.playerOnly || !hasModulePermission(actor, "idp", mode)) return denied;
  if (!playerId || playerId !== playerId.trim() || playerId.length > 160 || /[\x00-\x1f\x7f]/.test(playerId)
    || query.get("action") !== "archive" || [...query.keys()].length !== 2 || (write && !validCommand(body))) {
    return failure(400, "Choose an archived record and its current version.");
  }
  try {
    const platform = await readScope(actor);
    if (!platform.ok) return platform.status >= 500 ? unavailable : denied;
    const team = await resolveTeam(platform, mode);
    const primary = platform.scope?.primary;
    const profile = platform.actor?.profile;
    const allowed = action => [actor, team.actor].every(user => hasModulePermission(user, "idp", action));
    if (platform.actor?.id !== actor.id || platform.actor.status !== "active" || team?.actor?.id !== actor.id
      || !isUuid(team.teamId) || !isUuid(team.organizationId) || !allowed(mode)
      || [primary?.teamId, profile?.primaryTeamId].some(id => id && id !== team.teamId)
      || [primary?.organizationId, profile?.primaryOrganizationId].some(id => id && id !== team.organizationId)) return denied;
    const matches = (await readRoster()).filter(row => row.id === playerId);
    if (matches.length !== 1 || matches[0].idp?.status === "archived") return denied;
    const canEdit = allowed("write") && matches[0].idp?.status !== "none";
    const canReactivate = canEdit && allowed("restore");
    const canDelete = canEdit && allowed("delete") && administersArchive(actor, platform, team);
    if (write && !(body.operation === "delete" ? canDelete : canReactivate)) return denied;

    const params = parameters(playerId, "id,player_id,team_id,organization_id,deleted_at,status");
    params.set("deleted_at", "is.null");
    params.set("status", "neq.archived");
    const profiles = await readRows("idp_profiles", params);
    if (!profiles.ok || profiles.payload.length > 1) return unavailable;
    const current = profiles.payload[0];
    if (current && (!isUuid(current.id) || !belongsToPlayer(current, playerId) || current.deleted_at !== null
      || !["active", "watch", "completed"].includes(current.status))) return denied;
    const context = { playerId, profileId: current?.id, actorId: actor.id, readRows, patch, audit };
    if (write) return current ? await changeArchive(context, body) : changed;
    const data = current ? await readArchive(context) : { items: [], events: [] };
    return { status: 200, payload: { ok: true, playerId, canReactivate, canDelete, ...data } };
  } catch {
    return unavailable;
  }
}

module.exports = { archiveFields, handleIdpArchive };
