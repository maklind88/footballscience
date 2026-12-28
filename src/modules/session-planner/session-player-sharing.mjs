import { isTeamTraining } from "../periodization/periodization-plan-check.mjs";

const teamAudiences = new Set(["", "team", "public"]);
const activeStates = new Set(["", "active", "scheduled", "published", "confirmed", "completed"]);
const emptyTitles = new Set(["", "new exercise", "new warm up", "empty block", "not set", "untitled exercise"]);
// The imported calendar also uses "training" for non-session days and compound entries.
const otherTraining = /\b(lift|gym|idp|window|party)\b|pool\s*party|^off(?: day)?$|\btraining\s*[x×]\s*[2-9]\b/i;

function validActivityId(id) {
  return typeof id === "string" && id.length > 0 && id.length <= 180 && id === id.trim()
    && !/[\u0000-\u001f\u007f]/.test(id);
}

export function teamEvent(event) {
  if (!event || typeof event !== "object" || Array.isArray(event)) return false;
  const { visibility = "", status = "" } = event;
  return typeof visibility === "string" && teamAudiences.has(visibility.trim().toLowerCase())
    && typeof status === "string" && activeStates.has(status.trim().toLowerCase())
    && !(event.archivedAt || event.deletedAt || event.cancelledAt || event.canceledAt || event.cancelled
      || event.canceled || event.archived || event.deleted || event.hidden || event.private || event.draft)
    && !(event.staffOnly || event.playerId || event.playerIds || event.externalId)
    && event.visibleToPlayers !== false
    && (event.teamId === undefined || event.teamId === "team-north-carolina-courage")
    && (event.organizationId === undefined || event.organizationId === "football-science-live");
}

// Team plans are keyed by date. Never guess which training owns a plan on a double-session day.
export function eligiblePlayerPlanEvent(events, date) {
  if (!Array.isArray(events) || typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const day = events.filter(event => event?.date === date && teamEvent(event));
  if (day.some(event => event.type === "off")) return null;
  const training = day.filter(event => typeof event.title === "string" && event.title.trim()
    && isTeamTraining(event) && !otherTraining.test(event.title.trim()));
  if (training.length !== 1 || !validActivityId(training[0].id)) return null;
  return events.filter(event => event?.id === training[0].id).length === 1 ? training[0] : null;
}

export function playerPlanBlockTitle(block) {
  const title = typeof block?.title === "string" ? block.title.trim() : "";
  if (!teamEvent(block) || emptyTitles.has(title.toLowerCase()) || title.length > 160
    || /[\x00-\x1f\x7f]|https?:\/\//i.test(title)) return "";
  return title;
}

export function hasShareableExercises(session) {
  return teamEvent(session) && Array.isArray(session.blocks) && session.blocks.length <= 40
    && session.blocks.some(playerPlanBlockTitle);
}

// v2 allowed Team text. Only a new switch-on can extend consent to the GK plan.
export const playerPlanFieldsVersion = 3;

export function canShareTeamText(session) {
  return session?.playerPlanFieldsVersion === 2 || session?.playerPlanFieldsVersion === playerPlanFieldsVersion;
}

export function goalkeeperExercises(session) {
  const plan = session?.goalkeeperPlan;
  if (!teamEvent(plan) || !Array.isArray(plan.blocks) || plan.blocks.length > 40) return [];
  return plan.blocks.filter(block => {
    const title = playerPlanBlockTitle(block);
    return title && title.toLowerCase() !== "new gk exercise";
  });
}

export function playerPlanShareFields(session, date) {
  return session?.date && session.date === date && session.blocks?.length && session.shareWithPlayers === true
    && validActivityId(session.sharedActivityId)
    ? { shareWithPlayers: true, sharedActivityId: session.sharedActivityId,
      ...(canShareTeamText(session) && { playerPlanFieldsVersion: session.playerPlanFieldsVersion }) }
    : {};
}

export function privateSession({ shareWithPlayers, sharedActivityId, playerPlanFieldsVersion: version, ...session }) {
  return session;
}

// Project only the consent change over the saved Team session; do not rewrite boards,
// normalize unrelated dates or copy a different session's consent into this one.
export function projectPlayerSharingWrite(stored, state, { date, activityId }) {
  const saved = stored?.sessions?.[date];
  const current = state?.sessions?.[date];
  if (!date || date !== state?.selectedDate || saved?.date !== date || current?.date !== date
    || (saved.id || `session-${date}`) !== current.id
    || playerPlanShareFields(saved, date).sharedActivityId !== current.sharedActivityId
    || (activityId !== null && (!validActivityId(activityId) || !hasShareableExercises(saved) || !hasShareableExercises(current)))) {
    throw new Error("Training changed. Check the session before sharing.");
  }
  const session = privateSession(saved);
  if (activityId !== null) Object.assign(session, { shareWithPlayers: true, sharedActivityId: activityId, playerPlanFieldsVersion });
  return { ...stored, selectedDate: date, sessions: { ...stored.sessions, [date]: session } };
}

export function applySharingToView(state, projected) {
  const date = state.selectedDate;
  const session = { ...privateSession(state.sessions[date]), ...playerPlanShareFields(projected.sessions[date], date) };
  return { ...state, sessions: { ...state.sessions, [date]: session } };
}
