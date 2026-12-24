import { rosterLookup } from "./sessionPlannerImport.js";
import { isMatch, trainingDate } from "./trainingSession.js";

export function plannedLineupForVideo(state, context) {
  const date = trainingDate(state);
  if (!state.canEdit || !isMatch(state) || !date || !context?.getStartingXi) return null;
  const match = state.match;
  const eventId = String(match.schedule_event_id || match.scheduleEventId ||
    match.metadata?.scheduleEventId || match.metadata?.schedule_event_id || "").trim();
  try {
    const ids = context.getStartingXi(date, eventId);
    if (!ids?.length || ids.length > 11) return null;
    const resolve = rosterLookup(state.players, context.getPlayerProfilesState?.()?.players || []);
    const starters = new Set(ids.map(resolve));
    if (starters.size !== ids.length || [...starters].some(id => !id)) return null;
    return {
      videoId: state.video.id, matchId: match.id, date,
      groups: [...starters].map(playerId => ({ playerId, bib: "Starting XI" })),
    };
  } catch {
    // A missing presentation must not prevent manual coding.
    return null;
  }
}
