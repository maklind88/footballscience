const { randomUUID } = require("node:crypto");
const { hasModulePermission } = require("../../src/core/permission-matrix.cjs");
const { staffContext } = require("./home-staff-context.js");
const { isOwner, directory, matches } = require("./reflection-readers.js");
const { isUuid } = require("./leaderboard-contract.js");
const { parseJsonBody, sendJson } = require("./supabase-admin.js");

const key = "football-dashboard-presentation-mode-v1";
const policy = "presentation-access-v1";
const unavailable = "Presentation access could not be verified.";
const conflict = "The presentation changed. Reload before saving.";
const denied = "You do not have access to this presentation.";
const object = v => v !== null && typeof v === "object" && !Array.isArray(v);
const uuid = v => typeof v === "string" && v.trim() === v && isUuid(v);
const writable = mode => mode === "owner" || mode === "editor";
const staff = actor => actor?.status === "active" && !actor.playerOnly && actor.appMetadataRole === actor.role &&
  hasModulePermission({ role: actor.appMetadataRole }, "home", "write");
const day = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value;

function parseStore(value) {
  let store;
  try { store = JSON.parse(value); } catch { return null; }
  if (!object(store) || ("meetingDecks" in store && !object(store.meetingDecks))) return null;
  for (const bucket of [store.decks, store.meetingDecks?.technical]) {
    if (bucket === undefined) continue;
    if (!object(bucket) || Object.entries(bucket).some(([date, deck]) => !day(date) || !object(deck))) return null;
  }
  return store;
}

function savedStore(entry) {
  if (!entry || entry.removed) return { schema: "footballscience-presentation-mode-v1", version: 1 };
  const store = parseStore(entry.value);
  if (!store) throw new Error(unavailable);
  return store;
}

function decks(store, type) {
  if (type === "team") return store.decks ??= {};
  store.meetingDecks ??= {};
  return store.meetingDecks.technical ??= {};
}

// A projection must never be interpreted as an open or writable policy.
function readPolicy(deck) {
  if (!deck || !Object.hasOwn(deck, "access")) return null;
  const acl = deck.access;
  if (acl?.policy !== policy || !uuid(acl.ownerId) || !uuid(acl.teamId) || !uuid(acl.organizationId) ||
      !uuid(acl.version) || !Array.isArray(acl.grants) || acl.grants.length > 500 ||
      acl.grants.some(g => !uuid(g?.id) || !uuid(g.membershipId) || typeof g.role !== "string" ||
        (Object.hasOwn(g, "permission") && !["viewer", "editor"].includes(g.permission)) ||
        typeof g.updatedAt !== "string" || !Number.isFinite(Date.parse(g.updatedAt))) ||
      new Set(acl.grants.map(g => g.id)).size !== acl.grants.length) throw new Error(unavailable);
  return acl;
}

// The presentation store is a legacy global record. Resolve its owning team
// independently of the client selector before trusting any staff membership.
async function verifiedStaff(actor, selector = "team-ncc-first", listAll = false) {
  if (!staff(actor) || !uuid(actor.id)) return null;
  const ctx = await staffContext(actor, selector, { config: () => [], getAccess: async () => ({}) });
  if (!ctx) return null;
  // The same directory used for invitations checks active profiles and excludes
  // player-linked accounts even if their login still carries a staff role.
  const [resolved, people] = await Promise.all([
    ctx.deps.resolveTeam(ctx.platform, "read"),
    directory(ctx, listAll ? undefined : [actor.id]),
  ]);
  if (resolved?.actor?.id !== actor.id || resolved.teamId !== ctx.team.id ||
      resolved.organizationId !== ctx.team.organizationId || !people.has(actor.id)) return null;
  return { ctx, people };
}

function belongsTo(acl, ctx) {
  return ctx && acl.teamId === ctx.team.id && acl.organizationId === ctx.team.organizationId;
}

function meetingAccess(actor, verified, acl) {
  if (!verified) return null;
  if (!acl) return { mode: "open", version: "" };
  const { ctx, people } = verified;
  const blocked = { mode: "blocked", version: acl.version };
  if (!belongsTo(acl, ctx)) return blocked;
  const owner = actor.id === acl.ownerId && isOwner(actor);
  const grant = acl.grants.find(g => g.id === actor.id);
  if (!owner && (!grant || !matches(grant, people.get(actor.id)))) return blocked;
  // Existing grants predate the permission field and are always view-only.
  const mode = owner ? "owner" : grant.permission === "editor" ? "editor" : "viewer";
  return { mode, userId: actor.id, version: acl.version };
}

