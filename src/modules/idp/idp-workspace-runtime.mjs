import { bindReloadView } from "../../core/workspace-reload-position.mjs";
import { trainingState } from "./idp-training-controller.mjs";
import { syncArchive } from "./idp-archive.mjs";
import { syncLeadershipBoard } from "./idp-leadership-dialog.mjs";
import { getDocument } from "./idp-view-helpers.mjs";
import { syncIdpShareStatus } from "./idp-player-share-status.mjs";
import { syncIdpClipDeliveries } from "./idp-clip-delivery-status.mjs";
import { observeClipPrinciples } from "./idp-clip-principle-layout.mjs";
import { mountClipBankSelection } from "./idp-clip-bank-selection.mjs";
import { stepClipQueueOnTab } from "../video-analysis/services/clipQueueKeyboard.js";
import { syncStaffPlayerFeedbackStatus } from "./idp-staff-player-feedback.mjs";
import { syncIdpPlayerFeedback, getIdpPlayerFeedback } from "./idp-history-feedback.mjs";
import {
  ensureClipBankStyles,
  setupIdpClipPreviewPlayback,
  closeClipPreview,
  moveClipPreview,
} from "./idp-clip-preview-controller.mjs";
import { getIdpPlayerBoardRuntimeUi, bindIdpPlayerBoardEvents } from "./idp-player-board-runtime.mjs";
import { renderIdpWorkspace as renderMarkup } from "./idp-renderer.mjs";
import { getSquadFacts } from "./idp-bio-pitch.mjs";
import { getConversation, syncConversation } from "./idp-profile-conversation.mjs";
import { retainIdpBoardPreview, mountIdpBoardPreview } from "./idp-board-preview.mjs";
import { mountIdpEditorTimeline } from "./idp-board-timeline.mjs";
import { updateIdpWorkspaceMarkup } from "./idp-workspace-paint.mjs";
import { mountIdpFormDialog } from "./idp-form-dialog.mjs";
import { mountIdpFocusDialog, restoreIdpActionTrigger } from "./idp-focus-controls.mjs";
import { createIdpStore } from "./idp-state.mjs";
import { createIdpApiService } from "./services/idp-api-service.mjs";
import { createIdpActions } from "./idp-actions.mjs";
import { selectIdpFocus, activeFocusStatuses } from "./domain/idp-focus-selection.mjs";
import { getIdpPlayerRoute } from "./idp-player-route.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import { openFocusSource } from "./idp-focus-navigation.mjs";

export let runtime = null;
const IDP_SYNC_INTERVAL_MS = 30000;
const IDP_SYNC_FOCUS_COOLDOWN_MS = 5000;
function normalizeContext(context = {}) {
  return {
    ui: context.ui || {},
    win: context.win || globalThis,
    currentUser: context.currentUser || null,
    users: Array.isArray(context.users) ? context.users : [],
    formatUserName: typeof context.formatUserName === "function" ? context.formatUserName : null,
    team: context.team || null,
    teamName: context.teamName || context.team?.name || context.currentUser?.teamName || context.currentUser?.team || "",
    teamLogoUrl: context.teamLogoUrl || context.team?.logoUrl || context.team?.logo_url || context.currentUser?.teamLogoUrl || "",
    getGameModelCatalog: context.getGameModelCatalog,
    seasonReview: context.seasonReview,
    getAuthToken: typeof context.getAuthToken === "function" ? context.getAuthToken : () => "",
    getPlayerProfilesState:
      typeof context.getPlayerProfilesState === "function" ? context.getPlayerProfilesState : () => ({}),
    canEdit: typeof context.canEdit === "function" ? context.canEdit : () => Boolean(context.canEdit),
    canEditExerciseLibrary: typeof context.canEditExerciseLibrary === "function" ? context.canEditExerciseLibrary : () => false,
  };
}

export function canEdit(context = {}) {
  try {
    return Boolean(context.canEdit?.());
  } catch {
    return false;
  }
}

function normalizeText(value = "", fallback = "") {
  return String(value || fallback).trim().replace(/\s+/g, " ");
}

export function normalizePositiveRowVersion(value = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}

