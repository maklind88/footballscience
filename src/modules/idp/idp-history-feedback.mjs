import { idpShareStatusScope } from "./idp-player-share-status.mjs";
import { canSharePlayerDevelopment } from "./idp-player-sharing.mjs";

const playerFeedbackDay = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit", timeZone: "America/New_York",
});

export function historyDay(submitted) {
  const parts = Object.fromEntries(playerFeedbackDay.formatToParts(submitted).map(({ type, value }) => [type, value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function feedbackScope(runtime, canEdit) {
  const { ui, playerDetail } = runtime.store.getState();
  const activeProfile = ui.profileView === "development"
    && String(playerDetail?.profile?.status || "").trim().toLowerCase() !== "none";
  if ((!activeProfile && ui.profileView !== "history")
    || !canEdit(runtime.context) || !canSharePlayerDevelopment(runtime.context)) return "";
  return idpShareStatusScope(runtime);
}

export function getIdpPlayerFeedback(runtime, canEdit) {
  const scope = feedbackScope(runtime, canEdit);
  if (!scope) return null;
  return runtime.playerFeedback?.scope === scope
    ? runtime.playerFeedback
    : { entries: [], status: "loading" };
}

export async function syncIdpPlayerFeedback(runtime, canEdit, { refresh = false } = {}) {
  const scope = feedbackScope(runtime, canEdit);
  const previous = runtime.playerFeedback;
  if (!scope) {
    previous?.request?.abort();
    runtime.playerFeedback = null;
    return;
  }
  const cached = previous?.scope === scope ? previous : null;
  if (cached && (!refresh || cached.request)) return;
  previous?.request?.abort();
  const request = new AbortController();
  const snapshot = {
    scope, request, entries: cached?.entries || [], status: cached?.status || "loading",
  };
  runtime.playerFeedback = snapshot;
  const playerId = runtime.store.getState().ui.selectedPlayerId;
  const isCurrent = () => runtime.playerFeedback === snapshot && feedbackScope(runtime, canEdit) === scope;
  try {
    const { feedback } = await runtime.api.loadStaffPlayerFeedback(playerId, request.signal);
    if (!Array.isArray(feedback)) throw new Error("Player feedback is unavailable.");
    snapshot.entries = feedback;
    snapshot.status = "ready";
  } catch (error) {
    if (error?.status === 401 || error?.status === 403) snapshot.entries = [];
    snapshot.status = "unavailable";
  } finally {
    snapshot.request = null;
    if (isCurrent()) runtime.paint(runtime);
  }
}

export function historyFeedbackRows(entries = []) {
  const rows = new Map();
  for (const entry of entries) {
    if (!entry?.id || typeof entry.message !== "string" || !entry.message
      || typeof entry.createdAt !== "string" || rows.has(entry.id)) continue;
    const submitted = new Date(entry.createdAt);
    if (!Number.isFinite(submitted.getTime())) continue;
    const day = historyDay(submitted);
    rows.set(entry.id, { feedback: entry, day, sortDate: `${day}T${submitted.toISOString()}` });
  }
  return [...rows.values()];
}
