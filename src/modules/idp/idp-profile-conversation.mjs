import { idpShareStatusScope } from "./idp-player-share-status.mjs";
import { canSharePlayerDevelopment } from "./idp-player-sharing.mjs";
import { meetingValues } from "./idp-profile-meeting.mjs";

const isEditing = (mode) => mode === "conversation" || mode === "profile-meeting";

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

function savedNotes(result, playerId) {
  if (!result?.ok || result.playerId !== playerId || typeof result.notes !== "string"
    || typeof result.profileId !== "string" || !Number.isInteger(result.rowVersion)
    || (result.profileId ? result.rowVersion < 1 : result.rowVersion !== 0)) {
    throw new Error("Could not verify conversation notes.");
  }
  const { notes, profileId, rowVersion, meetings = [] } = result;
  if (!Array.isArray(meetings) || meetings.some((m) => !m?.playerStep || !m?.coachStep)) {
    throw new Error("Could not verify conversation history.");
  }
  return { notes, profileId, rowVersion, meetings, status: "ready" };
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
    Object.assign(snapshot, savedNotes(result, selectedPlayerId));
  } catch (error) {
    snapshot.status = [401, 403].includes(error?.status) ? "forbidden" : "unavailable";
  } finally {
    snapshot.request = null;
    if (runtime.profileConversation === snapshot && scope === conversationScope(runtime, canEdit)) runtime.paint(runtime);
  }
}

export async function saveConversation(runtime, canEdit, data, { meeting = false } = {}) {
  const current = getConversation(runtime, canEdit);
  const { selectedPlayerId, actionMode } = runtime.store.getState().ui;
  if (actionMode !== (meeting ? "profile-meeting" : "conversation") || current?.status !== "ready") {
    throw new Error("Reopen the player profile to continue.");
  }
  const notes = String(data.get("notes") ?? "").trim();
  const conflict = "This profile changed. Copy your draft, then close this dialog to load the latest version.";
  if (current.stale) throw new Error(conflict);
  if (!meeting && !notes && !current.notes) throw new Error("Enter a conversation summary.");
  if (meeting || notes !== current.notes) {
    const { profileId, rowVersion } = current;
    const edit = meeting ? { meeting: meetingValues(data) } : { notes };
    try {
      const result = await runtime.api.saveProfileConversation(selectedPlayerId, { ...edit, profileId, rowVersion });
      if (getConversation(runtime, canEdit) !== current) return;
      const saved = savedNotes(result, selectedPlayerId);
      if (saved.rowVersion !== rowVersion + 1 || (profileId && profileId !== saved.profileId)
        || (meeting && saved.meetings.length !== current.meetings.length + 1)) {
        throw new Error("Could not verify the saved profile. Check the profile before trying again.");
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
  const message = meeting ? "Conversation saved for coaching staff." : notes ? "Conversation notes saved." : "Conversation notes cleared.";
  runtime.store.setState({ ui: { actionMode: "", message } });
}
