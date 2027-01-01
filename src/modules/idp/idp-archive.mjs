import { idpShareStatusScope } from "./idp-player-share-status.mjs";
import { isInactiveIdpProfile } from "./idp-view-helpers.mjs";
import { focusLevels, availableFocusLevels } from "./domain/idp-focus-selection.mjs";

function historyScope(runtime) {
  const { ui, playerDetail } = runtime.store.getState();
  const actor = runtime.context.currentUser;
  if (ui.profileView !== "history" || playerDetail?.pending || !actor || actor.playerOnly
    || (actor.status && actor.status !== "active")) return "";
  return idpShareStatusScope(runtime);
}

export function syncArchive(runtime, refresh = false) {
  const scope = historyScope(runtime);
  const previous = runtime.archive;
  const detail = runtime.store.getState().playerDetail;
  if (!scope) {
    previous?.request?.abort();
    runtime.archive = null;
    return null;
  }
  const cached = previous?.scope === scope ? previous : null;
  if (cached && !refresh && (cached.detail === detail || cached.busy)) return cached;
  previous?.request?.abort();
  const request = new AbortController();
  const state = {
    scope, detail, request, items: [], events: [], status: "loading",
    view: cached?.view || "timeline", filter: cached?.filter || "all",
    notice: cached?.notice || "", error: cached?.error || "",
  };
  runtime.archive = state;
  const playerId = detail.profile.playerId;
  const current = () => runtime.archive === state && historyScope(runtime) === scope;
  runtime.api.loadArchive(playerId, request.signal).then(data => {
    if (!current()) return;
    if (!data.ok || data.playerId !== playerId || !Array.isArray(data.items) || !Array.isArray(data.events)) {
      throw new Error("Unexpected archive response");
    }
    Object.assign(state, {
      items: data.items, events: data.events, status: "ready",
      canReactivate: data.canReactivate === true,
      canDelete: data.canDelete === true && ["club-admin", "admin"].includes(runtime.context.currentUser.role),
    });
  }).catch(() => {
    if (current()) state.status = "unavailable";
  }).finally(() => {
    if (current()) runtime.paint(runtime);
  });
  return state;
}

function confirmation(item, removing, playerName) {
  if (removing) return {
    title: `Delete archived ${item.kind}?`,
    message: `Remove “${item.title}” from ${playerName || "this player"}’s History? You won’t be able to reactivate this ${item.kind}. Linked records will be kept.`,
    confirmLabel: "Delete " + item.kind, tone: "danger",
  };
  const destination = item.kind === "focus" ? focusLevels[item.focusLevel] : item.kind === "goal" ? "Goals" : "Player Board";
  return {
    title: "Reactivate " + item.kind + "?",
    message: `Return “${item.title}” to ${destination} with its history and links? Previously shared content may become visible to the player again.`
      + (item.kind === "goal" ? " You may need to share the goal again for player reporting." : ""),
    confirmLabel: "Reactivate", tone: "default",
  };
}

function allowChange(runtime, state, item, removing, canEdit) {
  const { playerDetail } = runtime.store.getState();
  if (runtime.archive !== state || historyScope(runtime) !== state.scope || !canEdit(runtime.context)
    || isInactiveIdpProfile(playerDetail.profile) || state.view !== "archive" || state.status !== "ready") return false;
  if (removing) return state.canDelete && ["focus", "goal", "exercise"].includes(item.kind);
  return state.canReactivate && (item.kind !== "focus" || availableFocusLevels(playerDetail).includes(item.focusLevel));
}

// A retained editing session must see the restored item without losing unsaved drawings.
function syncDraft(runtime, playerId, item) {
  const draft = runtime.idpPlayerBoardDraftDetail;
  const detail = runtime.store.getState().playerDetail;
  if (draft?.profile?.playerId !== playerId || detail?.profile?.playerId !== playerId) return;
  const key = { focus: "focuses", goal: "goals", exercise: "interventions" }[item.kind];
  const restored = detail[key]?.find(row => row.id === item.id);
  if (restored) runtime.idpPlayerBoardDraftDetail = {
    ...draft, [key]: [restored, ...(draft[key] || []).filter(row => row.id !== item.id)],
  };
}

async function change(runtime, state, item, operation, canEdit, confirm) {
  const removing = operation === "delete";
  if (!allowChange(runtime, state, item, removing, canEdit)) return;
  if (!await confirm(confirmation(item, removing, state.detail.profile.playerName))) return;
  if (state.busy || !allowChange(runtime, state, item, removing, canEdit)) return;
  const { kind, id, rowVersion } = item;
  const playerId = state.detail.profile.playerId;
  state.busy = true;
  state.error = state.notice = "";
  runtime.paint(runtime);
  const current = () => runtime.archive === state && historyScope(runtime) === state.scope;
  let saved = false;
  try {
    const result = await runtime.api.changeArchive(playerId, { kind, id, rowVersion, operation });
    if (!result.ok || result.playerId !== playerId || result.id !== id || result.kind !== kind
      || result.operation !== operation) throw new Error("Check History before trying again.");
    saved = true;
    if (current()) {
      state.notice = removing ? `${kind[0].toUpperCase() + kind.slice(1)} deleted.` : "Reactivated “" + item.title + "”.";
      if (result.auditPending) state.error = "History was saved, but the secondary audit log could not be confirmed.";
    }
    if (idpShareStatusScope(runtime) !== state.scope) return;
    const refreshed = await runtime.actions.refreshSelectedPlayer();
    if (!refreshed) throw new Error();
    if (!removing) syncDraft(runtime, playerId, item);
  } catch (error) {
    if (!current()) return;
    state.error = saved ? "Change saved. Reload the player to refresh the active view."
      : error.status === 409 ? error.message : "Could not confirm the change. Check History before trying again.";
  } finally {
    if (current()) {
      state.busy = false;
      syncArchive(runtime, true);
      runtime.paint(runtime);
    }
  }
}

export function setHistoryFilter(runtime, value) {
  const state = runtime?.archive;
  if (!state || state.busy || state.scope !== historyScope(runtime)) return;
  state.notice = state.error = "";
  state.filter = value;
  runtime.paint(runtime);
}

export function handleArchiveClick(event, runtime, canEdit, confirm) {
  const button = event.target?.closest?.("[data-idp-history]");
  const state = runtime?.archive;
  if (!button || !state || state.scope !== historyScope(runtime)) return false;
  event.preventDefault();
  if (state.busy) return true;
  const { idpHistory: action, value, record, kind } = button.dataset;
  if (action === "reactivate" || action === "delete") {
    const item = state.items.find(item => item.id === record && item.kind === kind);
    if (item) void change(runtime, state, item, action, canEdit, confirm);
    return true;
  }
  state.notice = state.error = "";
  if (action === "view") {
    state.view = value;
    state.filter = "all";
  } else if (action === "retry") syncArchive(runtime, true);
  runtime.paint(runtime);
  const root = runtime.context.ui.idpWorkspace;
  root.querySelector('.idp-history-switch [aria-pressed="true"]')?.focus({ preventScroll: true });
  return true;
}
