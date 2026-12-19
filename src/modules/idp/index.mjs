import { openIdpClipPrinciples } from "./idp-clip-principles-dialog.mjs";
import { openIdpClipFocus } from "./idp-clip-focus-dialog.mjs";
import { openIdpClipEditor } from "./idp-clip-edit-dialog.mjs";
import { handleGameModelChange, handleGameModelClick } from "./game-model/action-controller.mjs";
import { handleIdpFocusLinkClick, handleProfileShortcut, openFocusSource } from "./idp-focus-navigation.mjs";
import { archiveIdpFocusFromEditor, mountIdpFocusDialog, restoreIdpActionTrigger, saveIdpFocusForm } from "./idp-focus-controls.mjs";
import { mountIdpFormDialog, saveIdpDialogForm } from "./idp-form-dialog.mjs";
import { createIdpActions } from "./idp-actions.mjs";
import { createIdpStore } from "./idp-state.mjs";
import { renderIdpWorkspace as renderMarkup } from "./idp-renderer.mjs";
import { updateIdpWorkspaceMarkup } from "./idp-workspace-paint.mjs";
import { mountIdpBoardPreview, retainIdpBoardPreview } from "./idp-board-preview.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";
import {
  bindIdpPlayerBoardEvents,
  getIdpPlayerBoardRuntimeUi,
  handleIdpPlayerBoardChange,
  handleIdpPlayerBoardClick,
  handleIdpPlayerBoardInput,
  persistIdpPlayerBoardDraft,
  resetIdpPlayerBoardRuntimeDraft,
} from "./idp-player-board-runtime.mjs";
import {
  closeClipPreview,
  ensureClipBankStyles,
  jumpClipPreview,
  moveClipPreview,
  openClipPreview,
  reconnectClipPreviewLocalFile,
  revokePreviewUrl,
  selectedClipIds,
  setClipPreviewSpeed,
  setupIdpClipPreviewPlayback,
  toggleClipPreviewPlayback,
  toggleClipBankSelection,
} from "./idp-clip-preview-controller.mjs";
import { syncIdpClipDeliveries } from "./idp-clip-delivery-status.mjs";
import { idpClipBankPageSize } from "./constants/idp-options.mjs";
import { createIdpApiService } from "./services/idp-api-service.mjs";
import { canSharePlayerDevelopment, handleIdpClipSharingClick, handleIdpPlayerSharingClick } from "./idp-player-sharing.mjs";
import { syncIdpShareStatus } from "./idp-player-share-status.mjs";
import { handleIdpStaffPlayerFeedbackClick, syncStaffPlayerFeedbackStatus } from "./idp-staff-player-feedback.mjs";
import { getIdpPlayerFeedback, syncIdpPlayerFeedback } from "./idp-history-feedback.mjs";
import { getSquadFacts } from "./idp-bio-pitch.mjs";
import { getConversation, saveConversation, syncConversation } from "./idp-profile-conversation.mjs";
import { getIdpPlayerRoute } from "./idp-player-route.mjs";
import { activeFocusStatuses, activeProfileFocuses, selectIdpFocus } from "./domain/idp-focus-selection.mjs";

let runtime = null;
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
  };
}

function canEdit(context = {}) {
  try {
    return Boolean(context.canEdit?.());
  } catch {
    return false;
  }
}

function normalizeText(value = "", fallback = "") {
  return String(value || fallback).trim().replace(/\s+/g, " ");
}

function normalizePositiveRowVersion(value = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && Number.isInteger(parsed) && parsed > 0 ? parsed : 0;
}

