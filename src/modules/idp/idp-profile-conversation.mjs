import { idpShareStatusScope } from "./idp-player-share-status.mjs";
import { canSharePlayerDevelopment } from "./idp-player-sharing.mjs";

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
  if (current?.scope !== scope || (current.stale && runtime.store.getState().ui.actionMode !== "conversation")) {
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
  const { notes, profileId, rowVersion } = result;
  return { notes, profileId, rowVersion, status: "ready" };
}

// Keep staff notes out of the dashboard, general profile payloads and persistent browser state.
export async function syncConversation(runtime, canEdit, { retry = false } = {}) {
  const scope = conversationScope(runtime, canEdit);
  const previous = runtime.profileConversation;
  const { selectedPlayerId, actionMode } = runtime.store.getState().ui;
  if (previous?.scope === scope && ((!retry && !previous.stale) || previous.request || actionMode === "conversation")) return;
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

export async function saveConversation(runtime, canEdit, data) {
  const current = getConversation(runtime, canEdit);
  const { selectedPlayerId, actionMode } = runtime.store.getState().ui;
  if (actionMode !== "conversation" || current?.status !== "ready") throw new Error("Reopen the player profile to continue.");
  const notes = String(data.get("notes") ?? "").trim();
  const conflict = "This profile changed. Copy your draft, then close and reopen the notes to review the latest version.";
  if (current.stale) throw new Error(conflict);
  if (!notes && !current.notes) throw new Error("Enter a conversation summary.");
  if (notes !== current.notes) {
    const { profileId, rowVersion } = current;
    try {
      const result = await runtime.api.saveProfileConversation(selectedPlayerId, { notes, profileId, rowVersion });
      if (getConversation(runtime, canEdit) !== current) return;
      Object.assign(current, savedNotes(result, selectedPlayerId));
    } catch (error) {
      if (getConversation(runtime, canEdit) !== current) return;
      if (error?.status === 409) {
        current.stale = true;
        throw new Error(conflict);
      }
      throw error;
    }
  }
  runtime.store.setState({ ui: { actionMode: "", message: notes ? "Conversation notes saved." : "Conversation notes cleared." } });
}
