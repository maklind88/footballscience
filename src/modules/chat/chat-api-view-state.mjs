export function createChatApiViewState({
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
}) {
  function getApiScope() {
    return getDashboardApiScope();
  }

  function setApiScope(nextScope) {
    return setDashboardApiScope(nextScope);
  }

  function getApiThreads() {
    return Array.isArray(getDashboardApiThreads()) ? getDashboardApiThreads() : [];
  }

  function setApiThreads(nextThreads = []) {
    setDashboardApiThreads(Array.isArray(nextThreads) ? nextThreads : []);
  }

  function getPagination() {
    const source = getDashboardApiPagination();
    return source && typeof source === "object" && !Array.isArray(source) ? source : {};
  }

  function setPagination(nextPagination = {}) {
    setDashboardApiPagination(nextPagination && typeof nextPagination === "object" && !Array.isArray(nextPagination) ? nextPagination : {});
  }

  function getOldestPayloadMessageCursor(messages = []) {
    let oldestCursor = "";
    let oldestMs = Number.POSITIVE_INFINITY;
    (Array.isArray(messages) ? messages : []).forEach((message) => {
      const cursor = String(message?.createdAt || message?.created_at || "").trim();
      if (!cursor) {
        return;
      }
      const cursorMs = Date.parse(cursor);
      if (Number.isFinite(cursorMs) && cursorMs < oldestMs) {
        oldestMs = cursorMs;
        oldestCursor = cursor;
      } else if (!oldestCursor) {
        oldestCursor = cursor;
      }
    });
    return oldestCursor;
  }

  function getThreadSummarySyncTimer() {
    const value = Number(getDashboardChatApiThreadSummarySyncTimer?.() || 0);
    return Number.isFinite(value) ? value : 0;
  }

  function setThreadSummarySyncTimer(value = 0) {
    setDashboardChatApiThreadSummarySyncTimer(Number(value) || 0);
  }

  function getThreadSummaryLastRequestedAt() {
    const value = Number(getDashboardChatApiThreadSummarySyncLastRequestedAt?.() || 0);
    return Number.isFinite(value) ? value : 0;
  }

  function setThreadSummaryLastRequestedAt(value = 0) {
    const nextValue = Number(value) || 0;
    setDashboardChatApiThreadSummarySyncLastRequestedAt(nextValue);
  }

  function getApiSyncTimer() {
    const value = Number(getDashboardChatApiSyncTimer?.() || 0);
    return Number.isFinite(value) ? value : 0;
  }

  function setApiSyncTimer(value = 0) {
    setDashboardChatApiSyncTimer(Number(value) || 0);
  }

  function getRealtimeSignature() {
    return String(getDashboardChatRealtimeSignature?.() || "");
  }

  function setRealtimeSignature(nextSignature) {
    setDashboardChatRealtimeSignature(String(nextSignature || ""));
  }

  function getRealtimeChannel() {
    return getDashboardChatRealtimeChannel?.() || null;
  }

  function setRealtimeChannel(nextChannel) {
    setDashboardChatRealtimeChannel(nextChannel || null);
  }

  function getRealtimeStatus() {
    return String(getDashboardChatRealtimeStatus?.() || "idle");
  }

  function setRealtimeStatus(nextStatus) {
    setDashboardChatRealtimeStatus(String(nextStatus || "idle"));
  }

  function setRealtimeLastEventAt(value = 0) {
    const nextValue = Number(value) || 0;
    setDashboardChatRealtimeLastEventAt(nextValue);
  }

  function getRealtimeRecoveryTimer() {
    const value = Number(getDashboardChatRealtimeRecoveryTimer?.() || 0);
    return Number.isFinite(value) ? value : 0;
  }

  function setRealtimeRecoveryTimer(value = 0) {
    setDashboardChatRealtimeRecoveryTimer(Number(value) || 0);
  }

  function getChatApiStatus() {
    const status = getDashboardChatApiStatus?.() || {};
    return status && typeof status === "object" && !Array.isArray(status) ? status : { key: "idle" };
  }

  function setChatApiStatus(nextStatus = {}) {
    setDashboardChatApiStatus({
      ...getChatApiStatus(),
      ...nextStatus,
      checkedAt: Date.now(),
    });
  }

  function setChatApiSyncingStatus(operation = "messages") {
    const label = operation === "threads" ? "Syncing conversations" : "Syncing chat";
    const detail = operation === "threads" ? "Loading the latest chat list." : "Loading the latest messages.";
    setChatApiStatus({ key: "syncing", label, detail, operation, retryable: false, status: 0 });
  }

  function setChatApiResultStatus(result = {}, operation = "messages") {
    if (result?.skipped) {
      return;
    }

    if (result?.ok) {
      setChatApiStatus({
        key: "ready",
        label: "Chat synced",
        detail: operation === "threads" ? "Conversation list is up to date." : "Messages are up to date.",
        operation,
        retryable: false,
        status: Number(result.status || 200) || 200,
      });
      return;
    }

    const statusCode = Number(result?.status || 0) || 0;
    const reason = String(result?.reason || result?.message || "").trim();
    const retryable = Boolean(result?.retryable || statusCode === 0 || statusCode === 429 || statusCode >= 500);
    const key =
      statusCode === 401 || statusCode === 403
        ? "auth"
        : statusCode === 429
          ? "rate-limited"
          : statusCode >= 500
            ? "server-error"
            : statusCode === 0 || retryable
              ? "offline"
              : "error";
    const label = {
      auth: "Chat needs sign-in",
      "rate-limited": "Chat is slowing down",
      "server-error": "Chat server issue",
      offline: "Chat connection issue",
      error: "Chat could not sync",
    }[key] || "Chat could not sync";
    const fallbackDetail = retryable
      ? "Retrying automatically. You can also retry now."
      : "Open the menu and retry when the session is ready.";
    setChatApiStatus({
      key,
      label,
      detail: reason || fallbackDetail,
      operation,
      retryable,
      status: statusCode,
    });
  }

  function getHydratedThreadIds() {
    const hydrated = getDashboardHydratedThreadIds?.();
    return hydrated instanceof Set ? hydrated : new Set();
  }

  function setHydratedThreadIds(nextValue = new Set()) {
    if (nextValue instanceof Set) {
      setDashboardHydratedThreadIds(nextValue);
      return;
    }
    const nextSet = new Set(Array.isArray(nextValue) ? nextValue : []);
    setDashboardHydratedThreadIds(nextSet);
  }

  function markThreadHydrated(threadId = "") {
    const hydrated = getHydratedThreadIds();
    const nextSet = new Set(hydrated);
    nextSet.add(normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId));
    setHydratedThreadIds(nextSet);
  }

  function unmarkThreadHydrated(threadId = "") {
    const hydrated = getHydratedThreadIds();
    const nextSet = new Set(hydrated);
    nextSet.delete(normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId));
    setHydratedThreadIds(nextSet);
  }

  function getModerationState() {
    const fallback = { loading: false, audits: [], failedUploads: [], retentionPolicy: null, health: null, filters: dashboardChatModerationDefaultFilters, error: "" };
    const state = getDashboardChatModerationState?.() || {};
    return { ...fallback, ...state };
  }

  function setModerationState(nextState) {
    setDashboardChatModerationState?.({ ...nextState });
  }

  return {
    getApiScope, setApiScope, getApiThreads, setApiThreads, getPagination, setPagination,
    getOldestPayloadMessageCursor, getThreadSummarySyncTimer, setThreadSummarySyncTimer,
    getThreadSummaryLastRequestedAt, setThreadSummaryLastRequestedAt, getApiSyncTimer, setApiSyncTimer,
    getRealtimeSignature, setRealtimeSignature, getRealtimeChannel, setRealtimeChannel,
    getRealtimeStatus, setRealtimeStatus, setRealtimeLastEventAt, getRealtimeRecoveryTimer,
    setRealtimeRecoveryTimer, setChatApiSyncingStatus, setChatApiResultStatus, markThreadHydrated,
    unmarkThreadHydrated, getModerationState, setModerationState,
  };
}