function resolvePlayerBoardInterventionRowVersion(activeRuntime = runtime, interventionId = "") {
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

function getRoot(context = {}) {
  return context.ui?.idpWorkspace || null;
}

function getDocument(activeRuntime) {
  return activeRuntime?.context?.win?.document || globalThis.document || null;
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

function scrollWorkspaceTop(activeRuntime = runtime) {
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

function focusClipBankTab(activeRuntime = runtime) {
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
  const renderState = {
    ...state,
    playerDetail,
    ui: getIdpPlayerBoardRuntimeUi(activeRuntime),
  };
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
    squadFacts: getSquadFacts(renderState, activeRuntime.context),
    conversation: getConversation(activeRuntime, canEdit),
  });
  const uiSignature = JSON.stringify(renderState.ui);
  const previous = activeRuntime.lastPaint;
  const retainedBoardPreview = retainIdpBoardPreview(activeRuntime, root, renderState);
  void syncIdpPlayerFeedback(activeRuntime, canEdit);
  void syncConversation(activeRuntime, canEdit);
  if (previous?.root === root && previous.markup === markup) {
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
  const route = getIdpPlayerRoute(activeRuntime.context.win.location?.search);
  await activeRuntime.actions.loadDashboard();
  const state = activeRuntime.store.getState();
  const routedPlayer = route && state.dashboardPlayers.find((entry) => entry.profile.playerId === route.playerId);
  // An early click on a Squad row already started its own player request.
  if (routedPlayer && !state.ui.selectedPlayerId) {
    const actionMode = !state.ui.error && routedPlayer.overallStatus === route.status ? route.actionMode : "";
    const detail = await activeRuntime.actions.selectPlayer(route.playerId, { profileView: route.profileView });
    if (activeRuntime.store.getState().ui.selectedPlayerId === route.playerId) {
      scrollWorkspaceTop(activeRuntime);
      focusRoutedProfile(activeRuntime, actionMode, detail?.profile?.playerId === route.playerId ? detail : null);
    }
  }
}

function setError(error) {
  runtime?.store.setState({
    ui: {
      error: error?.message || "IDP action could not be completed.",
      loading: false,
      message: "",
    },
  });
}

function runAction(action) {
  Promise.resolve()
    .then(action)
    .catch(setError);
}

function confirmIdpAction(config = {}) {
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
  paint(activeRuntime);
  startAutoSync(activeRuntime);
  bindClipPreviewKeyboardEvents(activeRuntime);
  const access = activeRuntime.context.seasonReview;
  const reference = access?.takeFocus();
  runAction(() => reference ? openFocusSource(activeRuntime, reference, access) : boot(activeRuntime));
}

export function handleInput(event) {
  if (handleIdpPlayerBoardInput(event, runtime)) return;
  const target = event?.target;
  if (target?.matches?.("[data-idp-clip-search]")) {
    runtime?.store.setState({ ui: { clipBankSearchQuery: target.value || "", clipBankVisibleCount: idpClipBankPageSize } });
    return;
  }
  if (target?.matches?.("[data-idp-search]")) {
    runtime?.store.setState({ ui: { searchQuery: target.value || "" } });
  }
}

export function handleChange(event) {
  if (handleGameModelChange(event, runtime?.context.getGameModelCatalog?.())) return;
  if (handleIdpPlayerBoardChange(event, runtime)) return;
  const target = event?.target;
  if (target?.matches?.("[data-idp-note-filter]")) {
    runtime?.store.setState({ ui: { observationType: target.value || "" } });
    getRoot(runtime?.context)?.querySelector("[data-idp-note-filter]")?.focus({ preventScroll: true });
    return;
  }
  if (target?.matches?.("[data-idp-clip-preview-speed]")) {
    setClipPreviewSpeed(runtime, target.value);
    return;
  }
  const clipSelect = target?.closest?.("[data-idp-clip-select]");
  if (clipSelect) {
    const id = clipSelect.dataset.idpClipSelect || "";
    toggleClipBankSelection(runtime, id, Boolean(clipSelect.checked));
    return;
  }
  const filter = target?.dataset?.idpFilter || "";
  if (!filter) return;
  if (filter === "status") runtime?.store.setState({ ui: { statusFilter: target.value || "All" } });
  if (filter === "owner") runtime?.store.setState({ ui: { ownerFilter: target.value || "All" } });
}

export function handleClick(event) {
  const review = event?.target?.closest?.("[data-idp-review-season]");
  if (review && runtime) {
    const { playerDetail, ui } = runtime.store.getState();
    const focusId = review.dataset.idpReviewSeason;
    if (ui.selectedPlayerId === playerDetail?.profile?.playerId && ui.expandedFocusId === focusId &&
        activeProfileFocuses(playerDetail).some(item => item.id === focusId)) {
      runtime.context.seasonReview?.add({ playerId: ui.selectedPlayerId, focusId });
    }
    return;
  }
  if (runtime && event?.target?.closest?.("[data-idp-retry-conversation]")) {
    void syncConversation(runtime, canEdit, { retry: true });
    return;
  }
  if (runtime && canEdit(runtime.context) && canSharePlayerDevelopment(runtime.context)) {
    if (event?.target?.closest?.("[data-idp-retry-reflections]")) {
      void syncIdpPlayerFeedback(runtime, canEdit, { refresh: true });
      return;
    }
    if (handleIdpStaffPlayerFeedbackClick(event, runtime) || handleIdpPlayerSharingClick(event, runtime)
      || handleIdpClipSharingClick(event, runtime)) return;
  }
  if (event?.target?.closest?.("[data-idp-clip-show-more]")) {
    event.preventDefault();
    const root = getRoot(runtime?.context);
    const previousCount = root?.querySelectorAll("[data-idp-clip-play]").length || 0;
    const visibleCount = runtime?.store.getState().ui.clipBankVisibleCount || idpClipBankPageSize;
    runtime?.store.setState({ ui: { clipBankVisibleCount: visibleCount + idpClipBankPageSize } });
    root?.querySelectorAll("[data-idp-clip-play]")[previousCount]?.focus();
    return;
  }
  if (event?.target?.closest?.("[data-idp-action-layer]")?.querySelector?.('[data-idp-create-focus][data-saving="true"]')) {
    event.preventDefault();
    return;
  }
  if (handleGameModelClick(event, runtime?.context.getGameModelCatalog?.())) return;
  if (handleProfileShortcut(event, runtime)) {
    scrollWorkspaceTop(runtime);
    return;
  }
  if (handleIdpFocusLinkClick(event, runtime)) return;
  if (handleIdpPlayerBoardClick(event, runtime)) return;
  const deletePlayerBoardTrigger = event?.target?.closest?.("[data-idp-board-delete]");
  if (deletePlayerBoardTrigger) {
    event?.preventDefault?.();
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: "Delete individual exercise?",
        message: "Delete this exercise from the player's IDP exercise bank? The action is recorded in the development history.",
        confirmLabel: "Delete exercise",
      });
      if (!confirmed) return;
      const interventionId = deletePlayerBoardTrigger.dataset.idpBoardDelete || "";
      const fallbackRowVersion = resolvePlayerBoardInterventionRowVersion(runtime, interventionId);
      const rowVersion = Math.max(
        0,
        normalizePositiveRowVersion(deletePlayerBoardTrigger.dataset.idpBoardRowVersion)
          || fallbackRowVersion,
      );
      if (!rowVersion) {
        throw new Error("Individual exercise could not be deleted because row version is missing.");
      }
      await runtime?.actions.deletePlayerBoard({
        id: interventionId,
        rowVersion,
      });
      resetIdpPlayerBoardRuntimeDraft(runtime);
    });
    return;
  }
  const filterToggle = event?.target?.closest?.("[data-idp-filter-toggle]");
  if (filterToggle) {
    event?.preventDefault?.();
    const filter = filterToggle.dataset.idpFilterToggle || "";
    const currentOpen = runtime?.store.getState?.()?.ui?.openFilterMenu || "";
    runtime?.store.setState({ ui: { openFilterMenu: currentOpen === filter ? "" : filter } });
    return;
  }
  const filterOption = event?.target?.closest?.("[data-idp-filter-option]");
  if (filterOption) {
    event?.preventDefault?.();
    const filter = filterOption.dataset.idpFilterOption || "";
    const value = filterOption.dataset.idpFilterValue || "All";
    const uiPatch = { openFilterMenu: "" };
    if (filter === "owner") uiPatch.ownerFilter = value;
    runtime?.store.setState({ ui: uiPatch });
    return;
  }
  const activeHeaderDisclosure = event?.target?.closest?.(".idp-stage-actions, .idp-coach-assist");
  getRoot(runtime?.context)?.querySelectorAll?.(".idp-stage-actions[open], .idp-coach-assist[open]")?.forEach((node) => {
    if (node !== activeHeaderDisclosure) node.removeAttribute("open");
  });
  const backTrigger = event?.target?.closest?.("[data-idp-back-overview]");
  if (backTrigger) {
    event?.preventDefault?.();
    revokePreviewUrl(runtime);
    runtime?.store.setState({ ui: { openFilterMenu: "", selectedPlayerId: "", profileView: "development", actionMode: "", editEvidenceId: "", editGoalId: "", error: "", message: "" } });
    scrollWorkspaceTop(runtime);
    return;
  }
  const profileViewTrigger = event?.target?.closest?.("[data-idp-profile-view]");
  if (profileViewTrigger) {
    event?.preventDefault?.();
    activeHeaderDisclosure?.removeAttribute("open");
    revokePreviewUrl(runtime);
    const requestedProfileView = profileViewTrigger.dataset.idpProfileView || "";
    const profileView = ["player-profile", "clip-bank", "player-board", "goals", "history"].includes(requestedProfileView) ? requestedProfileView : "development";
    const fromClipStatus = profileViewTrigger.hasAttribute("data-idp-clip-status");
    const currentUi = runtime?.store.getState().ui;
    const fromLinked = currentUi?.linkedFocusId && currentUi.profileView;
    runtime?.store.setState({
      ui: {
        profileView,
        linkedFocusId: "",
        ...(fromLinked === "clip-bank" ? { selectedClipBankIds: [], clipBankSearchQuery: "" } : {}),
        ...(fromLinked === "player-board" ? { idpPlayerBoardExerciseSearchQuery: "" } : {}),
        ...(fromClipStatus ? { clipBankSearchQuery: "", clipBankVisibleCount: idpClipBankPageSize } : {}),
        actionMode: "",
        editEvidenceId: "",
        editGoalId: "",
        clipPreviewOpen: false,
        clipPreviewQueueIds: [],
        clipPreviewActiveIndex: 0,
        clipPreviewStatus: "",
        clipPreviewMessage: "",
        clipPreviewObjectUrl: "",
        idpPlayerBoardOpen: false,
        idpPlayerBoardPreviewOpen: false,
        error: "",
        message: "",
      },
    });
    if (fromClipStatus) focusClipBankTab();
    else if (fromLinked || profileViewTrigger.closest(".idp-profile-menu")) {
      getRoot(runtime?.context)?.querySelector('.idp-profile-menu [aria-pressed="true"]')?.focus({ preventScroll: true });
    }
    scrollWorkspaceTop(runtime);
    return;
  }
  const playerTrigger = event?.target?.closest?.("[data-idp-player]");
  if (playerTrigger) {
    revokePreviewUrl(runtime);
    const fromClipStatus = Boolean(event.target.closest("[data-idp-clip-status]"));
    const playerId = playerTrigger.dataset.idpPlayer || "";
    runAction(async () => {
      await runtime?.actions.selectPlayer(playerId, { profileView: fromClipStatus ? "clip-bank" : "development" });
      if (runtime?.store.getState().ui.selectedPlayerId !== playerId) return;
      if (fromClipStatus) focusClipBankTab();
      scrollWorkspaceTop(runtime);
    });
    return;
  }
  const openFilterMenu = runtime?.store.getState?.()?.ui?.openFilterMenu || "";
  if (openFilterMenu && !event?.target?.closest?.("[data-idp-filter-shell]")) {
    runtime?.store.setState({ ui: { openFilterMenu: "" } });
    return;
  }
  const clipFocus = event?.target?.closest?.("[data-idp-clip-focus-open]");
  if (clipFocus) {
    event.preventDefault();
    openIdpClipFocus(clipFocus, runtime);
    return;
  }
  const clipEdit = event?.target?.closest?.("[data-idp-clip-edit-open]");
  if (clipEdit) {
    event.preventDefault();
    openIdpClipEditor(clipEdit, runtime);
    return;
  }
  const clipPrinciples = event?.target?.closest?.("[data-idp-clip-principles-open]");
  if (clipPrinciples) {
    event.preventDefault();
    openIdpClipPrinciples(clipPrinciples, runtime);
    return;
  }
  const clipPreviewClose = event?.target?.closest?.("[data-idp-clip-preview-close]");
  if (clipPreviewClose || event?.target?.matches?.("[data-idp-clip-preview-layer]")) {
    event?.preventDefault?.();
    closeClipPreview(runtime);
    return;
  }
  const clipPreviewPrev = event?.target?.closest?.("[data-idp-clip-preview-prev]");
  if (clipPreviewPrev) {
    event?.preventDefault?.();
    moveClipPreview(runtime, -1);
    return;
  }
  const clipPreviewNext = event?.target?.closest?.("[data-idp-clip-preview-next]");
  if (clipPreviewNext) {
    event?.preventDefault?.();
    moveClipPreview(runtime, 1);
    return;
  }
  const clipPreviewReconnect = event?.target?.closest?.("[data-idp-clip-preview-reconnect]");
  if (clipPreviewReconnect) {
    event?.preventDefault?.();
    reconnectClipPreviewLocalFile(runtime);
    return;
  }
  const clipPreviewJump = event?.target?.closest?.("[data-idp-clip-preview-jump]");
  if (clipPreviewJump) {
    event?.preventDefault?.();
    jumpClipPreview(runtime, Number(clipPreviewJump.dataset.idpClipPreviewJump || 0));
    return;
  }
  const clipPreviewToggle = event?.target?.closest?.("[data-idp-clip-preview-toggle]");
  if (clipPreviewToggle) {
    event?.preventDefault?.();
    toggleClipPreviewPlayback(runtime);
    return;
  }
  const clipPlaySelected = event?.target?.closest?.("[data-idp-clip-play-selected]");
  if (clipPlaySelected) {
    event?.preventDefault?.();
    runtime.clipPreviewTrigger = clipPlaySelected;
    openClipPreview(runtime, selectedClipIds(runtime));
    return;
  }
  const clipPlay = event?.target?.closest?.("[data-idp-clip-play]");
  if (clipPlay) {
    event?.preventDefault?.();
    runtime.clipPreviewTrigger = clipPlay;
    const id = clipPlay.dataset.idpClipPlay || "";
    const selectedIds = selectedClipIds(runtime);
    openClipPreview(runtime, selectedIds.length ? selectedIds : [id]);
    return;
  }
  const clipRemove = event?.target?.closest?.("[data-idp-clip-remove]");
  if (clipRemove) {
    event?.preventDefault?.();
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: "Remove clip?",
        message: "Remove this clip from the player's IDP Clip Bank? The original video remains in Video Analysis.",
        confirmLabel: "Remove",
      });
      if (!confirmed) return;
      return runtime?.actions.removeClipBankItem(clipRemove.dataset.idpClipRemove || "");
    });
    return;
  }
  const closeActionTrigger = event?.target?.closest?.("[data-idp-close-action]");
  if (closeActionTrigger || event?.target?.matches?.("[data-idp-action-layer]")) {
    runtime?.store.setState({ ui: { actionMode: "", editEvidenceId: "", editGoalId: "" } });
    return;
  }
  const archiveFocusTrigger = event?.target?.closest?.("[data-idp-archive-focus]");
  if (archiveFocusTrigger) {
    event?.preventDefault?.();
    if (canEdit(runtime?.context)) runAction(() => archiveIdpFocusFromEditor(archiveFocusTrigger, runtime, confirmIdpAction));
    return;
  }
  const deleteFocusTrigger = event?.target?.closest?.("[data-idp-delete-focus]");
  if (deleteFocusTrigger) {
    event?.preventDefault?.();
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: "Delete focus?",
        message: "Delete this focus from the active IDP view? This cannot be undone from the player profile.",
        confirmLabel: "Delete",
      });
      if (!confirmed) return;
      return runtime?.actions.deleteFocus(deleteFocusTrigger.dataset.idpDeleteFocus || "");
    });
    return;
  }
  const editEvidenceTrigger = event?.target?.closest?.("[data-idp-edit-evidence]");
  if (editEvidenceTrigger) {
    event?.preventDefault?.();
    if (runtime) runtime.formDialogTrigger = editEvidenceTrigger;
    runtime?.store.setState({
      ui: {
        actionMode: "edit-evidence",
        editEvidenceId: editEvidenceTrigger.dataset.idpEditEvidence || "",
        error: "",
        message: "",
      },
    });
    return;
  }
  const deleteEvidenceTrigger = event?.target?.closest?.("[data-idp-delete-evidence]");
  if (deleteEvidenceTrigger) {
    event?.preventDefault?.();
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: "Delete observation?",
        message: "Delete this observation?",
        confirmLabel: "Delete",
      });
      if (!confirmed) return;
      return runtime?.actions.deleteEvidence(deleteEvidenceTrigger.dataset.idpDeleteEvidence || "");
    });
    return;
  }
  const editGoalTrigger = event?.target?.closest?.("[data-idp-edit-goal]");
  if (editGoalTrigger) {
    event?.preventDefault?.();
    if (runtime) runtime.formDialogTrigger = editGoalTrigger;
    runtime?.store.setState({ ui: { actionMode: "edit-goal", editGoalId: editGoalTrigger.dataset.idpEditGoal || "", error: "", message: "" } });
    return;
  }
  const goalCheckinTrigger = event?.target?.closest?.("[data-idp-goal-checkin]");
  if (goalCheckinTrigger) {
    event?.preventDefault?.();
    if (runtime) runtime.formDialogTrigger = goalCheckinTrigger;
    runtime?.store.setState({ ui: { actionMode: "goal-checkin", editGoalId: goalCheckinTrigger.dataset.idpGoalCheckin || "", error: "", message: "" } });
    return;
  }
  const archiveGoalTrigger = event?.target?.closest?.("[data-idp-archive-goal]");
  if (archiveGoalTrigger) {
    event?.preventDefault?.();
    runAction(async () => {
      const confirmed = await confirmIdpAction({
        title: "Archive goal?",
        message: "Archive this development goal?",
        confirmLabel: "Archive",
      });
      if (!confirmed) return;
      return runtime?.actions.archiveGoal(archiveGoalTrigger.dataset.idpArchiveGoal || "");
    });
    return;
  }
  const editFocusTrigger = event?.target?.closest?.("[data-idp-edit-focus]");
  if (editFocusTrigger) {
    if (runtime) runtime.focusDialogTrigger = editFocusTrigger;
    runtime?.store.setState({ ui: { selectedFocusId: editFocusTrigger.dataset.idpEditFocus || "", actionMode: "focus", error: "", message: "" } });
    return;
  }
  const focusTrigger = event?.target?.closest?.("[data-idp-select-focus]");
  if (focusTrigger) {
    const focusId = focusTrigger.dataset.idpSelectFocus || "";
    runtime?.store.setState({ ui: { selectedFocusId: focusId, expandedFocusId: focusTrigger.getAttribute("aria-expanded") === "true" ? "" : focusId } });
    const controls = getRoot(runtime?.context)?.querySelectorAll?.("[data-idp-select-focus]") || [];
    Array.from(controls).find((control) => control.dataset.idpSelectFocus === focusId)?.focus?.({ preventScroll: true });
    return;
  }
  const actionTrigger = event?.target?.closest?.("[data-idp-action]");
  if (actionTrigger) {
    const focusId = actionTrigger.dataset.focusId;
    if (focusId && !runtime?.store.getState().playerDetail?.focuses?.some((item) =>
      item.id === focusId && activeFocusStatuses.includes(item.status))) return;
    if (runtime && ["focus", "new-focus"].includes(actionTrigger.dataset.idpAction)) {
      runtime.focusDialogTrigger = actionTrigger;
    }
    if (runtime && ["evidence", "ownership", "review", "conversation", "profile-meeting", "position-rating"].includes(actionTrigger.dataset.idpAction)) {
      runtime.formDialogTrigger = actionTrigger;
    }
    runtime?.store.setState({
      ui: {
        actionMode: actionTrigger.dataset.idpAction || "",
        ...(focusId ? { selectedFocusId: focusId } : {}),
        actionDefault: actionTrigger.dataset.idpActionDefault || "",
        editEvidenceId: "",
        editGoalId: "",
        error: "",
        message: "",
      },
    });
    return;
  }
  const statusFilterTrigger = event?.target?.closest?.("[data-idp-status-filter]");
  if (statusFilterTrigger) {
    runtime?.store.setState({ ui: { statusFilter: statusFilterTrigger.dataset.idpStatusFilter || "All" } });
    return;
  }
  const refreshTrigger = event?.target?.closest?.("[data-idp-refresh]");
  if (refreshTrigger) {
    runAction(() => runtime?.actions.refreshSelectedPlayer());
  }
}

