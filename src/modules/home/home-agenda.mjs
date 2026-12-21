const refreshMs = 5 * 60 * 1000;
const audiences = new Set(["TEAM", "STAFF", "ORG"]);
const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function projectAgenda(result, date) {
  if (result?.ok !== true || result.enabled !== true || result.date !== date
    || !Array.isArray(result.entries) || typeof result.timeZone !== "string") {
    throw new Error("Invalid day agenda");
  }
  // Check the provider's zone before the timeline uses it for the current time.
  new Intl.DateTimeFormat("en-GB", { timeZone: result.timeZone });
  const entries = [];
  for (const entry of result.entries) {
    if (!audiences.has(entry?.audience) || typeof entry.title !== "string") continue;
    const { start, end, audience } = entry;
    const title = entry.title.trim();
    const allDay = start === null && end === null;
    const timed = typeof start === "string" && clock.test(start)
      && typeof end === "string" && (clock.test(end) || end === "24:00");
    const location = typeof entry.location === "string" ? entry.location.trim() : "";
    if (title && (allDay || timed)) entries.push({ title, start, end, audience, ...(location && { location }) });
  }
  return { date, entries, timeZone: result.timeZone };
}

export function createHomeAgenda({ win, getAuthToken, getCurrentUser, canAccessSchedule, onChange }) {
  let active = null;

  // Membership is checked by the server. This key only discards stale results.
  function owner() {
    const user = getCurrentUser?.();
    if (!user?.id || win?.document?.hidden || !canAccessSchedule?.()) return "";
    return JSON.stringify([user.id, user.teamId, user.organizationId, user.role]);
  }

  function clear() {
    if (!active) return;
    const previous = active;
    active = null;
    win.clearTimeout(previous.timer);
    win.clearTimeout(previous.expiry);
    previous.signature = undefined;
    previous.controller.abort();
  }

  function current(day) {
    if (day !== active) return false;
    if (day.owner === owner()) return true;
    clear();
    onChange(null);
    return false;
  }

  function notify(day, value) {
    if (!current(day)) return;
    const signature = JSON.stringify(value);
    if (day.signature === signature) return;
    day.signature = signature;
    onChange(value);
  }

  async function load(day) {
    const { date, controller } = day;
    const token = await getAuthToken();
    if (!current(day) || !token) return null;
    const started = Date.now();
    const response = await win.fetch("/api/schedule-agenda?date=" + encodeURIComponent(date), {
      headers: { Authorization: "Bearer " + token },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    });
    if (!current(day) || response.status === 401 || response.status === 403) return null;
    if (!response.ok) throw new Error("Day agenda unavailable");
    const result = await response.json();
    if (!current(day)) return null;
    // Only the server can confirm that this team has no connected calendar.
    if (result?.ok === true && result.enabled === false) return { date, enabled: false };
    const agenda = projectAgenda(result, date);
    if (result.remainingMs !== undefined) {
      const remaining = result.remainingMs - (Date.now() - started);
      if (!Number.isFinite(result.remainingMs) || remaining <= 0) throw new Error("Expired day agenda");
      win.clearTimeout(day.expiry);
      day.expiry = win.setTimeout(() => notify(day, { date, unavailable: true }), remaining);
    } else {
      win.clearTimeout(day.expiry);
    }
    return agenda;
  }

  async function refresh(day) {
    if (!current(day)) return;
    const value = await load(day).catch(() => ({ date: day.date, unavailable: true }));
    if (!current(day)) return;
    const stop = value === null || value.enabled === false;
    if (stop || value.unavailable) win.clearTimeout(day.expiry);
    if (!stop) day.timer = win.setTimeout(() => refresh(day), refreshMs);
    notify(day, value);
  }

  function sync(date) {
    if (!win?.fetch || !win.setTimeout || !win.clearTimeout || !getAuthToken || !/^20\d\d-\d\d-\d\d$/.test(date)) {
      return clear();
    }
    const key = owner();
    if (active?.owner === key && active.date === date) return;
    clear();
    if (!key) return;
    active = { date, owner: key, controller: new AbortController() };
    return refresh(active);
  }

  return { sync, clear };
}
