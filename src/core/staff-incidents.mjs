import { incidentSources, validIncidentEvent, validIncidentRow } from "./staff-incident-contract.mjs";

const endpoint = "/api/support-reports?incidents=1";
const contexts = new WeakMap();
const handles = new WeakMap();
const staff = new Set(["admin", "coach", "scout", "performance", "medical", "analyst", "team-admin", "club-admin"]);

function scope(win, ownerOnly = false) {
  const store = win.platformAuthStore;
  const user = store?.getCurrentUser?.();
  if (!user?.id || !staff.has(user.role) || user.status !== "active" || user.playerOnly || store.isDevMode?.()) return "";
  if (ownerOnly && (user.role !== "admin" || store.canPreviewWorkspaces?.(user) !== true)) return "";
  return win.footballScienceCentralState?.getReadScope?.() || "";
}

async function request(win, current, method, body, url = endpoint) {
  const available = () => current() && win.navigator.onLine !== false;
  if (!available()) throw new Error("Unavailable");
  const token = await win.platformAuthStore.getAccessToken();
  if (!token || !available()) throw new Error("Session changed");
  const response = await win.fetch(url, {
    method, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    signal: win.AbortSignal.timeout(8500),
    headers: { Authorization: "Bearer " + token, ...(body && { "Content-Type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const error = new Error("Incident service unavailable");
    error.status = response.status;
    error.delay = Number(response.headers.get("Retry-After")) * 1000;
    throw error;
  }
  const data = await response.json();
  if (!available() || data?.ok !== true) throw new Error("Not confirmed");
  return data;
}

export async function requestIncidents(win, current, id = "") {
  const owner = scope(win, true);
  if (!owner || (id !== "" && !/^[0-9a-f]{64}$/.test(id))) throw new Error("Access unavailable");
  const active = () => current() && scope(win, true) === owner;
  const data = await request(win, active, id ? "PATCH" : "GET", id ? { id } : undefined);
  if (id) return true;
  if (!Array.isArray(data.incidents) || data.incidents.length > 2000 || !data.incidents.every(validIncidentRow))
    throw new Error("Invalid incident list");
  return data.incidents;
}

// Keep the scoring code out of the Home startup graph. Only the owner
// opening the incident list needs it, not the bell or the capture queue.
export async function requestPrioritizedIncidents(win, current) {
  const [rows, { prioritizeIncidents }] = await Promise.all([
    requestIncidents(win, current), import("./staff-incident-priority.mjs"),
  ]);
  if (!current()) throw new Error("Session changed");
  return prioritizeIncidents(rows);
}

export async function testIncidentAlert(win, current) {
  const owner = scope(win, true);
  if (!owner) throw new Error("Access unavailable");
  const result = await request(win, () => current() && scope(win, true) === owner,
    "POST", { testAlert: win.crypto.randomUUID() });
  return ["accepted", "disabled", "already-received"].includes(result.macPush) ? result.macPush : "unavailable";
}

export async function requestIncidentSummary(win, current) {
  const owner = scope(win, true);
  if (!owner) throw new Error("Access unavailable");
  const { count, critical } = await request(win, () => current() && scope(win, true) === owner,
    "GET", undefined, "/api/support-reports?incidents=summary");
  if (!Number.isSafeInteger(count) || count < 0 || count > 2000 ||
      !Number.isSafeInteger(critical) || critical < 0 || critical > count) throw new Error("Invalid summary");
  return { count, critical };
}

function sourceOf(key) {
  if (Object.hasOwn(incidentSources, key)) return key;
  if (key === "medical") return "medical-team";
  if (key === "squad") return "player-profiles";
  if (key === "video-analysis") return "analysis";
  if (key === "auth") return "platform";
  if (key?.startsWith("football-session-exercise-library")) return "exercise-library";
  if (key?.startsWith("football-dashboard-")) return key.endsWith("-chat-v1") ? "chat" : "home";
  if (key?.startsWith("football-simulator-")) return "game-simulator";
  const id = key?.replace(/^football-/, "").replace(/-v\d+$/, "");
  return Object.hasOwn(incidentSources, id) ? id : "sync";
}

// Telemetry never shares localStorage, journals, a write queue or a retry
// trigger with the user's work. A closed tab may lose an unsent diagnostic.
function createQueue(win) {
  const pending = new Map(), recent = new Map(), sent = [];
  let active = "", timer, busy = false, blockedUntil = 0;
  function reset() {
    win.clearTimeout(timer);
    pending.clear();
    recent.clear();
    active = "";
  }
  function check() {
    if (active && scope(win) !== active) reset();
    return active;
  }
  function later(ms) {
    win.clearTimeout(timer);
    timer = win.setTimeout(() => void flush().catch(reset), ms);
  }
  async function flush() {
    const owner = check();
    if (!owner || busy || !pending.size || win.navigator.onLine === false) return;
    const now = Date.now();
    while (sent.length && sent[0] + 61000 <= now) sent.shift();
    const earliest = Math.max(blockedUntil, sent.length >= 6 ? sent[0] + 61000 : 0);
    if (earliest > now) return later(earliest - now);
    const [id, item] = pending.entries().next().value;
    const current = () => active === owner && scope(win) === owner;
    busy = true;
    sent.push(now);
    try {
      await request(win, current, "POST", item.event);
      if (pending.get(id) === item) pending.delete(id);
    } catch (error) {
      if (!current()) return;
      if (error.status === 429) blockedUntil = Date.now() + Math.max(61000, error.delay || 0);
      if (pending.get(id) === item) {
        if ([400, 403, 413].includes(error.status) || ++item.failures >= 3) pending.delete(id);
        else blockedUntil = Math.max(blockedUntil, Date.now() + item.failures * 15000);
      }
    } finally {
      busy = false;
      if (pending.size) later(250);
    }
  }
  win.addEventListener("platform:user-change", check);
  win.addEventListener("online", () => later(500));
  win.addEventListener("pagehide", reset);
  return (owner, event, paired) => {
    check();
    if (!owner || scope(win) !== owner || !validIncidentEvent(event)) return;
    active = owner;
    const key = [event.source, event.diagnosis, event.status, event.recovery].join("/");
    const now = Date.now();
    for (const [k, time] of recent) if (now - time >= 900000) recent.delete(k);
    if (!paired && recent.has(key)) return;
    if (!pending.has(event.eventId) && pending.size >= 32) return;
    recent.set(key, now);
    pending.set(event.eventId, { event, failures: 0 });
    if (pending.size === 1) later(50);
  };
}

export function recordIncident(win, owner, key, diagnosis, recovery, handle) {
  try {
    if (!owner || scope(win) !== owner) return;
    if (!contexts.has(win)) contexts.set(win, createQueue(win));
    const saved = handle && handles.get(handle);
    if (saved && (saved.owner !== owner || saved.complete || !recovery)) return;
    const event = {
      eventId: saved?.id || win.crypto.randomUUID(), source: sourceOf(key),
      diagnosis: saved?.diagnosis || diagnosis, status: recovery ? "recovered" : "attention",
      ...(recovery && { recovery }),
    };
    if (handle) handles.set(handle, { owner, id: event.eventId, diagnosis: event.diagnosis, complete: Boolean(recovery) });
    contexts.get(win)(owner, event, Boolean(saved));
  } catch {
    // A diagnostic can never fail a user's operation.
  }
}
