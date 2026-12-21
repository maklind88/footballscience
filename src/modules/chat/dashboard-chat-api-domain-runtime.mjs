import { createChatApiRecords } from "./chat-api-records.mjs";

function isLocalHost(hostname = "") {
  const normalized = String(hostname).trim().toLowerCase();
  return normalized === "localhost" || normalized === "127.0.0.1" || normalized === "::1" || normalized.endsWith(".localhost");
}

const activeChatReadQueryKey = "__activeChatRead";
const forceNetworkReadQueryKey = "__forceNetwork";
const activeChatReadHeader = "X-FootballScience-Chat-Active";

export function createDashboardChatApiDomainRuntime(dependencies = {}) {
  const {
    dashboardChatAdvancedThreadTemplates = () => [],
    getDashboardChatAdvancedThreadTemplates = null,
    dashboardChatTeamThreadId = "team",
    dashboardChatThreadSettings = null,
    getDashboardChatApiThreads = () => [],
    getDashboardChatThreadParticipants,
    getDashboardChatTeamChatTitle = () => "Team Chat",
    getCurrentPlatformUser = () => null,
    normalizeDashboardChatThreadId = (threadId, fallbackThreadId) => {
      const normalized = String(threadId || "").trim();
      const fallback = String(fallbackThreadId || dashboardChatTeamThreadId).trim() || dashboardChatTeamThreadId;
      return normalized || fallback;
    },
    normalizeDashboardMessage = (message = {}) => message,
    getDashboardMessageIdentityKeys = () => [],
    getDashboardMessageCreatedAtMs = () => 0,
    getPlatformAuthStore = () => null,
    withUiTimeout = (promise) => Promise.resolve(promise),
    win = typeof globalThis !== "undefined" ? globalThis : {},
    fetchImpl = (...args) => {
      if (typeof globalThis.fetch !== "function") {
        throw new Error("fetch is not available for dashboard chat API domain runtime.");
      }
      return globalThis.fetch(...args);
    },
    chatApiReadDedupeWindowMs = 2000,
    chatApiReadMinimumGapMs = 1000,
  } = dependencies;
  const dashboardChatApiBackoffMs = 60 * 1000;
  const dashboardChatApiReadDedupeWindowMs = Math.max(0, Number(chatApiReadDedupeWindowMs) || 0);
  const dashboardChatApiReadMinimumGapMs = Math.max(0, Number(chatApiReadMinimumGapMs) || 0);
  const dashboardChatApiReadCacheMaxEntries = 40;
  const dashboardChatApiReadRequests = new Map();
  let dashboardChatApiWriteRevision = 0;
  let dashboardChatApiBackoffUntil = 0;
  let dashboardChatApiBackoffStatus = 503;
  let dashboardChatApiBackoffReason = "Chat API is backing off while the platform data service recovers.";
  let dashboardChatApiReadLastStartedAt = 0;
  let dashboardChatApiReadGate = Promise.resolve();

  function getAdvancedThreadTemplates() {
    const source =
      typeof getDashboardChatAdvancedThreadTemplates === "function"
        ? getDashboardChatAdvancedThreadTemplates()
        : typeof dashboardChatAdvancedThreadTemplates === "function"
          ? dashboardChatAdvancedThreadTemplates()
          : dashboardChatAdvancedThreadTemplates;
    return Array.isArray(source) ? source : [];
  }

  function getThreadSettingsStore() {
    return typeof dashboardChatThreadSettings === "function" ? dashboardChatThreadSettings() : dashboardChatThreadSettings;
  }

  function getRetryAfterMs(response = null) {
    const rawValue = String(response?.headers?.get?.("Retry-After") || "").trim();
    if (!rawValue) {
      return 0;
    }
    const seconds = Number(rawValue);
    if (Number.isFinite(seconds) && seconds >= 0) {
      return seconds * 1000;
    }
    const retryAt = Date.parse(rawValue);
    return Number.isFinite(retryAt) ? Math.max(0, retryAt - Date.now()) : 0;
  }

  function markDashboardChatApiBackoff(durationMs = dashboardChatApiBackoffMs, status = 503, reason = "") {
    dashboardChatApiBackoffUntil = Date.now() + Math.max(1000, Number(durationMs) || dashboardChatApiBackoffMs);
    dashboardChatApiBackoffStatus = Number(status) || 503;
    dashboardChatApiBackoffReason = String(reason || "Chat API is backing off while the platform data service recovers.");
  }

  function clearDashboardChatApiBackoff() {
    dashboardChatApiBackoffUntil = 0;
    dashboardChatApiBackoffStatus = 503;
    dashboardChatApiBackoffReason = "Chat API is backing off while the platform data service recovers.";
  }

  function getDashboardChatApiBackoffResult() {
    const remainingMs = dashboardChatApiBackoffUntil - Date.now();
    if (remainingMs <= 0) {
      return null;
    }
    return {
      ok: false,
      status: dashboardChatApiBackoffStatus,
      reason: dashboardChatApiBackoffReason,
      retryable: true,
      backoffMs: remainingMs,
    };
  }

  function getDashboardChatPublicReadQuery(query = {}) {
    const publicQuery = { ...(query || {}) };
    delete publicQuery[activeChatReadQueryKey];
    delete publicQuery[forceNetworkReadQueryKey];
    delete publicQuery.forceNetwork;
    return publicQuery;
  }

  function buildDashboardChatApiReadParams(query = {}) {
    const params = new URLSearchParams();
    Object.entries(getDashboardChatPublicReadQuery(query))
      .sort(([firstKey], [secondKey]) => String(firstKey).localeCompare(String(secondKey)))
      .forEach(([key, value]) => {
        if (value !== undefined && value !== null && String(value).trim()) {
          params.set(key, String(value));
        }
      });
    return params;
  }

  function getDashboardChatApiReadCacheKey(query = {}) {
    const actorId = String(getCurrentPlatformUser()?.id || "").trim() || "anonymous";
    return `${actorId}:${buildDashboardChatApiReadParams(query).toString()}`;
  }

  function cloneDashboardChatApiReadResult(result = {}) {
    return result && typeof result === "object" ? { ...result } : result;
  }

  function pruneDashboardChatApiReadRequests(nowMs = Date.now()) {
    if (dashboardChatApiReadRequests.size <= dashboardChatApiReadCacheMaxEntries) {
      return;
    }
    for (const [key, entry] of dashboardChatApiReadRequests.entries()) {
      if (!entry?.inFlight && (!entry?.expiresAt || entry.expiresAt <= nowMs)) {
        dashboardChatApiReadRequests.delete(key);
      }
    }
  }

  function waitForDashboardChatApiReadDelay(delayMs = 0) {
    const normalizedDelay = Math.max(0, Number(delayMs) || 0);
    if (!normalizedDelay) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      win.setTimeout(resolve, normalizedDelay);
    });
  }

  function waitForDashboardChatApiReadBudget() {
    const previousGate = dashboardChatApiReadGate.catch(() => {});
    const nextGate = previousGate.then(async () => {
      const elapsedMs = Date.now() - Number(dashboardChatApiReadLastStartedAt || 0);
      const delayMs = Math.max(0, dashboardChatApiReadMinimumGapMs - elapsedMs);
      await waitForDashboardChatApiReadDelay(delayMs);
      dashboardChatApiReadLastStartedAt = Date.now();
    });
    dashboardChatApiReadGate = nextGate.catch(() => {});
    return nextGate;
  }

  function getDashboardChatThreadTypeForApi(threadId) {
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    if (normalizedThreadId === dashboardChatTeamThreadId) {
      return "team";
    }
    if (normalizedThreadId.startsWith("group-") || normalizedThreadId.startsWith("group:")) {
      return "group";
    }
    const template = getAdvancedThreadTemplates().find((candidate) => candidate.key === normalizedThreadId);
    return template?.type || "dm";
  }

  function getDashboardChatPublicThreadId(rawThreadId = "") {
    const threadId = String(rawThreadId || "").trim();
    if (!threadId) {
      return "";
    }

    const sanitizedThreadId = threadId.replace(/[^a-zA-Z0-9_.:-]/g, "-");
    const templateKeys = new Set(getAdvancedThreadTemplates().map((template) => template?.key).filter(Boolean));
    if (
      threadId === dashboardChatTeamThreadId ||
      threadId.startsWith("dm:") ||
      sanitizedThreadId.startsWith("group-") ||
      sanitizedThreadId.startsWith("group:") ||
      templateKeys.has(threadId) ||
      templateKeys.has(sanitizedThreadId)
    ) {
      return normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    }

    return "";
  }

  function getDashboardChatParticipantIdsForApi(threadId) {
    return (getDashboardChatThreadParticipants(threadId) || [])
      .map((user) => user?.id)
      .filter(Boolean);
  }

  async function getDashboardChatApiAccessToken() {
    if (win.platformAuthReadyPromise instanceof Promise) {
      try {
        await win.platformAuthReadyPromise;
      } catch {
        // noop
      }
    }

    const authStore = getPlatformAuthStore();
    if (typeof authStore?.getAccessToken !== "function") {
      return "";
    }

    try {
      return String((await authStore.getAccessToken()) || "").trim();
    } catch {
      return "";
    }
  }

  async function sendDashboardChatApiAction(payload = {}) {
    const isTyping = payload.action === "setTyping";
    let token = "";
    try {
      token = await withUiTimeout(
        getDashboardChatApiAccessToken(),
        isTyping ? 2000 : 8000,
        "Chat session check took too long. Try again."
      );
    } catch (error) {
      return {
        ok: false,
        status: 0,
        reason: error?.message || "Chat session check took too long. Try again.",
        retryable: true,
      };
    }

    if (!token) {
      return { ok: false, status: 401, reason: "Chat API requires an authenticated session." };
    }

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timeoutId = 0;
    try {
      if (controller) {
        timeoutId = win.setTimeout(() => controller.abort(), isTyping ? 2500 : 15000);
      }

      const response = await fetchImpl(isTyping ? "/api/chat?intent=typing" : "/api/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
        signal: controller?.signal,
      });

      const responseText = await response.text();
      let result = {};
      if (responseText) {
        try {
          result = JSON.parse(responseText);
        } catch {
          result = { reason: responseText.slice(0, 240) };
        }
      }

      if (!response.ok || result?.ok === false) {
        const reason = result?.reason || result?.message || `Chat API failed (${response.status}).`;
        if (!isTyping && (response.status === 429 || response.status >= 500)) {
          markDashboardChatApiBackoff(
            getRetryAfterMs(response) || (response.status === 429 ? 15 * 1000 : dashboardChatApiBackoffMs),
            response.status,
            reason
          );
        }
        return {
          ok: false,
          status: response.status,
          reason,
          retryable: response.status >= 500,
        };
      }

      if (!isTyping) {
        clearDashboardChatApiBackoff();
        dashboardChatApiWriteRevision += 1;
        dashboardChatApiReadRequests.clear();
      }
      return { ok: true, status: response.status, result };
    } catch (error) {
      const timedOut = error?.name === "AbortError";
      if (!isTyping) markDashboardChatApiBackoff();
      return {
        ok: false,
        status: 0,
        reason: timedOut ? "Chat API timed out. Try again." : error?.message || "Chat API could not be reached.",
        retryable: true,
      };
    } finally {
      if (timeoutId) {
        win.clearTimeout(timeoutId);
      }
    }
  }

  async function fetchDashboardChatApi(query = {}) {
    const backoffResult = getDashboardChatApiBackoffResult();
    if (backoffResult) {
      return backoffResult;
    }

    let token = "";
    try {
      token = await withUiTimeout(
        getDashboardChatApiAccessToken(),
        8000,
        "Chat session check took too long. Try again."
      );
    } catch (error) {
      markDashboardChatApiBackoff();
      return {
        ok: false,
        status: 0,
        reason: error?.message || "Chat session check took too long. Try again.",
        retryable: true,
      };
    }
    if (!token) {
      return { ok: false, status: 401, reason: "Chat API requires an authenticated session." };
    }

    const activeChatRead = Boolean(query?.[activeChatReadQueryKey]);
    const forceNetworkRead = Boolean(query?.[forceNetworkReadQueryKey] || query?.forceNetwork);
    const params = buildDashboardChatApiReadParams(query);
    const readCacheKey = getDashboardChatApiReadCacheKey(query);
    const nowMs = Date.now();
    const cachedRequest = dashboardChatApiReadRequests.get(readCacheKey);
    if (!forceNetworkRead && cachedRequest?.inFlight) {
      return cachedRequest.inFlight;
    }
    if (!forceNetworkRead && cachedRequest?.result?.ok && cachedRequest.expiresAt > nowMs) {
      return cloneDashboardChatApiReadResult(cachedRequest.result);
    }

    const controller = typeof AbortController === "function" ? new AbortController() : null;
    let timeoutId = 0;
    const readRevision = dashboardChatApiWriteRevision;
    const requestPromise = (async () => {
      try {
        await waitForDashboardChatApiReadBudget();
        if (controller) {
          timeoutId = win.setTimeout(() => controller.abort(), 15000);
        }

        const response = await fetchImpl(`/api/chat${params.toString() ? `?${params.toString()}` : ""}`, {
          method: "GET",
          headers: {
            Authorization: `Bearer ${token}`,
            ...(activeChatRead ? { [activeChatReadHeader]: "1" } : {}),
          },
          cache: "no-store",
          signal: controller?.signal,
        });

        const responseText = await response.text();
        let result = {};
        if (responseText) {
          try {
            result = JSON.parse(responseText);
          } catch {
            result = { reason: responseText.slice(0, 240) };
          }
        }

        if (!response.ok || result?.ok === false) {
          const reason = result?.reason || result?.message || `Chat API failed (${response.status}).`;
          if (response.status === 429 || response.status >= 500) {
            markDashboardChatApiBackoff(
              getRetryAfterMs(response) || (response.status === 429 ? 15 * 1000 : dashboardChatApiBackoffMs),
              response.status,
              reason
            );
          }
          return {
            ok: false,
            status: response.status,
            reason,
          };
        }

        clearDashboardChatApiBackoff();
        // Never let a read started before a successful write restore stale data.
        if (readRevision !== dashboardChatApiWriteRevision) {
          return fetchDashboardChatApi(query);
        }
        return { ok: true, status: response.status, result };
      } catch (error) {
        const timedOut = error?.name === "AbortError";
        markDashboardChatApiBackoff();
        return {
          ok: false,
          status: 0,
          reason: timedOut ? "Chat API timed out. Try again." : error?.message || "Chat API could not be reached.",
          retryable: true,
        };
      } finally {
        if (timeoutId) {
          win.clearTimeout(timeoutId);
        }
      }
    })();

    dashboardChatApiReadRequests.set(readCacheKey, { inFlight: requestPromise, expiresAt: 0, result: null });
    requestPromise.then((result) => {
      if (dashboardChatApiReadRequests.get(readCacheKey)?.inFlight !== requestPromise) {
        return;
      }
      if (result?.ok) {
        const resolvedAt = Date.now();
        dashboardChatApiReadRequests.set(readCacheKey, {
          inFlight: null,
          result,
          resolvedAt,
          expiresAt: resolvedAt + dashboardChatApiReadDedupeWindowMs,
        });
        pruneDashboardChatApiReadRequests(resolvedAt);
        return;
      }
      if (dashboardChatApiReadRequests.get(readCacheKey)?.inFlight === requestPromise) {
        dashboardChatApiReadRequests.delete(readCacheKey);
      }
    });

    return requestPromise;
  }

  function canFallbackDashboardChatApiResult(result = {}) {
    const host = win.location?.hostname || "";
    const isLocal = isLocalHost(host);
    const isDevAuth = Boolean(getPlatformAuthStore()?.isDevMode?.());
    return Boolean(isLocal && isDevAuth && (result.status === 401 || result.retryable));
  }

  function logDashboardChatApiFailure(action, result = {}) {
    if (Number(result.status || 0) === 429) {
      return;
    }
    console.warn(`Chat action ${action} was not saved through /api/chat.`, result.reason || result.status || result);
  }

  const {
    normalizeDashboardApiParticipant, normalizeDashboardApiActionItem,
    normalizeDashboardApiMessageDelivery, normalizeDashboardApiThread, normalizeDashboardApiMessage,
  } = createChatApiRecords({
    dashboardChatTeamThreadId, getDashboardChatTeamChatTitle, normalizeDashboardChatThreadId,
    normalizeDashboardMessage, getAdvancedThreadTemplates, getThreadSettingsStore,
    getDashboardChatPublicThreadId,
  });

  return {
    canFallbackDashboardChatApiResult,
    fetchDashboardChatApi,
    getDashboardChatApiAccessToken,
    getDashboardChatApiThreads,
    getDashboardChatParticipantIdsForApi,
    getDashboardChatThreadTypeForApi,
    getDashboardMessageCreatedAtMs,
    getDashboardMessageIdentityKeys,
    logDashboardChatApiFailure,
    normalizeDashboardApiMessage,
    normalizeDashboardApiMessageDelivery,
    normalizeDashboardApiActionItem,
    normalizeDashboardApiParticipant,
    normalizeDashboardApiThread,
    sendDashboardChatApiAction,
  };
}
