import { academyEntry, isGuest, readAcademy, validDate } from "./academy-state.mjs";

const failure = message => ({ ok: false, message });
const success = (message = "") => ({ ok: true, message });

export function createAcademyAdapter(deps) {
  const { getState, getEvents, getToday, canEdit, canOpenSession, write, recordPlayerProfileChange } = deps;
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

  function addGuest(playerId) {
    return guarded(state => {
      const player = state.players.find(p => p.id === playerId && isGuest(p));
      const members = state.academy?.members || [];
      if (!player || members.some(m => m.playerId === playerId)) return failure("Choose a current training guest.");
      const member = { playerId, from: getToday(), days: {} };
      const next = { ...state, academy: { members: [...members, member] } };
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
      const next = { ...state, academy: { members } };
      recordPlayerProfileChange("academy-schedule", guest, [
        { field: "Academy " + date, from: previous?.status || "unknown", to: status },
      ], { state: next, summary: "Training on " + date + " · " + status });
      return commit(state, next, "");
    });
  }

  return { read, update, addGuest, openSession(date) {
    if (canOpenSession() && validDate(date) && read().days[date]?.training) deps.openSession(date);
  } };
}