export function resolvePlayerBoardInterventionRowVersion(activeRuntime = runtime, interventionId = "") {
  const detail = activeRuntime?.store?.getState?.()?.playerDetail || {};
  const interventions = Array.isArray(detail.interventions) ? detail.interventions : [];
  const safeInterventionId = normalizeText(interventionId);
  const intervention = interventions.find((item) => String(item.id || "") === safeInterventionId) || {};
  const fromStore = normalizePositiveRowVersion(intervention.rowVersion);
  if (fromStore) return fromStore;
  const activeBlock = activeRuntime?.idpPlayerBoardActiveBlock || {};
  if (String(activeBlock.interventionId || "") === safeInterventionId) {
    return normalizePositiveRowVersion(activeBlock.rowVersion);
  }
  return 0;
}

export function getRoot(context = {}) {
  return context.ui?.idpWorkspace || null;
}

function ensureIdpProfileStyles(activeRuntime = runtime) {
  const doc = getDocument(activeRuntime);
  if (!doc?.head || doc.getElementById("idp-profile-focus-styles")) return;
  // The full shell already loads the shared pitch and tools for Medical.
  // Keep standalone boards independent, including when a shell import failed.
  const loaded = new Set();
  try {
    const sheet = doc.querySelector?.('link[href$="medical-clinical-operations.css"]')?.sheet;
    for (const rule of sheet?.cssRules || []) {
      if (rule.styleSheet?.cssRules.length) loaded.add(rule.href.split("/").pop());
    }
  } catch { /* An inaccessible stylesheet is not a reliable provider. */ }
  for (const file of ["idp-board-toolbox.css", "idp-player-board-pitch.css", "idp-profile-focus.css"]) {
    if (loaded.has(file)) continue;
    const link = doc.createElement("link");
    if (file === "idp-profile-focus.css") {
      link.id = "idp-profile-focus-styles";
      // link.sheet can exist before the imported profile layouts are applied.
      activeRuntime.profileStylesReady = new Promise(resolve => {
        link.addEventListener("load", () => resolve(), { once: true });
        link.addEventListener("error", () => resolve(), { once: true });
      });
    }
    link.rel = "stylesheet";
    link.href = "src/modules/idp/" + file;
    doc.head.appendChild(link);
  }
}

export function scrollWorkspaceTop(activeRuntime = runtime) {
  const root = getRoot(activeRuntime?.context);
  if (!root) return;
  const win = activeRuntime?.context?.win || globalThis;
  const doc = getDocument(activeRuntime);
  // Keep the workspace header in view when entering a player or switching tabs.
  const target = root.querySelector?.(".idp-shell") || root;
  const scroll = () => {
    // A focus link may already have navigated to a specific card since the tab changed.
    if (target.isConnected === false || doc?.activeElement?.matches?.("[data-idp-focus-target]")) return;
    target.scrollIntoView?.({ block: "start", inline: "nearest" });
    doc?.scrollingElement?.scrollTo?.({ top: 0, left: 0 });
  };
  if (typeof win.requestAnimationFrame === "function") {
    win.requestAnimationFrame(scroll);
    return;
  }
  scroll();
}

export function focusClipBankTab(activeRuntime = runtime) {
  getRoot(activeRuntime?.context)?.querySelector('.idp-profile-menu [data-idp-profile-view="clip-bank"][aria-pressed="true"]')
    ?.focus({ preventScroll: true });
}

function shouldRunSyncCheck(activeRuntime) {
  const root = getRoot(activeRuntime?.context);
  if (!root || root.isConnected === false) return false;
  if (typeof root.getClientRects === "function" && root.getClientRects().length === 0) return false;
  const doc = getDocument(activeRuntime);
  return !doc?.hidden;
}

function queueSyncCheck(activeRuntime = runtime) {
  if (!activeRuntime || !activeRuntime.initialized || !shouldRunSyncCheck(activeRuntime)) return;
  const now = Date.now();
  if (activeRuntime.lastSyncCheckAt && now - activeRuntime.lastSyncCheckAt < IDP_SYNC_FOCUS_COOLDOWN_MS) {
    return;
  }
  if (activeRuntime.syncInFlight) return;
  activeRuntime.lastSyncCheckAt = now;
  activeRuntime.syncInFlight = true;
  trainingState(activeRuntime, true);
  Promise.resolve()
    .then(() => Promise.all([
      activeRuntime.actions.checkForExternalUpdates(),
      syncIdpShareStatus(activeRuntime, { refresh: true }),
      syncIdpClipDeliveries(activeRuntime, { refresh: true }),
      syncStaffPlayerFeedbackStatus(activeRuntime, { refresh: true }),
      syncIdpPlayerFeedback(activeRuntime, canEdit, { refresh: true }),
    ]))
    .catch(() => {})
    .finally(() => {
      activeRuntime.syncInFlight = false;
    });
}

