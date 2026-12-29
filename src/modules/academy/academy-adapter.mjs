import { academyEntry, isGuest, readAcademy, validDate } from "./academy-state.mjs";
import { academyHours, academyYearHours, hoursLabel, isTimeRange, scheduleHours } from "./academy-hours.mjs";

const failure = message => ({ ok: false, message });
const success = (message = "") => ({ ok: true, message });

export function createAcademyAdapter(deps) {
  const { getState, getEvents, getToday, canEdit, canOpenSession, write, recordPlayerProfileChange } = deps;
  const read = () => {
    const state = getState(), events = getEvents();
    const model = readAcademy({ state, events, today: getToday(), canEdit: canEdit(), canOpenSession: canOpenSession() });
    model.scheduledHours = scheduleHours({ state, events, now: deps.now?.() }).windows;
    return model;
  };
  const reportHours = month => academyHours({ state: getState(), events: getEvents(), month, now: deps.now?.() });
  const reportYear = year => academyYearHours({ state: getState(), events: getEvents(), year, now: deps.now?.() });
  function guarded(action) {
    if (!canEdit()) return failure("Editing is unavailable. Check your team access and connection.");
    try {
      return action(getState());
    } catch (error) {
      return failure(error.message || "Could not save the Academy change.");
    }
  }

  function commit(state, next, message) {
    if (!canEdit() || getState() !== state) return failure("The roster changed. Review the current players and try again.");
    if (!write(next)) return failure("The Academy change could not be saved. Try again.");
    return success(message);
  }

  function addGuest(playerId) {
    return guarded(state => {
      const player = state.players.find(p => p.id === playerId && isGuest(p));
      const members = state.academy?.members || [];
      if (!player || members.some(m => m.playerId === playerId)) return failure("Choose a current training guest.");
      const member = { playerId, from: getToday(), days: {} };
      const next = { ...state, academy: { ...state.academy, members: [...members, member] } };
      recordPlayerProfileChange("academy-schedule", player, [], { state: next, summary: "Added to Academy" });
      return commit(state, next, "Added to Academy.");
    });
  }

  function update({ playerId, date, status, reason }) {
    return guarded(state => {
      const guest = state.players.find(p => p.id === playerId && isGuest(p));
      const member = state.academy?.members.find(m => m.playerId === playerId);
      if (!guest || !member || !validDate(date)) return failure("Check the player and date.");
      if (status === "scheduled" && !read().days[date]?.training) return failure("Choose a training day from Schedule.");
      const entry = academyEntry(status, reason);
      const previous = member.days[date];
      if (previous?.status === entry.status && previous.reason === entry.reason) return success();
      const updated = { ...member, from: date < member.from ? date : member.from, days: { ...member.days, [date]: entry } };
      const members = state.academy.members.map(m => m === member ? updated : m);
      const next = { ...state, academy: { ...state.academy, members } };
      recordPlayerProfileChange("academy-schedule", guest, [
        { field: "Academy " + date, from: previous?.status || "unknown", to: status },
      ], { state: next, summary: "Training on " + date + " · " + status });
      return commit(state, next, "");
    });
  }

  function setHours({ playerId, date, value, previous, include = [] }) {
    return guarded(state => {
      if (!validDate(date) || !read().days[date]?.training || state.academyRestricted) return failure("Check the training date.");
      if (value !== null && !value?.absent && !isTimeRange(value)) {
        return failure("Enter arrival and departure on the same day. Departure must be later.");
      }
      const hours = value === null ? null : value.absent ? { absent: true } : { start: value.start, end: value.end };
      const active = new Map(state.players.filter(isGuest).map(p => [p.id, p]));
      const targets = new Set([playerId, ...include]);
      if (include.length && !isTimeRange(hours)) return failure("Only attendance times can be applied to other players.");
      const report = reportHours(date.slice(0, 7));
      for (const id of targets) {
        const day = report.rows.find(p => p.id === id)?.days.find(d => d.date === date);
        if (!active.has(id) || !day || (id !== playerId && (!day.missing || day.manual)) ||
            (id === playerId && hoursLabel(day.manual) !== hoursLabel(previous))) {
          return failure("Attendance changed. Reopen this day to review the latest times.");
        }
      }
      const members = state.academy.members.map(member => {
        if (!targets.has(member.playerId)) return member;
        const entry = { ...member.days[date] };
        if (hours) entry.hours = hours;
        else delete entry.hours;
        return { ...member, days: { ...member.days, [date]: entry } };
      });
      const next = { ...state, academy: { ...state.academy, members } };
      for (const id of targets) {
        recordPlayerProfileChange("academy-schedule", active.get(id), [
          { field: "Hours " + date, from: hoursLabel(id === playerId ? previous : null), to: hoursLabel(hours) },
        ], { state: next, summary: "Hours · " + date });
      }
      return commit(state, next, "Hours updated.");
    });
  }

  return { read, update, addGuest, setHours, reportHours, reportYear, openSession(date) {
    if (canOpenSession() && validDate(date) && read().days[date]?.training) deps.openSession(date);
  } };
}
