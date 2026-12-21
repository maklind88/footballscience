import { createChatApiViewState } from "./chat-api-view-state.mjs";
import { createChatApiRealtime } from "./chat-api-realtime.mjs";
import { createChatApiPayload } from "./chat-api-payload.mjs";
import { createChatApiHistory } from "./chat-api-history.mjs";

export function createDashboardChatApiRuntime(dependencies = {}) {
  const {
    dashboardChatTeamThreadId = "team",
    normalizeDashboardChatThreadId = (threadId, fallbackThreadId) => {
      const normalized = String(threadId || "").trim();
      const fallback = String(fallbackThreadId || dashboardChatTeamThreadId).trim() || dashboardChatTeamThreadId;
      return normalized || fallback;
    },
    dashboardChatApiPageLimit = 40,
    dashboardChatModerationDefaultFilters = { action: "all", userId: "", threadId: "", from: "", to: "" },
    canFallbackDashboardChatApiResult = () => false,
    fetchDashboardChatApi = async () => ({ ok: false, status: 0, reason: "fetchDashboardChatApi missing" }),
    getDashboardApiFilters = () => ({
      action: "all",
      userId: "",
      threadId: "",
      from: "",
      to: "",
    }),
    getDashboardApiPagination = () => ({}),
    setDashboardApiPagination = () => {},
    getDashboardApiScope = () => null,
    setDashboardApiScope = () => {},
    getDashboardApiThreads = () => [],
    setDashboardApiThreads = () => {},
    getDashboardHydratedThreadIds = () => new Set(),
    setDashboardHydratedThreadIds = () => {},
    getDashboardChatCurrentViewState = () => ({ isOpen: false, selectedThreadId: dashboardChatTeamThreadId }),
    getDashboardChatThreadTypeForApi = () => "team",
    getDashboardChatApiThreadSummarySyncLastRequestedAt = () => 0,
    setDashboardChatApiThreadSummarySyncLastRequestedAt = () => {},
    getDashboardChatApiThreadSummarySyncTimer = () => 0,
    setDashboardChatApiThreadSummarySyncTimer = () => {},
    getDashboardChatApiSyncTimer = () => 0,
    setDashboardChatApiSyncTimer = () => {},
    getDashboardChatRealtimeSignature = () => "",
    setDashboardChatRealtimeSignature = () => {},
    getDashboardChatRealtimeChannel = () => null,
    setDashboardChatRealtimeChannel = () => {},
    getDashboardChatRealtimeStatus = () => "idle",
    setDashboardChatRealtimeStatus = () => {},
    setDashboardChatRealtimeLastEventAt = () => {},
    getDashboardChatRealtimeRecoveryTimer = () => 0,
    setDashboardChatRealtimeRecoveryTimer = () => {},
    getDashboardChatApiStatus = () => ({ key: "idle" }),
    setDashboardChatApiStatus = () => {},
    getDashboardChatModerationState = () => ({ loading: false, audits: [], failedUploads: [], retentionPolicy: null, health: null, filters: dashboardChatModerationDefaultFilters, error: "" }),
    setDashboardChatModerationState = () => {},
    getDashboardMessages = () => [],
    setDashboardMessages = () => {},
    getDashboardAttachmentStorageRef = () => null,
    getPlatformAuthStore = () => null,
    getCurrentAuthStore = () => null,
    getIsCurrentPlatformUserAdmin = () => false,
    syncDashboardChatWidgetNotificationCursor = () => {},
    renderDashboardChatWidget = () => {},
    platformNavigationController = {},
    normalizeDashboardApiThread = (thread = {}) => thread,
    mergeDashboardChatApiMessages = () => [],
    logDashboardChatApiFailure = () => {},
    documentRef = typeof document !== "undefined" ? document : null,
    win = typeof globalThis !== "undefined" ? globalThis : {},
  } = dependencies;

  const DASHBOARD_CHAT_API_REFRESH_MIN_INTERVAL_MS = 8000;
  const DASHBOARD_CHAT_THREAD_SUMMARY_REFRESH_MIN_INTERVAL_MS = 15000;
  let dashboardChatApiLastRequestedAt = 0;
  let threadSummaryRequestSequence = 0;
  const initialHistoryRequests = new Map();

  function normalizeRefreshDelay(value = 0) {
    const delayMs = Number(value) || 0;
    return Number.isFinite(delayMs) ? Math.max(0, delayMs) : 0;
  }

  function refreshDelayWithBudget(requestedDelayMs, lastRequestedAt, minIntervalMs) {
    const elapsedMs = Date.now() - Number(lastRequestedAt || 0);
    const budgetDelayMs = Math.max(0, Number(minIntervalMs || 0) - elapsedMs);
    return Math.max(normalizeRefreshDelay(requestedDelayMs), budgetDelayMs);
  }

  function canRunDashboardChatNetworkRefresh(options = {}) {
    if (options.forceNetwork) {
      return true;
    }
    return !documentRef || documentRef.visibilityState === "visible";
  }

  function createDashboardChatHiddenTabResult() {
    return {
      ok: false,
      status: 0,
      skipped: true,
      reason: "Chat refresh is paused while this tab is hidden.",
    };
  }

  function createDashboardChatClosedResult() {
    return {
      ok: false,
      status: 0,
      skipped: true,
      reason: "Chat refresh is paused until the chat panel is opened.",
    };
  }

  function getMessageSummarySignature() {
    return JSON.stringify(
      getDashboardMessages().map((message) => [
        message?.id,
        message?.threadId,
        message?.text,
        message?.createdAt,
        Array.isArray(message?.readBy) ? message.readBy.join(",") : "",
      ])
    );
  }

  async function refreshDashboardChatThreadSummariesFromApi(options = {}) {
    if (!canRunDashboardChatNetworkRefresh(options)) {
      return createDashboardChatHiddenTabResult();
    }
    if (!options.forceNetwork && !getDashboardChatCurrentViewState()?.isOpen) {
      return createDashboardChatClosedResult();
    }
    const requestSequence = ++threadSummaryRequestSequence;
    const previousThreadSummarySignature = JSON.stringify(getApiThreads());
    const previousMessageSummarySignature = getMessageSummarySignature();
    setChatApiSyncingStatus("threads");
    const result = await fetchDashboardChatApi({
      view: "threads",
      limit: options.limit || 80,
      __activeChatRead: true,
      ...(options.forceNetwork ? { __forceNetwork: true } : {}),
    });
    // An older inbox read must not undo a newer refresh or its error state.
    if (requestSequence !== threadSummaryRequestSequence) {
      return { ...result, superseded: true };
    }
    setChatApiResultStatus(result, "threads");
    if (!result.ok) {
      if (!canFallbackDashboardChatApiResult(result)) {
        logDashboardChatApiFailure("threads", result);
      }
      if (options.render !== false) {
        renderDashboardChatWidget();
      }
      return result;
    }

    applyDashboardChatApiPayload(result.result || {}, { replaceThreadList: true });
    syncDashboardChatWidgetNotificationCursor();
    const nextThreadSummarySignature = JSON.stringify(getApiThreads());
    const nextMessageSummarySignature = getMessageSummarySignature();
    if (options.render !== false) {
      if (
        previousThreadSummarySignature !== nextThreadSummarySignature ||
        previousMessageSummarySignature !== nextMessageSummarySignature
      ) {
        renderDashboardChatWidget();
      }
    }
    return result;
  }

  function queueDashboardChatThreadSummaryRefresh(options = {}) {
    if (!options.forceNetwork && !getDashboardChatCurrentViewState()?.isOpen) {
      return;
    }

    if (getThreadSummarySyncTimer()) {
      win.clearTimeout(getThreadSummarySyncTimer());
    }

    const delayMs = options.immediate
      ? normalizeRefreshDelay(options.delayMs ?? 0)
      : refreshDelayWithBudget(
          options.delayMs ?? 200,
          getThreadSummaryLastRequestedAt(),
          DASHBOARD_CHAT_THREAD_SUMMARY_REFRESH_MIN_INTERVAL_MS
        );
    setThreadSummarySyncTimer(
      win.setTimeout(() => {
        setThreadSummarySyncTimer(0);
        if (!canRunDashboardChatNetworkRefresh(options)) {
          void refreshDashboardChatThreadSummariesFromApi(options);
          return;
        }
        setThreadSummaryLastRequestedAt(Date.now());
        void refreshDashboardChatThreadSummariesFromApi(options);
      }, delayMs)
    );
  }

  function queueDashboardChatCurrentViewRefresh(options = {}) {
    const state = getDashboardChatCurrentViewState();
    if (!options.forceNetwork && !state.isOpen) {
      return;
    }

    // Inbox and message requests finish independently; each must render its own result.
    queueDashboardChatThreadSummaryRefresh({ delayMs: Number(options.delayMs ?? 120), forceNetwork: options.forceNetwork });

    if (state.isOpen) {
      queueDashboardChatApiRefresh({
        threadId: state.selectedThreadId,
        delayMs: Number(options.delayMs ?? 120) + 40,
        forceNetwork: options.forceNetwork,
      });
    }
  }

  async function refreshDashboardChatFromApi(options = {}) {
    if (!canRunDashboardChatNetworkRefresh(options)) {
      return createDashboardChatHiddenTabResult();
    }
    if (!options.forceNetwork && !getDashboardChatCurrentViewState()?.isOpen) {
      return createDashboardChatClosedResult();
    }
    const threadId = normalizeDashboardChatThreadId(
      options.threadId || getDashboardChatCurrentViewState().selectedThreadId,
      dashboardChatTeamThreadId
    );

    if (options.cursor || options.search) {
      return fetchDashboardChatHistory(threadId, options);
    }
    const existingRequest = initialHistoryRequests.get(threadId);
    if (existingRequest) {
      return existingRequest;
    }
    const request = fetchDashboardChatHistory(threadId, { ...options, deferRender: true });
    initialHistoryRequests.set(threadId, request);
    try {
      return await request;
    } finally {
      initialHistoryRequests.delete(threadId);
      renderDashboardChatWidget();
    }
  }

  function queueDashboardChatApiRefresh(options = {}) {
    if (!options.forceNetwork && !getDashboardChatCurrentViewState()?.isOpen) {
      return;
    }

    if (getApiSyncTimer()) {
      win.clearTimeout(getApiSyncTimer());
    }

    const shouldBypassRefreshBudget = Boolean(options.forceNetwork || options.immediate);
    const delayMs = shouldBypassRefreshBudget
      ? normalizeRefreshDelay(options.delayMs ?? 0)
      : refreshDelayWithBudget(
          options.delayMs ?? 160,
          dashboardChatApiLastRequestedAt,
          DASHBOARD_CHAT_API_REFRESH_MIN_INTERVAL_MS
        );
    setApiSyncTimer(
      win.setTimeout(() => {
        setApiSyncTimer(0);
        if (!canRunDashboardChatNetworkRefresh(options)) {
          void refreshDashboardChatFromApi(options);
          return;
        }
        dashboardChatApiLastRequestedAt = Date.now();
        void refreshDashboardChatFromApi(options);
      }, delayMs)
    );
  }

  async function loadDashboardChatModerationFromApi() {
    if (!getIsCurrentPlatformUserAdmin()) {
      return null;
    }

    const currentModeration = getModerationState();
    setModerationState({ ...currentModeration, loading: true, error: "" });
    renderDashboardChatWidget();

    const filters = getDashboardApiFilters?.() || dashboardChatModerationDefaultFilters;
    const moderationQuery = {
      view: "moderation",
      limit: 80,
      action: filters.action || "all",
      userId: filters.userId || "",
      thread: filters.threadId || "",
      from: filters.from || "",
      to: filters.to || "",
      __activeChatRead: true,
    };

    const result = await fetchDashboardChatApi(moderationQuery);
    const healthResult = await fetchDashboardChatApi({ view: "health", limit: 8, __activeChatRead: true });

    if (!result.ok) {
      setModerationState({ ...getModerationState(), loading: false, error: result.reason || "Could not load moderation." });
      renderDashboardChatWidget();
      return result;
    }

    setModerationState({
      loading: false,
      audits: Array.isArray(result.result.audits) ? result.result.audits : [],
      failedUploads: Array.isArray(result.result.failedUploads) ? result.result.failedUploads : [],
      retentionPolicy: result.result.retentionPolicy || null,
      health: healthResult.ok ? healthResult.result.health || null : getModerationState().health,
      filters: result.result.filters || filters,
      error: "",
    });

    if (healthResult.ok && Array.isArray(healthResult.result.audits) && !getModerationState().audits.length) {
      setModerationState({
        ...getModerationState(),
        audits: healthResult.result.audits,
      });
    }

    if (result.result.scope) {
      setApiScope(result.result.scope);
    }

    renderDashboardChatWidget();
    return result;
  }

  const {
    getApiScope, setApiScope, getApiThreads, setApiThreads, getPagination, setPagination,
    getOldestPayloadMessageCursor, getThreadSummarySyncTimer, setThreadSummarySyncTimer,
    getThreadSummaryLastRequestedAt, setThreadSummaryLastRequestedAt, getApiSyncTimer, setApiSyncTimer,
    getRealtimeSignature, setRealtimeSignature, getRealtimeChannel, setRealtimeChannel,
    getRealtimeStatus, setRealtimeStatus, setRealtimeLastEventAt, getRealtimeRecoveryTimer,
    setRealtimeRecoveryTimer, setChatApiSyncingStatus, setChatApiResultStatus, markThreadHydrated,
    unmarkThreadHydrated, getModerationState, setModerationState,
  } = createChatApiViewState({
    dashboardChatTeamThreadId, normalizeDashboardChatThreadId, dashboardChatModerationDefaultFilters,
    getDashboardApiPagination, setDashboardApiPagination, getDashboardApiScope, setDashboardApiScope,
    getDashboardApiThreads, setDashboardApiThreads, getDashboardHydratedThreadIds,
    setDashboardHydratedThreadIds, getDashboardChatApiThreadSummarySyncLastRequestedAt,
    setDashboardChatApiThreadSummarySyncLastRequestedAt, getDashboardChatApiThreadSummarySyncTimer,
    setDashboardChatApiThreadSummarySyncTimer, getDashboardChatApiSyncTimer,
    setDashboardChatApiSyncTimer, getDashboardChatRealtimeSignature, setDashboardChatRealtimeSignature,
    getDashboardChatRealtimeChannel, setDashboardChatRealtimeChannel, getDashboardChatRealtimeStatus,
    setDashboardChatRealtimeStatus, setDashboardChatRealtimeLastEventAt,
    getDashboardChatRealtimeRecoveryTimer, setDashboardChatRealtimeRecoveryTimer,
    getDashboardChatApiStatus, setDashboardChatApiStatus, getDashboardChatModerationState,
    setDashboardChatModerationState,
  });
  const {
    getDashboardSupabaseClient, handleDashboardChatRealtimeMessageChange,
    handleDashboardChatRealtimeRelatedChange, handleDashboardChatRealtimeStatus,
    setupDashboardChatRealtime,
  } = createChatApiRealtime({
    dashboardChatTeamThreadId, getDashboardChatCurrentViewState, getDashboardMessages,
    setDashboardMessages, getPlatformAuthStore, getCurrentAuthStore,
    syncDashboardChatWidgetNotificationCursor, renderDashboardChatWidget, platformNavigationController,
    win, getApiScope, getApiThreads, getRealtimeSignature, setRealtimeSignature, getRealtimeChannel,
    setRealtimeChannel, getRealtimeStatus, setRealtimeStatus, setRealtimeLastEventAt,
    getRealtimeRecoveryTimer, setRealtimeRecoveryTimer, queueDashboardChatThreadSummaryRefresh,
    queueDashboardChatCurrentViewRefresh, queueDashboardChatApiRefresh,
  });
  const {
    getDashboardChatPayloadThread, getDashboardChatPayloadMessages, updateDashboardChatApiThreads,
    applyDashboardChatApiPayload,
  } = createChatApiPayload({
    dashboardChatTeamThreadId, normalizeDashboardChatThreadId, getDashboardChatCurrentViewState,
    normalizeDashboardApiThread, mergeDashboardChatApiMessages, setApiScope, getApiThreads,
    setApiThreads, getPagination, setPagination, getModerationState, setModerationState,
    setupDashboardChatRealtime,
  });
  const {
    isDashboardChatHistoryLoading, fetchDashboardChatHistory, loadOlderDashboardChatMessagesWithApi,
    isDashboardChatPageScrollActive, setDashboardChatPageScroll,
  } = createChatApiHistory({
    dashboardChatTeamThreadId, normalizeDashboardChatThreadId, dashboardChatApiPageLimit,
    canFallbackDashboardChatApiResult, fetchDashboardChatApi, getDashboardChatThreadTypeForApi,
    renderDashboardChatWidget, logDashboardChatApiFailure, initialHistoryRequests, getPagination,
    getOldestPayloadMessageCursor, setChatApiSyncingStatus, setChatApiResultStatus, markThreadHydrated,
    unmarkThreadHydrated, getDashboardChatPayloadThread, getDashboardChatPayloadMessages,
    applyDashboardChatApiPayload, refreshDashboardChatFromApi,
  });

  return {
    updateDashboardChatApiThreads,
    applyDashboardChatApiPayload,
    refreshDashboardChatThreadSummariesFromApi,
    queueDashboardChatThreadSummaryRefresh,
    queueDashboardChatCurrentViewRefresh,
    refreshDashboardChatFromApi,
    isDashboardChatHistoryLoading,
    queueDashboardChatApiRefresh,
    loadOlderDashboardChatMessagesWithApi,
    isDashboardChatPageScrollActive,
    setDashboardChatPageScroll,
    loadDashboardChatModerationFromApi,
    getDashboardSupabaseClient,
    getDashboardAttachmentStorageRef,
    handleDashboardChatRealtimeMessageChange,
    handleDashboardChatRealtimeRelatedChange,
    handleDashboardChatRealtimeStatus,
    setupDashboardChatRealtime,
    getThreadSummarySyncTimer,
    getThreadSummaryLastRequestedAt,
  };
}
