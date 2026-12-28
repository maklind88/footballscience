const { platformRoles } = require("../../src/core/permission-matrix.cjs");
const { isUuid, normalizeText } = require("./leaderboard-contract.js");
const { membershipCoversTeam } = require("./leaderboard-scope.js");
const { fetchRows } = require("./leaderboard-database.js");
const { writeAppStateRecord } = require("./app-state-records-database.js");

const policy = "reflection-readers-v1";
const keyFor = team => "fs-" + policy + ":" + team.id;
const uuid = value => typeof value === "string" && value.trim() === value && isUuid(value);
const staff = role => role !== "guest" && platformRoles.includes(role);
const nameOf = (display, first, last) => normalizeText(display) || normalizeText([first, last].filter(Boolean).join(" "));
const validStamp = stamp => typeof stamp === "string" && Number.isFinite(Date.parse(stamp));
const fail = (status, reason) => ({ status, payload: { ok: false, reason } });
const conflict = () => fail(409, "Access changed. Reload before saving.");

// getCurrentActor derives canPreviewWorkspaces from the configured owner UUID and verified app metadata.
function isOwner(actor) {
  return uuid(actor?.id) && actor.canPreviewWorkspaces === true && actor.appMetadataRole === "admin" &&
    actor.role === "admin" && actor.status === "active" && !actor.playerOnly;
}

function activeTeam(ctx) {
  return ctx?.team?.status === "active" && uuid(ctx.team.id) && uuid(ctx.team.organizationId) &&
    (!ctx.team.clubId || uuid(ctx.team.clubId));
}

function eligible(m, team) {
  return uuid(m.id) && staff(m.role) && m.relationship === "staff" && m.organizationId === team.organizationId &&
    (!m.clubId || m.clubId === team.clubId) && (!m.teamId || m.teamId === team.id) &&
    validStamp(m.updatedAt) && membershipCoversTeam(m, team);
}

async function rows(ctx, table, params) {
  const read = ctx.deps.readRows || fetchRows;
  const result = await read(table, { ...params, limit: "501" }, {
    fetchImpl: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(6000) }),
  });
  if (!result?.ok || !Array.isArray(result.rows) || result.rows.length > 500 ||
      ("data" in result && !Array.isArray(result.data))) throw new Error("Staff directory unavailable.");
  return result.rows;
}

// Historical links also exclude former player accounts. Incomplete lookups cannot authorize a reader.
async function linkedPlayers(ctx, ids) {
  const links = await rows(ctx, "performance_player_accounts", {
    select: "user_id", user_id: "in.(" + ids.join(",") + ")",
  });
  if (links.some(row => !ids.includes(row.user_id))) throw new Error("Invalid account link.");
  return new Set(links.map(row => row.user_id));
}

async function directory(ctx, requested, coaching = false) {
  const { team } = ctx;
  const scopes = ["scope.eq.organization", "and(scope.eq.team,team_id.eq." + team.id + ")"];
  if (team.clubId) scopes.push("and(scope.eq.club,club_id.eq." + team.clubId + ")");
  const members = await rows(ctx, "platform_memberships", {
    select: "id,user_id,organization_id,club_id,team_id,scope,role,status,relationship,updated_at" +
      (coaching ? ",accepted_at,created_at" : ""),
    organization_id: "eq." + team.organizationId, status: "eq.active", relationship: "eq.staff",
    deleted_at: "is.null", role: "neq.guest", or: "(" + scopes.join(",") + ")",
    ...(requested && { user_id: "in.(" + requested.join(",") + ")" }),
  });
  const byUser = new Map();
  const appointments = new Map();
  for (const row of members) {
    if (row.deleted_at || !uuid(row.user_id) || (requested && !requested.includes(row.user_id))) continue;
    const m = { id: row.id, organizationId: row.organization_id, clubId: row.club_id, teamId: row.team_id,
      scope: row.scope, role: row.role, status: row.status, relationship: row.relationship, updatedAt: row.updated_at };
    if (!eligible(m, team)) continue;
    // A staff member can have both an administrator grant and a separate coaching appointment.
    if (coaching) {
      if (!appointments.has(row.user_id)) appointments.set(row.user_id, []);
      appointments.get(row.user_id).push({ role: m.role, since: row.accepted_at || row.created_at });
    }
    const current = byUser.get(row.user_id);
    if (!current || platformRoles.indexOf(m.role) < platformRoles.indexOf(current.role) ||
      (m.role === current.role && m.id < current.id)) byUser.set(row.user_id, m);
  }
  const ids = [...byUser.keys()];
  const people = new Map();
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50);
    const [profiles, players] = await Promise.all([
      rows(ctx, "platform_user_profiles", { select: "user_id,display_name,first_name,last_name,status" + (coaching ? ",title" : ""),
        user_id: "in.(" + batch.join(",") + ")", status: "eq.active", deleted_at: "is.null" }),
      linkedPlayers(ctx, batch),
    ]);
    for (const p of profiles) {
      const id = p.user_id;
      if (!batch.includes(id) || players.has(id) || p.status !== "active" || p.deleted_at) continue;
      const name = nameOf(coaching && p.display_name?.includes("@") ? "" : p.display_name, p.first_name, p.last_name);
      const m = byUser.get(id);
      if (coaching) {
        people.set(id, { id, name: name && !name.includes("@") ? name : "Coach",
          title: normalizeText(p.title), appointments: appointments.get(id) });
      } else if (name) people.set(id, { id, name, role: m.role, membershipId: m.id, updatedAt: m.updatedAt });
    }
  }
  return people;
}

