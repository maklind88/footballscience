import { idpShareStatusScope } from "./idp-player-share-status.mjs";
import { canSharePlayerDevelopment } from "./idp-player-sharing.mjs";
import { meetingValues } from "./idp-profile-meeting.mjs";
import { followUpValues } from "./idp-follow-up-form.mjs";
import { matchesFollowUp, validConversationDate, validFollowUp } from "./idp-conversation-plan.mjs";
import { positionRatingFromForm, validPositionRatings } from "./idp-position-ratings.mjs";

const isEditing = (mode) => ["conversation", "profile-meeting", "position-rating"].includes(mode);

function conversationScope(runtime, canEdit) {
  const { ui, playerDetail } = runtime.store.getState();
  const user = runtime.context.currentUser;
  if (ui.profileView !== "player-profile" || !canEdit(runtime.context)
    || !canSharePlayerDevelopment(runtime.context) || user?.playerOnly
    || (user?.status && user.status !== "active")
    || ["none", "archived"].includes(playerDetail?.profile?.status)) return "";
  return idpShareStatusScope(runtime);
}

export function getConversation(runtime, canEdit) {
  const scope = conversationScope(runtime, canEdit);
  if (!scope) return null;
  const current = runtime.profileConversation;
  if (current?.scope !== scope || (current.stale && !isEditing(runtime.store.getState().ui.actionMode))) {
    return { status: "loading" };
  }
  return current;
}

function savedProfile(result, playerId) {
  if (!result?.ok || result.playerId !== playerId || typeof result.notes !== "string"
    || typeof result.profileId !== "string" || !Number.isInteger(result.rowVersion)
    || (result.profileId ? result.rowVersion < 1 : result.rowVersion !== 0)) {
    throw new Error("Could not verify conversation notes.");
  }
  const { notes, profileId, rowVersion, meetings = [], positionRatings = {} } = result;
  if (!Array.isArray(meetings) || meetings.some((m) => !m?.playerStep || !m?.coachStep ||
    typeof m.createdAt !== "string" || !Number.isFinite(Date.parse(m.createdAt)))) {
    throw new Error("Could not verify conversation history.");
  }
  const { followUps = [], nextConversationDate = "" } = result;
  if (!Array.isArray(followUps) || !followUps.every(validFollowUp)
    || (nextConversationDate !== "" && !validConversationDate(nextConversationDate))
    || ((followUps.length || nextConversationDate) && !meetings.length)) {
    throw new Error("Could not verify the follow-up history.");
  }
  if (!validPositionRatings(positionRatings)) throw new Error("Could not verify position ratings.");
  return { notes, profileId, rowVersion, meetings, followUps, nextConversationDate, positionRatings, status: "ready" };
}

// Keep staff notes out of the dashboard, general profile payloads and persistent browser state.
export async function syncConversation(runtime, canEdit, { retry = false } = {}) {
  const scope = conversationScope(runtime, canEdit);
  const previous = runtime.profileConversation;
  const { selectedPlayerId, actionMode } = runtime.store.getState().ui;
  if (previous?.scope === scope && ((!retry && !previous.stale) || previous.request || isEditing(actionMode))) return;
  previous?.request?.abort();
  runtime.profileConversation = null;
  if (!scope) return;
  const request = new AbortController();
  const snapshot = { scope, request, status: "loading" };
  runtime.profileConversation = snapshot;
  if (retry) runtime.paint(runtime);
  try {
    const result = await runtime.api.loadProfileConversation(selectedPlayerId, request.signal);
    Object.assign(snapshot, savedProfile(result, selectedPlayerId));
  } catch (error) {
    snapshot.status = [401, 403].includes(error?.status) ? "forbidden" : "unavailable";
  } finally {
    snapshot.request = null;
    if (runtime.profileConversation === snapshot && scope === conversationScope(runtime, canEdit)) runtime.paint(runtime);
  }
}

function profileEdit(data, { actionMode, actionDefault, selectedPlayerId }, current) {
  if (actionMode === "position-rating") {
    const entry = positionRatingFromForm(data, actionDefault, selectedPlayerId);
    if ((current.positionRatings[entry.role] ?? null) === entry.rating) return null;
    return { positionRating: entry };
  }
  if (actionMode === "profile-meeting") {
    if (current.meetings.length && actionDefault === "date") {
      const nextConversationDate = data.get("nextConversationDate");
      if (!validConversationDate(nextConversationDate)) throw new Error("Choose a date for the next conversation.");
      return nextConversationDate === current.nextConversationDate ? null : { nextConversationDate };
    }
    if (current.meetings.length && !actionDefault) return { followUp: followUpValues(data) };
    return { meeting: meetingValues(data) };
  }
  if (!data.has("notes")) throw new Error("Reopen the notes to continue.");
  const notes = String(data.get("notes")).trim();
  if (!notes && !current.notes) throw new Error("Enter a conversation summary.");
  return notes === current.notes ? null : { notes };
}

function savedMessage(edit) {
  if (edit.positionRating) {
    const { role, rating } = edit.positionRating;
    return rating ? `Rating saved for ${role}.` : `Rating removed for ${role}.`;
  }
  if (edit.followUp) return "Follow-up saved for coaching staff.";
  if (edit.nextConversationDate) return "Next conversation date saved.";
  if (edit.meeting) return "Conversation saved for coaching staff.";
  return edit.notes ? "Conversation notes saved." : "Conversation notes cleared.";
}

function matchesRatings(before, after, change) {
  const expected = { ...before };
  if (change?.rating === null) delete expected[change.role];
  else if (change) expected[change.role] = change.rating;
  return Object.keys(expected).length === Object.keys(after).length
    && Object.entries(expected).every(([role, score]) => after[role] === score);
}

export async function saveConversation(runtime, canEdit, data, mode) {
  const current = getConversation(runtime, canEdit);
  const { ui } = runtime.store.getState();
  if (!isEditing(mode) || ui.actionMode !== mode || current?.status !== "ready") {
    throw new Error("Reopen the player profile to continue.");
  }
  const conflict = mode === "position-rating"
    ? "This profile changed. Close this dialog to load the latest ratings, then try again."
    : "This profile changed. Copy your draft, then close this dialog to load the latest version.";
  if (current.stale) throw new Error(conflict);
  const edit = profileEdit(data, ui, current);
  if (edit) {
    const { profileId, rowVersion } = current;
    try {
      const result = await runtime.api.saveProfileConversation(ui.selectedPlayerId, { ...edit, profileId, rowVersion });
      if (getConversation(runtime, canEdit) !== current) return;
      const saved = savedProfile(result, ui.selectedPlayerId);
      if (saved.rowVersion !== rowVersion + 1 || (profileId && profileId !== saved.profileId)
        || !matchesRatings(current.positionRatings, saved.positionRatings, edit.positionRating)
        || saved.meetings.length !== current.meetings.length + Number(!!edit.meeting)
        || saved.notes !== (edit.notes ?? current.notes) || !matchesFollowUp(current, saved, edit)) {
        current.stale = true;
        throw new Error("Could not verify the saved profile. Close this dialog and check the latest version.");
      }
      Object.assign(current, saved);
    } catch (error) {
      if (getConversation(runtime, canEdit) !== current) return;
      if (error?.status === 409) {
        current.stale = true;
        throw new Error(conflict);
      }
      throw error;
    }
  }
  runtime.store.setState({ ui: { actionMode: "", actionDefault: "", message: edit ? savedMessage(edit) : "" } });
}