export function handleSubmit(event) {
  const form = event?.target;
  if (form?.matches?.("[data-idp-save-conversation], [data-idp-save-meeting], [data-idp-save-position]")) {
    event.preventDefault();
    if (runtime && canEdit(runtime.context)) {
      const mode = form.hasAttribute("data-idp-save-position") ? "position-rating"
        : form.hasAttribute("data-idp-save-meeting") ? "profile-meeting" : "conversation";
      void saveIdpDialogForm(form, (data) => saveConversation(runtime, canEdit, data, mode), "Could not save. Try again.").catch(setError);
    }
    return;
  }
  if (!form?.matches?.("[data-idp-create-focus], [data-idp-add-evidence], [data-idp-update-evidence], [data-idp-complete-review], [data-idp-assign-owner], [data-idp-save-goal], [data-idp-add-goal-checkin]")) {
    return;
  }
  event.preventDefault();
  if (form.matches("[data-idp-create-focus]")) {
    if (canEdit(runtime?.context)) saveIdpFocusForm(form, (formData) => runtime.actions.createFocus(formData));
    return;
  }
  if (form.matches("[data-idp-save-goal]")) {
    if (canEdit(runtime?.context)) {
      void saveIdpDialogForm(form, (formData) => runtime.actions.saveGoal(formData), "Could not save the goal. Please try again.").catch(setError);
    }
    return;
  }
  if (form.matches("[data-idp-add-evidence], [data-idp-update-evidence]")) {
    if (canEdit(runtime?.context)) {
      const saveObservation = form.matches("[data-idp-update-evidence]") ? runtime.actions.updateEvidence : runtime.actions.addEvidence;
      void saveIdpDialogForm(form, saveObservation, "Could not save the observation. Please try again.").catch(setError);
    }
    return;
  }
  if (form.matches("[data-idp-assign-owner]")) {
    if (canEdit(runtime?.context)) {
      void saveIdpDialogForm(form, runtime.actions.assignOwner, "Could not save the assignment. Please try again.").catch(setError);
    }
    return;
  }
  if (form.matches("[data-idp-complete-review]")) {
    if (canEdit(runtime?.context)) {
      void saveIdpDialogForm(form, runtime.actions.completeReview, "Could not complete the review. Please try again.").catch(setError);
    }
    return;
  }
  if (form.matches("[data-idp-add-goal-checkin]")) {
    if (canEdit(runtime?.context)) {
      void saveIdpDialogForm(form, runtime.actions.addGoalCheckin, "Could not save the check-in. Please try again.").catch(setError);
    }
  }
}

export function saveCurrentPlayerBoardDraft() {
  return persistIdpPlayerBoardDraft(runtime);
}