// Request-local only. Revalidate membership and grant stamps on each request.
function resolveAccess(actor) {
  let membership;
  return async acl => meetingAccess(actor, await (membership ??= verifiedStaff(actor)), acl);
}

// Media belongs to the same meeting as its deck. Check both dates of a copy
// against the same authoritative snapshot, including dates with no deck yet.
async function mediaScope(actor, { type, date, targetDate, write }, readStateObject) {
  const verified = await verifiedStaff(actor);
  if (!verified) return null;
  const bucket = decks(savedStore(await readStateObject(key, { fresh: true })), type);
  for (const when of targetDate ? [date, targetDate] : [date]) {
    const { mode } = meetingAccess(actor, verified, readPolicy(bucket[when]));
    if (mode !== "open" && !writable(mode) && (mode !== "viewer" || write)) return null;
  }
  const { id: teamId, organizationId } = verified.ctx.team;
  return { teamId, organizationId, type, date, deck: bucket[date] || {} };
}

// Never sync viewer content to the shared cache. The checked single-date GET
// is the only response that carries that content to an authorized viewer.
async function project(actor, entry, accessFor = resolveAccess(actor)) {
  // Check before returning even an unrestricted record or an absent-key probe.
  if (!await accessFor()) return null;
  const store = savedStore(entry);
  let restricted = false;
  for (const bucket of [store.decks, store.meetingDecks?.technical]) {
    for (const [date, deck] of Object.entries(bucket || {})) {
      const acl = readPolicy(deck);
      if (!acl) continue;
      restricted = true;
      const access = await accessFor(acl);
      bucket[date] = writable(access.mode) ? { ...deck, access } : { access };
    }
  }
  return restricted ? { ...entry, value: JSON.stringify(store), updatedBy: "", hash: "" } : entry;
}

function validProjection(marker, actor, acl) {
  if (!object(marker) || marker.version !== acl.version) return false;
  if (marker.mode === "blocked") return Object.keys(marker).length === 2;
  return (writable(marker.mode) || marker.mode === "viewer") &&
    marker.userId === actor.id && Object.keys(marker).length === 3;
}

async function protect(actor, value, {
  removed, previousEntry, clientBaseRevision, batchSeed, databaseEnabled, accessFor = resolveAccess(actor),
}) {
  const reject = (status, reason) => ({ ok: false, status, reason, skipSeed: Boolean(batchSeed) });
  if (removed || !staff(actor)) return reject(403, denied);
  if (!databaseEnabled) return reject(503, unavailable);
  try {
    if (!await accessFor()) return reject(403, denied);
  } catch { return reject(503, unavailable); }
  if ((batchSeed && previousEntry) || (previousEntry?.revision || 0) !== (clientBaseRevision ?? 0))
    return reject(409, conflict);
  const incoming = parseStore(value);
  if (!incoming) return reject(400, "Invalid presentation data.");
  try {
    const previous = savedStore(previousEntry);
    let merged = false;
    for (const type of ["team", "technical"]) {
      const current = decks(previous, type);
      const next = decks(incoming, type);
      for (const [date, deck] of Object.entries(next)) {
        if (Object.hasOwn(deck, "access") && !readPolicy(current[date])) return reject(403, denied);
      }
      for (const [date, deck] of Object.entries(current)) {
        const acl = readPolicy(deck);
        if (!acl) continue;
        const candidate = next[date];
        const marker = candidate?.access;
        if (marker !== undefined && !validProjection(marker, actor, acl)) return reject(409, conflict);
        if (writable(marker?.mode)) {
          // A marker proves which copy was edited, never that a write is allowed.
          const access = await accessFor(acl);
          if (access.mode !== marker.mode) return reject(403, denied);
          candidate.access = acl;
        } else {
          if (candidate && isOwner(actor) && actor.id === acl.ownerId) return reject(409, conflict);
          next[date] = deck;
          merged = true;
        }
      }
    }
    return { ok: true, value: JSON.stringify(incoming), merged };
  } catch { return reject(503, unavailable); }
}

function validChange(body) {
  if (!object(body) || !Number.isSafeInteger(body.revision) || body.revision < 0 ||
      typeof body.restricted !== "boolean" || !Array.isArray(body.viewerIds) ||
      Object.keys(body).some(key => !["revision", "restricted", "viewerIds", "editorIds"].includes(key))) return false;
  const { viewerIds, editorIds = [] } = body;
  if (!Array.isArray(editorIds) || viewerIds.length + editorIds.length > 500) return false;
  const ids = [...viewerIds, ...editorIds];
  return (body.restricted || ids.length === 0) && ids.every(uuid) && new Set(ids).size === ids.length;
}