function startAutoSync(activeRuntime) {
  const win = activeRuntime?.context?.win || globalThis;
  if (!activeRuntime.syncIntervalId && typeof win.setInterval === "function") {
    activeRuntime.syncIntervalId = win.setInterval(() => queueSyncCheck(activeRuntime), IDP_SYNC_INTERVAL_MS);
  }
  if (activeRuntime.syncListening || typeof win.addEventListener !== "function") return;
  const onFocus = () => queueSyncCheck(activeRuntime);
  const onVisibilityChange = () => queueSyncCheck(activeRuntime);
  win.addEventListener("focus", onFocus);
  getDocument(activeRuntime)?.addEventListener?.("visibilitychange", onVisibilityChange);
  activeRuntime.syncListening = true;
  activeRuntime.syncListeners = { onFocus, onVisibilityChange };
}

function captureSearchFocus(activeRuntime = runtime) {
  const activeElement = getDocument(activeRuntime)?.activeElement;
  const isOverviewSearch = Boolean(activeElement?.matches?.("[data-idp-search]"));
  const isClipSearch = Boolean(activeElement?.matches?.("[data-idp-clip-search]"));
  const isPlayerBoardExerciseSearch = Boolean(activeElement?.matches?.("[data-idp-board-exercise-search]"));
  if (!isOverviewSearch && !isClipSearch && !isPlayerBoardExerciseSearch) return null;
  const value = activeElement.value || "";
  return {
    preserveValue: isClipSearch || isPlayerBoardExerciseSearch,
    selector: isClipSearch
      ? "[data-idp-clip-search]"
      : isPlayerBoardExerciseSearch
        ? "[data-idp-board-exercise-search]"
        : "[data-idp-search]",
    end: Number.isInteger(activeElement.selectionEnd) ? activeElement.selectionEnd : value.length,
    start: Number.isInteger(activeElement.selectionStart) ? activeElement.selectionStart : value.length,
    value,
  };
}

function restoreSearchFocus(activeRuntime = runtime, focusState = null) {
  if (!focusState) return;
  const input = getRoot(activeRuntime?.context)?.querySelector?.(focusState.selector || "[data-idp-search]");
  if (!input) return;
  if (focusState.preserveValue) input.value = focusState.value || "";
  const valueLength = input.value?.length || 0;
  const start = Math.min(focusState.start ?? valueLength, valueLength);
  const end = Math.min(focusState.end ?? start, valueLength);
  try {
    input.focus?.({ preventScroll: true });
  } catch {
    input.focus?.();
  }
  try {
    input.setSelectionRange?.(start, end);
  } catch {
    // Some browser/input combinations do not expose selection for this field.
  }
}

