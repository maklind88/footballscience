import { prepareAcademyRoster } from "../squad/squad-academy-roster.mjs";
import { academyEntry, isGuest, readAcademy, validDate } from "./academy-state.mjs";
import { planAcademyImport } from "./academy-import.mjs";

const failure = message => ({ ok: false, message });
const success = (message = "") => ({ ok: true, message });

export function createAcademyAdapter(deps) {
  const { getState, getEvents, getToday, canEdit, canOpenSession, write, recordPlayerProfileChange } = deps;
  let preview = "";
  const read = () => readAcademy({
    state: getState(), events: getEvents(), today: getToday(), canEdit: canEdit(), canOpenSession: canOpenSession(),
  });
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

  function apply(state, { rows, first, calendar = {} }) {
    const { next, resolved } = prepareAcademyRoster(state, rows, deps);
    const members = [...(state.academy?.members || [])];
    for (const row of resolved) {
      const index = members.findIndex(m => m.playerId === row.playerId);
      const existing = members[index];
      if (existing && !Object.keys(row.days).length) continue;
      const member = {
        playerId: row.playerId,
        from: existing?.from && existing.from < first ? existing.from : first,
        days: { ...existing?.days, ...row.days },
      };
      if (existing) members[index] = member;
      else members.push(member);
      const player = next.players.find(p => p.id === row.playerId);
      recordPlayerProfileChange("academy-schedule", player, [], {
        state: next, summary: !existing ? "Added to Academy" : "Updated Academy training schedule",
      });
    }
    next.academy = { members, calendar: { ...calendar, ...state.academy?.calendar } };
    if (JSON.stringify(next.academy) === JSON.stringify(state.academy)) return success("The schedule is already up to date.");
    return commit(state, next, rows.length === 1 ? "Academy updated." : "Imported " + rows.length + " players.");
  }

  function importSchedule(text, confirm = false) {
    return guarded(state => {
      const plan = planAcademyImport(text, state, read().days);
      const signature = JSON.stringify([deps.getScope(), plan]);
      if (!confirm) {
        preview = signature;
        return success(plan.message);
      }
      if (signature !== preview) return failure("The roster or schedule changed. Preview the import again.");
      preview = "";
      return { ...apply(state, plan), initialDate: plan.first };
    });
  }

  function addGuest(playerId) {
    return guarded(state => {
      if (!read().guests.some(p => p.id === playerId)) return failure("Choose a current training guest.");
      return apply(state, { first: getToday(), rows: [{ playerId, days: {} }] });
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

  return { read, update, addGuest, importSchedule, openSession(date) {
    if (canOpenSession() && validDate(date) && read().days[date]?.training) deps.openSession(date);
  } };
}
