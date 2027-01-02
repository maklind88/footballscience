const { readAppStateRecord, writeAppStateRecord, listAppStateRecords } = require("./app-state-records-database.js");
const { readConfig, buildSupabaseKeyHeaders } = require("./supabase-admin.js");

// Server-only namespace, outside the shared coaching state. One revisioned
// snapshot per Staff account. Concurrent users never replace each other's data.
const scope = "staff-presence:v2";
const prefix = "fs-staff-presence-v2-";
const uuid = value => typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const staffRoles = ["admin", "club-admin", "team-admin", "coach", "scout", "analyst", "performance", "medical"];
const maxTabs = 8;
const minSteadyMs = 45_000;

function staffActor(actor) {
  return uuid(actor?.id) && actor.status === "active" && !actor.playerOnly && !actor.staffIdentityUnknown &&
    actor.role === actor.appMetadataRole && staffRoles.includes(actor.role);
}

function isPresenceOwner(actor) {
  return staffActor(actor) && actor.role === "admin" && actor.canPreviewWorkspaces === true;
}

function decode(entry) {
  if (!entry) return { tabs: [], lastActivity: 0 };
  if (entry.removed || entry.moduleId !== "presence" || entry.organizationId !== scope ||
      entry.key !== prefix + entry.updatedBy || !uuid(entry.updatedBy)) throw new Error("Invalid presence record");
  const record = JSON.parse(entry.value);
  if (!Array.isArray(record?.tabs) || record.tabs.length > maxTabs ||
      !Number.isSafeInteger(record.lastActivity)) throw new Error("Invalid presence snapshot");
  return record;
}

function signal(values, now, policy) {
  const verifiedTab = uuid(values.tabId) && Number.isSafeInteger(values.sequence) && values.sequence > 0;
  const age = values.activityAgeMs;
  const activeAt = verifiedTab && Number.isSafeInteger(age) && age >= 0 && age <= policy.awayWindowMs ? now - age : 0;
  const status = values.status === "offline" ? "offline" :
    values.status === "online" && (!verifiedTab || (values.focused === true && policy.isRecent(activeAt, now))) ? "online" : "away";
  const view = policy.staffView(verifiedTab && status === "online" ? values.workspaceId : "", values.tab);
  return {
    id: verifiedTab ? values.tabId : "legacy", seq: verifiedTab ? values.sequence : 0, seen: now, activeAt, status,
    workspaceId: view.workspaceId, tab: view.tab,
  };
}

async function saveSignal(actor, values, now = Date.now()) {
  const policy = await import("../../src/core/staff-presence.mjs");
  const next = signal(values, now, policy);
  const key = prefix + actor.id;
  for (let attempt = 0; attempt < 4; attempt++) {
    const read = await readAppStateRecord(key, scope);
    if (!read.ok) return false;
    const record = decode(read.entry);
    const previous = record.tabs.find(tab => tab.id === next.id);
    if (previous && ((next.seq && next.seq <= previous.seq) || (!next.seq && previous.seen > now))) return true;
    // Record sequence gaps even for equal states. A missing packet can still
    // arrive later with the opposite state for the same tab.
    if (previous && (!next.seq || next.seq === previous.seq + 1) &&
        next.status === previous.status && next.workspaceId === previous.workspaceId &&
        next.tab === previous.tab && now - previous.seen < minSteadyMs &&
        (!next.seq || next.activeAt <= previous.activeAt)) return true;
    const tabs = record.tabs.filter(tab => tab.id !== next.id && tab.seen > now - policy.awayWindowMs);
    for (const tab of tabs) {
      if (!policy.isRecent(tab.activeAt, now)) {
        tab.workspaceId = "";
        tab.tab = "";
      }
    }
    tabs.push(next);
    // A delayed blur only retires its own tab. Prefer recent foreground signals
    // when the account has more windows open than we retain.
    tabs.sort((a,b) => Number(b.status === "online") - Number(a.status === "online") || b.seen - a.seen);
    const revision = read.entry?.revision || 0;
    const result = await writeAppStateRecord({
      key, organizationId: scope, moduleId: "presence", mergePolicy: "replace", updatedBy: actor.id,
      revision: revision + 1, value: JSON.stringify({
        lastActivity: Math.max(record.lastActivity, next.activeAt),
        // The Auth timestamp is read from this verified session, never the request body.
        lastSignIn: Math.max(record.lastSignIn || 0, Date.parse(actor.lastSignInAt) || 0),
        tabs: tabs.slice(0, maxTabs),
      }),
    }, revision);
    if (result.ok) return true;
    if (!result.conflict) return false;
  }
  return false;
}