function paint(activeRuntime = runtime) {
  const root = getRoot(activeRuntime?.context);
  if (!root) return;
  ensureClipBankStyles(activeRuntime);
  ensureIdpProfileStyles(activeRuntime);
  const searchFocus = captureSearchFocus(activeRuntime);
  const state = activeRuntime.store.getState();
  const draftDetail = activeRuntime.idpPlayerBoardDraftDetail;
  const playerDetail = state.ui.profileView === "player-board" && draftDetail?.profile?.playerId
    && draftDetail.profile.playerId === state.playerDetail?.profile?.playerId
    ? draftDetail
    : state.playerDetail;
  const training = trainingState(activeRuntime);
  const renderState = {
    ...state,
    trainingRows: training?.rows,
    playerDetail,
    ui: getIdpPlayerBoardRuntimeUi(activeRuntime),
  };
  const uiSignature = JSON.stringify(renderState.ui);
  if (training?.playerId) renderState.ui.training = training;
  const markup = renderMarkup(renderState, {
    canEdit: canEdit(activeRuntime.context),
    canReviewSeason: activeRuntime.context.seasonReview?.isCurrent() === true,
    currentUser: activeRuntime.context.currentUser,
    users: activeRuntime.context.users,
    formatUserName: activeRuntime.context.formatUserName,
    team: activeRuntime.context.team,
    teamLogoUrl: activeRuntime.context.teamLogoUrl,
    teamName: activeRuntime.context.teamName,
    playerFeedback: getIdpPlayerFeedback(activeRuntime, canEdit),
    archive: syncArchive(activeRuntime),
    squadFacts: getSquadFacts(renderState, activeRuntime.context),
    conversation: getConversation(activeRuntime, canEdit),
  });
  const previous = activeRuntime.lastPaint;
  const retainedBoardPreview = retainIdpBoardPreview(activeRuntime, root, renderState);
  void syncIdpPlayerFeedback(activeRuntime, canEdit);
  void syncConversation(activeRuntime, canEdit);
  if (previous?.root === root && previous.markup === markup) {
    syncLeadershipBoard(activeRuntime, root);
    mountIdpBoardPreview(activeRuntime, root, retainedBoardPreview);
    void syncIdpShareStatus(activeRuntime);
    void syncIdpClipDeliveries(activeRuntime);
    void syncStaffPlayerFeedbackStatus(activeRuntime);
    return;
  }
  const previousFocusDialog = root.querySelector?.("[data-idp-focus-dialog]");
  const previousClipPreview = root.querySelector?.(".idp-clip-preview-panel");
  updateIdpWorkspaceMarkup(root, markup, previous?.root === root ? previous.markup : "", {
    preserveSections: previous?.root === root && previous.uiSignature === uiSignature,
  });
  activeRuntime.lastPaint = { root, markup, uiSignature };
  syncLeadershipBoard(activeRuntime, root);
  activeRuntime.clipPrincipleObserver?.disconnect();
  activeRuntime.clipPrincipleObserver = observeClipPrinciples(root);
  mountClipBankSelection(root, activeRuntime);
  mountIdpFormDialog(root);
  const focusDialog = root.querySelector?.("[data-idp-focus-dialog]");
  if (focusDialog && focusDialog !== previousFocusDialog) mountIdpFocusDialog(focusDialog);
  if (previousFocusDialog && !focusDialog) {
    restoreIdpActionTrigger(root, activeRuntime.focusDialogTrigger);
    activeRuntime.focusDialogTrigger = null;
  }
  if (activeRuntime.formDialogTrigger && !root.querySelector("[data-idp-form-dialog]")) {
    restoreIdpActionTrigger(root, activeRuntime.formDialogTrigger);
    activeRuntime.formDialogTrigger = null;
  }
  mountIdpBoardPreview(activeRuntime, root, retainedBoardPreview);
  void syncIdpShareStatus(activeRuntime);
  void syncIdpClipDeliveries(activeRuntime);
  void syncStaffPlayerFeedbackStatus(activeRuntime);
  restoreSearchFocus(activeRuntime, searchFocus);
  setupIdpClipPreviewPlayback(activeRuntime);
  const clipPreview = root.querySelector?.(".idp-clip-preview-panel");
  if (clipPreview && clipPreview !== previousClipPreview) clipPreview.focus({ preventScroll: true });
  if (previousClipPreview && !clipPreview) {
    restoreIdpActionTrigger(root, activeRuntime.clipPreviewTrigger);
    activeRuntime.clipPreviewTrigger = null;
  }
  bindIdpPlayerBoardEvents(activeRuntime);
  mountIdpEditorTimeline(activeRuntime, root);
}

function ensureRuntime(context = {}) {
  const nextContext = normalizeContext(context);
  if (runtime) {
    Object.assign(runtime.context, nextContext);
    return runtime;
  }
  const store = createIdpStore();
  const api = createIdpApiService(nextContext);
  const actions = createIdpActions({ store, api, context: nextContext });
  runtime = {
    actions,
    api,
    context: nextContext,
    initialized: false,
    lastSyncCheckAt: 0,
    store,
    syncInFlight: false,
    syncIntervalId: 0,
    syncListening: false,
    syncListeners: null,
  };
  runtime.paint = paint;
  runtime.runAction = runAction;
  store.subscribe(() => paint(runtime));
  return runtime;
}

function focusRoutedProfile(activeRuntime, actionMode, detail) {
  const tab = getRoot(activeRuntime.context)?.querySelector('.idp-profile-menu [aria-pressed="true"]');
  tab?.focus({ preventScroll: true });
  if (!actionMode || !detail?.profile || detail.profile.status === "none" || !canEdit(activeRuntime.context)) return;

  const focus = selectIdpFocus(detail);
  const hasActiveFocus = Boolean(focus?.id && !focus.id.startsWith("legacy-") && activeFocusStatuses.includes(focus.status));
  if (actionMode === "new-focus" ? hasActiveFocus : !hasActiveFocus) return;

  if (actionMode === "new-focus") activeRuntime.focusDialogTrigger = tab;
  else activeRuntime.formDialogTrigger = tab;
  activeRuntime.store.setState({ ui: { actionMode, actionDefault: "" } });
}

