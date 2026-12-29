const { randomUUID } = require("node:crypto");
const { readBackupStateEntry } = require("./app-state-backup-source.js");
const { buildSupabaseKeyHeaders, readConfig, sendJson } = require("./supabase-admin.js");
const { accessAdmin, ruleAllowed, validPeople } = require("./workspace-people.js");

const key = "football-workspace-hub-v3";
const record = item => item && typeof item === "object" && !Array.isArray(item);

// Read the same authoritative DB record as app-state, with its read-only
// legacy fallback. A failed policy lookup never counts as a missing policy.
async function readStorage() {
  const { url, serviceRoleKey } = readConfig();
  if (!url || !serviceRoleKey) throw new Error("Workspace access unavailable.");
  const path = "/storage/v1/object/footballscience-app-state/global/" + key + ".json";
  const res = await fetch(url + path + "?cacheNonce=" + randomUUID(), {
    headers: { ...buildSupabaseKeyHeaders(serviceRoleKey), "Cache-Control": "no-cache, no-store" },
    signal: AbortSignal.timeout(8000),
  });
  return { ok: res.ok, status: res.status, payload: await res.text() };
}

async function readWorkspaceAccess() {
  const entry = await readBackupStateEntry(key, readStorage);
  if (!entry || entry.removed) return {};
  const hub = JSON.parse(entry.value);
  if (!record(hub) || (Object.hasOwn(hub, "workspaceAccess") && !record(hub.workspaceAccess))) {
    throw new Error("Invalid workspace settings.");
  }
  return hub.workspaceAccess || {};
}

// This can only narrow an existing service authorization. Every endpoint must
// still perform its own role, membership, resource and action checks.
function permits(actor, workspace, access, write) {
  const entry = access[workspace];
  if (entry === undefined) return true;
  if (!record(entry) && !Array.isArray(entry)) return false;
  if (Object.hasOwn(entry, "people") && !validPeople(workspace, entry.people)) return false;
  const decision = ruleAllowed(actor, workspace, entry, write);
  if (decision !== undefined) return decision;
  // These legacy surfaces use explicit role arrays instead of sparse rules.
  if (workspace === "schedule" || workspace === "analysis-room" || workspace === "periodization") {
    const readers = Array.isArray(entry) ? entry : entry.view;
    if (readers !== undefined && !(Array.isArray(readers) && readers.includes(actor.role))) return false;
    if (write && entry.edit !== undefined && !(Array.isArray(entry.edit) && entry.edit.includes(actor.role))) return false;
  }
  return true;
}

async function guardStaffWorkspace(req, res, actor, workspace, { write = req.method !== "GET", readAccess = readWorkspaceAccess } = {}) {
  if (accessAdmin(actor)) return { canEdit: true };
  try {
    const access = await readAccess();
    if (!record(access)) throw new Error("Invalid permissions.");
    if (permits(actor, workspace, access, write)) return { canEdit: write || permits(actor, workspace, access, true) };
  } catch {
    sendJson(res, 503, { ok: false, reason: "Cannot verify workspace access. Try again." });
    return false;
  }
  sendJson(res, 403, { ok: false, reason: "You do not have permission for this workspace action." });
  return false;
}

module.exports = { guardStaffWorkspace };
