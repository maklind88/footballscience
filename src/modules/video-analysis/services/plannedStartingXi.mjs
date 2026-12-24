import { resolveGameplanPresentationLineup } from "../../gameplan/gameplan-presentation-adapter.mjs";
import { createArchivedPlayerVisibility } from "../../squad/archived-player-visibility.mjs";

// Same fixture and deck rules as Home, including technical meetings and the day before kick-off.
export function resolvePlannedStartingXi({ date, eventId, schedule, presentationState, profiles }) {
  const scheduleMatches = (schedule?.events || []).filter(event => event.type === "match" && event.date);
  const candidates = scheduleMatches.filter(event => event.date === date && (!eventId || String(event.id) === eventId));
  if (candidates.length !== 1 || !candidates[0].id) return [];
  const lineup = resolveGameplanPresentationLineup({
    presentationState, scheduleMatches, plan: { matchEventId: candidates[0].id, date, lineup: {} },
    players: profiles?.players || [], isArchivedPlayer: createArchivedPlayerVisibility(profiles),
  });
  return lineup.hasStartingXi ? lineup.startingPlayerIds : [];
}