function project(entry, policy, now, detail) {
  const { tabs, lastActivity, lastSignIn } = decode(entry);
  const current = tabs.filter(t => t.status === "online" && policy.isRecent(t.seen, now) &&
    (t.id === "legacy" ? !detail : policy.isRecent(t.activeAt, now)))
    .sort((a, b) => b.activeAt - a.activeAt || b.seen - a.seen)[0];
  const userId = entry.updatedBy;
  if (detail) {
    const { workspaceId, tab } = policy.staffView(current?.workspaceId, current?.tab);
    return { userId, active: Boolean(current), workspaceId, tab,
      activeUntil: current ? Math.min(current.seen, current.activeAt) + policy.activeWindowMs : 0,
      lastActivityAt: lastActivity || null, lastSignInAt: lastSignIn || null };
  }
  const away = tabs.some(t => t.status !== "offline" && policy.isRecent(t.seen, now, policy.awayWindowMs));
  return { userId, status: current ? "online" : away ? "away" : "offline" };
}

async function readDirectory() {
  const policy = await import("../../src/core/staff-presence.mjs");
  const result = await listAppStateRecords(scope);
  if (!result.ok || result.entries.length >= 1000) throw new Error("Directory unavailable");
  const now = Date.now();
  return { entries: result.entries.map(entry => project(entry, policy, now, true)), now };
}

// Only server-verified, active Chat teammates get a dot. A profile's editable
// club or team label cannot grant access to anyone else's presence.
async function chatPeers(actor) {
  const { url, serviceRoleKey } = readConfig();
  const select = "organization_id,team_id,user_id,status,role,relationship";
  const ids = new Set([actor.id]);
  async function memberships(filters) {
    const query = new URLSearchParams({ select, ...filters, status: "eq.active", relationship: "eq.staff",
      role: "in.(" + staffRoles.join(",") + ")", limit: "500" });
    const response = await fetch(url + "/rest/v1/chat_team_memberships?" + query, {
      headers: buildSupabaseKeyHeaders(serviceRoleKey), signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) throw new Error("Chat scope unavailable");
    const rows = await response.json();
    if (!Array.isArray(rows)) throw new Error("Chat scope unavailable");
    return rows.filter(row => row.status === "active" && row.relationship === "staff" && staffRoles.includes(row.role) &&
      uuid(row.user_id) && uuid(row.organization_id) && uuid(row.team_id));
  }
  const mine = (await memberships({ user_id: "eq." + actor.id })).filter(row => row.user_id === actor.id);
  if (mine.length) {
    const teams = new Set(mine.map(row => row.organization_id + ":" + row.team_id));
    for (const row of await memberships({ team_id: "in.(" + mine.map(t => t.team_id).join(",") + ")" })) {
      if (teams.has(row.organization_id + ":" + row.team_id)) ids.add(row.user_id);
    }
  }
  return ids;
}

async function chatEntries(actor, legacy) {
  const peers = await chatPeers(actor);
  const entries = [];
  if (legacy) {
    for (const { userId, status } of legacy) if (peers.has(userId)) entries.push({ userId, status });
  } else {
    const policy = await import("../../src/core/staff-presence.mjs");
    const keys = [...peers].map(id => prefix + id);
    for (let i = 0; i < keys.length; i += 60) {
      const result = await listAppStateRecords(scope, keys.slice(i, i + 60));
      if (!result.ok) throw new Error("Presence unavailable");
      for (const entry of result.entries) {
        if (peers.has(entry.updatedBy)) entries.push(project(entry, policy, Date.now(), false));
      }
    }
  }
  // Legacy chat clients need a timestamp for local expiry. This is the time
  // of this response, never another person's last interaction or login.
  const updatedAt = new Date().toISOString();
  return { entries: entries.map(({ userId, status }) => ({ userId, status, updatedAt })), updatedAt };
}

module.exports = { staffActor, isPresenceOwner, saveSignal, readDirectory, chatEntries };