async function boot(activeRuntime) {
  if (activeRuntime.initialized) return;
  activeRuntime.initialized = true;
  const { win } = activeRuntime.context;
  const scope = win.footballScienceCentralState?.getReadScope?.();
  const previous = bindReloadView(win, "idp", () => {
    const { selectedPlayerId, profileView } = activeRuntime.store.getState().ui;
    return { playerId: selectedPlayerId, profileView };
  });
  // A reload reopens only a permitted profile, never a deep link's edit dialog.
  const profileViews = ["development", "player-profile", "clip-bank", "player-board", "goals", "history"];
  const route = previous
    ? { playerId: previous.playerId, profileView: profileViews.includes(previous.profileView) ? previous.profileView : "development" }
    : getIdpPlayerRoute(win.location?.search);
  await activeRuntime.actions.loadDashboard();
  const stillHere = () => scope === win.footballScienceCentralState?.getReadScope?.() &&
    (!previous || win.document.body.dataset.activeWorkspace === "idp");
  if (!stillHere()) return;
  const state = activeRuntime.store.getState();
  const routedPlayer = route && state.dashboardPlayers.find((entry) => entry.profile.playerId === route.playerId);
  // An early click on a Squad row already started its own player request.
  if (routedPlayer && !state.ui.selectedPlayerId) {
    const actionMode = !previous && !state.ui.error && routedPlayer.overallStatus === route.status ? route.actionMode : "";
    const detail = await activeRuntime.actions.selectPlayer(route.playerId, { profileView: route.profileView });
    if (stillHere() && activeRuntime.store.getState().ui.selectedPlayerId === route.playerId) {
      scrollWorkspaceTop(activeRuntime);
      focusRoutedProfile(activeRuntime, actionMode, detail?.profile?.playerId === route.playerId ? detail : null);
    }
  }
}

export function setError(error) {
  runtime?.store.setState({
    ui: {
      error: error?.message || "IDP action could not be completed.",
      loading: false,
      message: "",
    },
  });
}

export function runAction(action) {
  Promise.resolve()
    .then(action)
    .catch(setError);
}

export function confirmIdpAction(config = {}) {
  return confirmPlatformAction({
    eyebrow: "Player Development",
    tone: "danger",
    win: runtime?.context?.win || globalThis,
    ...config,
  });
}

function isTextEntryTarget(target) {
  return Boolean(target?.closest?.("input, textarea, select, [contenteditable='true']"));
}

function handleClipPreviewKeyboardDown(event, activeRuntime = runtime) {
  if (!activeRuntime?.store?.getState?.()?.ui?.clipPreviewOpen || isTextEntryTarget(event?.target)
    || event.target?.closest?.("dialog:is(.idp-clip-tool-dialog, .idp-clip-share-dialog)")) return;
  const key = String(event?.key || "");
  if (key === "Tab") {
    return stepClipQueueOnTab(event, event.target?.closest?.(".idp-clip-preview-panel"),
      "[data-idp-clip-preview-prev]", "[data-idp-clip-preview-next]");
  }
  if ((key === "ArrowLeft" || key === "ArrowRight") && event.target?.closest?.(".idp-clip-preview-tags")) return;
  if (key === "Escape") {
    event.preventDefault?.();
    closeClipPreview(activeRuntime);
    return;
  }
  if (key === "ArrowLeft") {
    event.preventDefault?.();
    moveClipPreview(activeRuntime, -1);
    return;
  }
  if (key === "ArrowRight") {
    event.preventDefault?.();
    moveClipPreview(activeRuntime, 1);
  }
}

function bindClipPreviewKeyboardEvents(activeRuntime = runtime) {
  const root = getRoot(activeRuntime?.context);
  if (!root || root.__idpClipPreviewKeyboardEventsBound) return;
  getDocument(activeRuntime)?.addEventListener?.("keydown", (event) => handleClipPreviewKeyboardDown(event, runtime));
  root.__idpClipPreviewKeyboardEventsBound = true;
}

export function render(context = {}) {
  const activeRuntime = ensureRuntime(context);
  if (activeRuntime.actions.syncRoster() && activeRuntime.initialized) runAction(activeRuntime.actions.loadDashboard);
  paint(activeRuntime);
  startAutoSync(activeRuntime);
  bindClipPreviewKeyboardEvents(activeRuntime);
  const access = activeRuntime.context.seasonReview;
  const reference = access?.takeFocus();
  runAction(() => reference ? openFocusSource(activeRuntime, reference, access) : boot(activeRuntime));
}