async function serve(req, res, actor, params, deps) {
  const fail = (status, reason) => sendJson(res, status, { ok: false, reason });
  const gate = params.has("presentationGate");
  const selector = params.get("presentationAccess");
  const date = params.get("date");
  const type = params.get("meetingType");
  if (params.size !== 3 || !day(date) || !["team", "technical"].includes(type) ||
      (gate ? params.get("presentationGate") !== "1" : !selector || selector.length > 100))
    return fail(400, "Check the presentation date and meeting type.");
  if (req.method !== "GET" && (gate || req.method !== "POST")) return fail(405, "Method not allowed.");
  if (!deps.databaseEnabled) return fail(503, unavailable);
  if (!gate && !isOwner(actor)) return fail(403, denied);
  try {
    let change;
    if (req.method === "POST") {
      if (!/^application\/json(?:;|$)/i.test(req.headers?.["content-type"] || "")) return fail(415, "Expected JSON.");
      change = object(req.body) ? req.body : await parseJsonBody(req, { maxBytes: 24000 });
      if (!validChange(change)) return fail(400, "Check your selection.");
    }
    const accessFor = gate ? resolveAccess(actor) : null;
    const manager = gate ? null : await verifiedStaff(actor, selector, true);
    if (!(gate ? await accessFor() : manager)) return fail(403, denied);
    const previous = await deps.readStateObject(key, { fresh: true });
    let revision = previous?.revision || 0;
    const store = savedStore(previous);
    const bucket = decks(store, type);
    const deck = bucket[date] || {};
    const acl = readPolicy(deck);
    if (gate) {
      const access = await accessFor(acl);
      return sendJson(res, 200, { ok: true, revision, userId: actor.id, ...access,
        ...(access.mode === "viewer" && { deck: { ...deck, access } }) });
    }
    const { ctx, people } = manager;
    if (acl && (!belongsTo(acl, ctx) || acl.ownerId !== actor.id)) return fail(403, denied);
    if (change && change.revision !== revision) return fail(409, conflict);
    // A previous version of the dialog cannot display or safely replace editors.
    if (change && !Object.hasOwn(change, "editorIds") && acl?.grants.some(g => g.permission === "editor"))
      return fail(409, conflict);
    people.delete(actor.id);
    if (change) {
      const editors = new Set(change.editorIds);
      const selected = [...change.viewerIds, ...editors];
      if (selected.some(id => !people.has(id))) return fail(400, "Check your selection.");
      if (change.restricted) {
        const grants = selected.map(id => {
          const { membershipId, role, updatedAt } = people.get(id);
          return { id, membershipId, role, updatedAt, permission: editors.has(id) ? "editor" : "viewer" };
        });
        deck.access = { policy, version: randomUUID(), ownerId: actor.id,
          teamId: ctx.team.id, organizationId: ctx.team.organizationId, grants };
      } else delete deck.access;
      bucket[date] = deck;
      const entry = deps.normalizeStateEntry(key, JSON.stringify(store), actor, false, previous);
      const saved = await deps.writeStateObject(entry);
      if (!saved.ok && (saved.status === 409 || saved.conflict)) return fail(409, conflict);
      if (!saved.ok || saved.entry?.revision !== entry.revision || saved.entry?.value !== entry.value)
        return fail(503, unavailable);
      revision = saved.entry.revision;
      await deps.appendDataSafetyWriteAudit(actor, previous, saved.entry);
    }
    const viewerIds = [], editorIds = [];
    for (const grant of deck.access?.grants || []) {
      if (!matches(grant, people.get(grant.id))) continue;
      (grant.permission === "editor" ? editorIds : viewerIds).push(grant.id);
    }
    return sendJson(res, 200, { ok: true, revision, restricted: Boolean(deck.access), ownerId: actor.id, viewerIds, editorIds,
      people: [...people.values()].map(({ id, name, role }) => ({ id, name, role })).sort((a, b) => a.name.localeCompare(b.name)) });
  } catch (error) {
    return fail(error?.code === "BODY_TOO_LARGE" ? 413 : 503, unavailable);
  }
}

module.exports = { key, project, protect, resolveAccess, serve, day, mediaScope };
