import { formatHomeDate, isDateInHomeSeason } from "../home/home-season-dates.mjs";

const validDay = day => typeof day === "string" && /^\d{4}-\d\d-\d\d$/.test(day) &&
  Number.isFinite(Date.parse(day)) && new Date(day).toISOString().startsWith(day);

// Schedule is a prompt to confirm a milestone, never proof that a game was played.
export function elapsedMatches(events, season, today) {
  const matches = new Set();
  for (const event of events) {
    if (!event?.id || event.type !== "match" || !validDay(event.date) ||
        !isDateInHomeSeason(event.date, season) || event.date > today) continue;
    const status = String(event.status || event.state || "").trim().toLowerCase();
    if (event.deletedAt || event.archivedAt || event.cancelled ||
        ["cancelled", "canceled", "postponed", "deleted", "archived", "draft"].includes(status)) continue;
    if (event.date < today || ["played", "finished", "completed", "final"].includes(status)) matches.add(event.id);
  }
  return matches.size;
}

export function reviewRows(items, today, events) {
  const counts = new Map();
  const rows = [];
  for (const item of items) {
    if (!item?.id || !item.seasonId || !item.title || !/^[a-f0-9]{64}$/.test(item.receipt) ||
        !validDay(item.startsOn) || !validDay(item.endsOn) || item.startsOn > today) continue;
    let when;
    if (item.dueDate) {
      if (!validDay(item.dueDate) || item.dueDate > today || !isDateInHomeSeason(item.dueDate, item)) continue;
      when = item.dueDate === today ? "Due today" : "Due " + formatHomeDate(item.dueDate);
    } else {
      if (!Number.isSafeInteger(item.nextMatch) || item.nextMatch < 5 || item.nextMatch % 5) continue;
      if (!counts.has(item.seasonId)) counts.set(item.seasonId, elapsedMatches(events, item, today));
      if (counts.get(item.seasonId) < item.nextMatch) continue;
      when = `Has match ${item.nextMatch} been played?`;
    }
    // Neither the follow-up ID nor its due date belongs in the bell's history.
    rows.push({ type: "review", id: item.receipt, keywords: "", title: item.title,
      detail: "Season Review · Only you · " + when });
  }
  return rows;
}

// Only the individual occurrences have read receipts. A season shortcut stays
// available after those receipts sync, until the underlying work is settled.
function dueGroups(items, due, unread) {
  const remaining = new Set(due.map(row => row.id));
  const fresh = new Set(unread.filter(row => row.type === "review").map(row => row.id));
  const seasons = new Map();
  for (const item of items) {
    if (!remaining.delete(item?.receipt)) continue;
    if (!seasons.has(item.seasonId)) seasons.set(item.seasonId, { item, count: 0 });
    seasons.get(item.seasonId).count++;
  }
  return [...seasons.values()].sort((a, b) => b.item.startsOn.localeCompare(a.item.startsOn))
    .flatMap(({ item, count }) => {
      // A single new reminder already has its own direct link.
      if (count === 1 && fresh.has(item.receipt)) return [];
      const dates = seasons.size > 1 ? " · " + formatHomeDate(item.startsOn) + " – " + formatHomeDate(item.endsOn) : "";
      return [{ type: "review", id: item.receipt, title: "Season Review" + dates,
        detail: count + (count === 1 ? " follow-up due" : " follow-ups due") + " · Only you" }];
    });
}

// Keep private data only while the authenticated owner is on Home. The Home
// picker supplies the canonical team UUID even for legacy local team aliases.
export function bindSeasonReviewReminders({ win, scope, getAuthToken, getSafeWorkspaceId, open, api, owner, onChange }) {
  let current;
  let suspended = false;
  function context() {
    if (suspended) return;
    const account = owner();
    if (!account || api.getActive() !== "home") return;
    const access = scope();
    if (!access || access.actorId !== win.platformAuthStore?.getCurrentUser?.()?.id) return;
    const teamId = api.dashboard.getHomeTeamId(access.actorId);
    const today = api.dashboard.getTodayValue();
    if (!teamId || (access.teamId && teamId !== access.teamId) || !validDay(today)) return;
    return { ...access, teamId, today, signature: JSON.stringify([account, access.key, teamId, today]) };
  }
  function clear() {
    current?.controller.abort();
    current = null;
  }
  const live = state => state === current && state.signature === context()?.signature;
  async function load(state) {
    try {
      const token = await getAuthToken();
      if (!token || !live(state)) return;
      const response = await win.fetch("/api/season-review?reminders=1&today=" + state.today, {
        cache: "no-store", credentials: "omit", redirect: "error", headers: { Authorization: "Bearer " + token },
        signal: AbortSignal.any([state.controller.signal, AbortSignal.timeout(15000)]),
      });
      if (!response.ok || !live(state)) return;
      const data = await response.json();
      if (!live(state) || data?.ok !== true || data.actorId !== state.actorId || data.teamId !== state.teamId ||
          !data.clubId || !Array.isArray(data.reminders)) return;
      state.items = data.reminders;
      state.clubId = data.clubId;
    } catch { /* Regular notifications remain available if private access cannot be verified. */ }
    finally {
      if (current === state) {
        state.checking = false;
        onChange();
      }
    }
  }
  function rows() {
    const next = context();
    if (current?.signature !== next?.signature) {
      clear();
      if (next) {
        current = { ...next, controller: new AbortController(), checking: true, items: [] };
        void load(current);
      }
    }
    if (!current?.items.length) return [];
    const readSchedule = current.items.some(item => item?.nextMatch) && getSafeWorkspaceId("schedule") === "schedule";
    return reviewRows(current.items, current.today, readSchedule ? api.getSchedule()?.events || [] : []);
  }
  function refresh() {
    if (!current || current.checking) return;
    clear();
    onChange();
  }
  win.addEventListener("platform:user-change", clear);
  win.addEventListener("pagehide", () => {
    suspended = true;
    clear();
  });
  win.addEventListener("pageshow", event => {
    suspended = false;
    if (event.persisted) onChange();
  });
  win.addEventListener("online", refresh);
  win.addEventListener("focus", refresh);
  win.document.addEventListener("visibilitychange", () => {
    if (win.document.visibilityState === "visible") refresh();
  });
  return {
    rows,
    groups(due, unread) {
      return current && live(current) ? dueGroups(current.items, due, unread) : [];
    },
    checking: () => current?.checking,
    checkOnOpen() {
      if (!current?.checking) clear();
    },
    activate(receipt, overview = false) {
      if (!current || !live(current)) return;
      const item = current.items.find(entry => entry?.receipt === receipt);
      if (!item) return;
      const { id, seasonId, dueDate, nextMatch } = item;
      open(current.key, { id, seasonId, dueDate, nextMatch, teamId: current.teamId, clubId: current.clubId,
        ...(overview && { overview: true }) });
    },
  };
}