async function coachingDirectory(ctx) {
  if (!activeTeam(ctx) || !isOwner(ctx.actor)) throw new Error("Staff directory unavailable.");
  return directory(ctx, undefined, true);
}

function matches(grant, person) {
  return person?.id === grant.id && person.membershipId === grant.membershipId &&
    person.role === grant.role && person.updatedAt === grant.updatedAt;
}

async function load(ctx) {
  const key = keyFor(ctx.team);
  const { ok, entry } = await ctx.deps.readRecord(key, ctx.team.organizationId);
  if (!ok) throw new Error("Access unavailable.");
  if (entry === null) return { revision: 0, grants: [] };
  if (entry.key !== key || entry.organizationId !== ctx.team.organizationId || entry.moduleId !== "admin-users" ||
      entry.mergePolicy !== policy || entry.removed !== false || !uuid(entry.updatedBy) ||
      !Number.isSafeInteger(entry.revision) || entry.revision < 1) throw new Error("Invalid access record.");
  const { teamId, grants } = JSON.parse(entry.value);
  if (teamId !== ctx.team.id || !Array.isArray(grants) || grants.length > 500 ||
      grants.some(g => !uuid(g.id) || g.id === entry.updatedBy || !uuid(g.membershipId) ||
        !staff(g.role) || !validStamp(g.updatedAt)) || new Set(grants.map(g => g.id)).size !== grants.length)
    throw new Error("Invalid readers.");
  // Owner changes invalidate the previous owner's grants without resetting the CAS revision.
  const ownerId = isOwner(ctx.actor) ? ctx.actor.id : process.env.PLATFORM_PREVIEW_OWNER_USER_ID?.trim().toLowerCase();
  return { revision: entry.revision, grants: ownerId === entry.updatedBy ? grants : [] };
}

// staffContext supplies a fresh verified identity and team scope for each request.
// Bind the grant to the exact membership version so a return after revocation needs a new selection.
async function canReadCoaches(ctx) {
  try {
    if (!activeTeam(ctx)) return false;
    const { actor, platform, team } = ctx;
    if (isOwner(actor)) return true;
    const profile = platform?.actor?.profile;
    if (!uuid(actor?.id) || actor.status !== "active" || actor.playerOnly || !staff(actor.role) ||
      actor.appMetadataRole !== actor.role || profile?.userId !== actor.id || profile.status !== "active" ||
      !nameOf(profile.displayName, profile.firstName, profile.lastName)) return false;
    const grant = (await load(ctx)).grants.find(g => g.id === actor.id && g.role === actor.role);
    if (!grant || !platform.scope.memberships.some(m => eligible(m, team) && m.id === grant.membershipId &&
      m.updatedAt === grant.updatedAt && m.role === grant.role)) return false;
    return (await linkedPlayers(ctx, [actor.id])).size === 0;
  } catch { return false; }
}

async function namesForCoaches(ctx, ids) {
  const labels = new Map();
  if (!activeTeam(ctx)) return labels;
  const authors = [...new Set(ids.filter(uuid))];
  for (let i = 0; i < authors.length; i += 50) {
    const people = await directory(ctx, authors.slice(i, i + 50));
    for (const { id, name } of people.values()) labels.set(id, name);
  }
  return labels;
}

async function manageReaders(ctx, body, write = writeAppStateRecord) {
  if (!activeTeam(ctx) || !isOwner(ctx.actor)) return fail(403, "Team owner required.");
  const { team, actor } = ctx;
  if (body !== undefined && (!body || body.teamId !== team.id || Object.keys(body).length !== 3 ||
      !Number.isSafeInteger(body.revision) || body.revision < 0 || !Array.isArray(body.readerIds) ||
      body.readerIds.length > 500 || !body.readerIds.every(uuid) || new Set(body.readerIds).size !== body.readerIds.length))
    return fail(400, "Check your selection.");
  const current = await load(ctx);
  if (body && body.revision !== current.revision) return conflict();
  const people = await directory(ctx);
  people.delete(actor.id);
  const candidates = [...people.values()].map(({ id, name, role }) => ({ id, name, role }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const result = (revision, readerIds) => ({ status: 200, payload: {
    ok: true, userId: actor.id, teamId: team.id, teamName: team.name, revision, candidates, readerIds,
  } });
  if (!body) return result(current.revision, current.grants.filter(g => matches(g, people.get(g.id))).map(g => g.id));
  if (!body.readerIds.every(id => people.has(id))) return fail(400, "Choose active team staff.");
  const grants = body.readerIds.map(id => {
    const { role, membershipId, updatedAt } = people.get(id);
    return { id, role, membershipId, updatedAt };
  });
  const entry = { key: keyFor(team), organizationId: team.organizationId, moduleId: "admin-users",
    mergePolicy: policy, revision: current.revision + 1, updatedBy: actor.id, removed: false,
    value: JSON.stringify({ teamId: team.id, grants }) };
  const saved = await write(entry, current.revision);
  if (saved.status === 409 || saved.conflict) return conflict();
  if (!saved.ok || Object.keys(entry).some(field => entry[field] !== saved.entry?.[field]))
    throw new Error("Access save unconfirmed.");
  return result(entry.revision, body.readerIds);
}

module.exports = { canReadCoaches, namesForCoaches, manageReaders, isOwner, coachingDirectory, directory, matches };
