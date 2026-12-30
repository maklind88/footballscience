const clientConfigEndpoint = "/api/client-config";
const pushSubscriptionEndpoint = "/api/push-subscriptions";
const defaultStatusCacheMs = 60 * 1000;
const defaultStatusErrorBackoffMs = 2 * 60 * 1000;
const defaultSubscriptionRefreshCooldownMs = 5 * 60 * 1000;
const pushRequestTimeoutMs = 12_000;

function pushRequestSignal() {
  return globalThis.AbortSignal?.timeout?.(pushRequestTimeoutMs);
}

function normalizeString(value, maxLength = 240) {
  return String(value || "").trim().slice(0, maxLength);
}

function isIosLike(win) {
  const navigatorRef = win?.navigator || {};
  const ua = String(navigatorRef.userAgent || "");
  return /iphone|ipad|ipod/i.test(ua) || (navigatorRef.platform === "MacIntel" && Number(navigatorRef.maxTouchPoints || 0) > 1);
}

function isStandalone(win) {
  return Boolean(
    win?.matchMedia?.("(display-mode: standalone)")?.matches ||
      win?.navigator?.standalone === true
  );
}

function base64UrlToUint8Array(value = "") {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = `${value}${padding}`.replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let index = 0; index < rawData.length; index += 1) {
    output[index] = rawData.charCodeAt(index);
  }
  return output;
}

async function parseJsonResponse(response) {
  const text = await response.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { reason: text };
  }
}

// Listen before the POST. The push may arrive while the server is still
// recording the provider response. No timers run outside a manual test.
function observeDeviceTest(win, registration) {
  const testId = win.crypto?.randomUUID?.();
  const tag = `footballscience-chat-push-test-${testId}`;
  let channel;
  let timer;
  let listTimer;
  try {
    if (testId) channel = new win.BroadcastChannel(tag);
  } catch {} // Some browsers support only the notification list.
  const receipt = new Promise(resolve => {
    if (channel) channel.onmessage = ({ data }) => {
      if (data === "accepted" || data === "rejected") resolve(data);
    };
  });
  return {
    testId,
    async wait() {
      if (!testId || (!channel && !registration.getNotifications)) return "unknown";
      const fallback = new Promise(resolve => {
        timer = win.setTimeout(() => resolve("unknown"), 8000);
        if (!registration.getNotifications) return;
        // An older worker can display the new tag without sending a receipt.
        listTimer = win.setTimeout(async () => {
          try {
            const entries = await registration.getNotifications({ tag });
            if (entries.some(entry => entry.tag === tag)) resolve("accepted");
          } catch {} // Leave the deadline in place.
        }, 4000);
      });
      return Promise.race([receipt, fallback]);
    },
    close() {
      if (timer !== undefined) win.clearTimeout(timer);
      if (listTimer !== undefined) win.clearTimeout(listTimer);
      channel?.close();
    },
  };
}

export function createChatPushClient(options = {}) {
  const win = options.win || (typeof window !== "undefined" ? window : null);
  const fetchImpl = options.fetchImpl || win?.fetch?.bind(win);
  const getAuthStore = options.getAuthStore || (() => win?.platformAuthStore || null);
  const getCurrentActorId = options.getCurrentActorId || (() => getAuthStore()?.getCurrentUser?.()?.id || "");
  const getChatScope = options.getChatScope || (() => ({}));
  const getAssetVersion = options.getAssetVersion || (() => win?.__assetVersion || Date.now());
  const showToast = options.showToast || (() => {});
  const nowMs = typeof options.now === "function" ? options.now : () => Date.now();
  const statusCacheMs = Math.max(0, Number(options.statusCacheMs ?? defaultStatusCacheMs) || defaultStatusCacheMs);
  const statusErrorBackoffMs = Math.max(0, Number(options.statusErrorBackoffMs ?? defaultStatusErrorBackoffMs) || defaultStatusErrorBackoffMs);
  const refreshCooldownMs = Math.max(
    0,
    Number(options.subscriptionRefreshCooldownMs ?? defaultSubscriptionRefreshCooldownMs) ||
      defaultSubscriptionRefreshCooldownMs
  );

  let cachedConfig = null;
  let refreshInFlight = null;
  let statusInFlight = null;
  let statusActorId = "";
  let cachedStatus = null;
  let cachedStatusAt = 0;
  let lastStatusErrorAt = 0;
  let lastRefreshAt = 0;
  let lastRefreshSignature = "";
  let lastRefreshResult = null;

  function supported() {
    return Boolean(
      win &&
        win.isSecureContext !== false &&
        "serviceWorker" in win.navigator &&
        "PushManager" in win &&
        "Notification" in win &&
        typeof fetchImpl === "function"
    );
  }

  function platformHint() {
    if (isIosLike(win) && !isStandalone(win)) {
      return "On iPhone/iPad, add Football Science to the Home Screen to receive push when the app is closed.";
    }
    return "";
  }

  async function readConfig({ force = false } = {}) {
    if (cachedConfig && !force) return cachedConfig;
    const response = await fetchImpl(`${clientConfigEndpoint}?push=${Date.now()}`, {
      cache: "no-store",
      credentials: "omit",
      signal: pushRequestSignal(),
    });
    const payload = await parseJsonResponse(response);
    cachedConfig = payload?.chatPush || { enabled: false, publicKey: "" };
    return cachedConfig;
  }

  async function getAccessToken() {
    const authStore = getAuthStore();
    if (typeof authStore?.getAccessToken === "function") {
      return normalizeString(await authStore.getAccessToken(), 4096);
    }
    return "";
  }

  function cloneStatusResult(value = {}) {
    if (!value || typeof value !== "object") return value;
    return {
      ...value,
      serverSubscriptions: Array.isArray(value.serverSubscriptions)
        ? value.serverSubscriptions.map((subscription) => ({ ...subscription }))
        : [],
    };
  }

  function rememberStatusResult(result = {}) {
    cachedStatus = cloneStatusResult(result);
    cachedStatusAt = nowMs();
    return cloneStatusResult(cachedStatus);
  }

  function clearStatusCache() {
    cachedStatus = null;
    cachedStatusAt = 0;
    lastStatusErrorAt = 0;
  }

  function readScopeSignature() {
    const scope = getChatScope() || {};
    return [
      normalizeString(scope.organizationId || scope.organization_id || "", 120),
      normalizeString(scope.teamId || scope.team_id || "", 120),
    ].join(":");
  }

  function shouldUseCachedStatus(force = false) {
    if (force || !cachedStatus || statusCacheMs <= 0) {
      return false;
    }
    return nowMs() - cachedStatusAt < statusCacheMs;
  }

  function shouldBackoffStatus(force = false) {
    if (force || !cachedStatus || statusErrorBackoffMs <= 0 || !lastStatusErrorAt) {
      return false;
    }
    return nowMs() - lastStatusErrorAt < statusErrorBackoffMs;
  }

  async function apiRequest(method, body = null, actorId = getCurrentActorId()) {
    const token = await getAccessToken();
    if (actorId !== getCurrentActorId()) throw new Error("The signed-in account changed. Try again.");
    if (!token) {
      throw new Error("You must be signed in to manage push notifications.");
    }
    const response = await fetchImpl(pushSubscriptionEndpoint, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: pushRequestSignal(),
    });
    const payload = await parseJsonResponse(response);
    if (!response.ok || payload?.ok === false) {
      throw Object.assign(new Error(payload?.reason || "Push notification request failed."), { status: response.status });
    }
    return payload;
  }

  async function registerServiceWorker() {
    const registration = await win.navigator.serviceWorker.register(
      `/footballscience-sw.js?v=${encodeURIComponent(String(getAssetVersion()))}`,
      { scope: "/", updateViaCache: "none" }
    );
    await win.navigator.serviceWorker.ready;
    return registration;
  }

  async function currentRegistration() {
    if (!supported()) return null;
    return await win.navigator.serviceWorker.getRegistration("/") || registerServiceWorker();
  }

  async function currentSubscription() {
    const registration = await currentRegistration();
    return registration?.pushManager?.getSubscription?.() || null;
  }

  async function subscribe(notificationLevel = "all") {
    if (!supported()) {
      return { ok: false, reason: "This browser does not support Web Push notifications.", hint: platformHint() };
    }
    const actorId = getCurrentActorId();
    const permission = win.Notification.permission === "default"
      ? await win.Notification.requestPermission() : win.Notification.permission;
    if (permission !== "granted") {
      const reason = permission === "denied"
        ? "Notifications are blocked in this browser. Allow notifications for footballscience.xyz in browser settings, then test again."
        : "Notifications were not allowed. Allow notifications to receive them outside the platform.";
      return { ok: false, reason, permission, hint: platformHint() };
    }
    const config = await readConfig({ force: true });
    if (!config?.enabled || !config?.publicKey) {
      return { ok: false, reason: "Push notifications are not configured on the server.", hint: platformHint() };
    }
    const registration = await registerServiceWorker();
    const existing = await registration.pushManager.getSubscription();
    const subscription = existing || await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: base64UrlToUint8Array(config.publicKey),
    });
    const scope = getChatScope() || {};
    await apiRequest("POST", {
      action: "subscribe",
      subscription: subscription.toJSON(),
      permission,
      notificationLevel,
      platform: isIosLike(win) ? "ios-web" : "web",
      swScope: registration.scope,
      organizationId: scope.organizationId || scope.organization_id || "",
      teamId: scope.teamId || scope.team_id || "",
    }, actorId);
    clearStatusCache();
    return { ok: true, permission, hint: platformHint() };
  }

  async function sendTest(notificationLevel = "all") {
    const subscribeResult = await subscribe(notificationLevel);
    if (!subscribeResult?.ok) {
      return subscribeResult;
    }
    return sendDeviceTest();
  }

  async function sendDeviceTest() {
    const actorId = getCurrentActorId();
    const registration = await currentRegistration();
    const subscription = await registration?.pushManager?.getSubscription?.();
    if (!subscription) return { ok: false, reason: "Enable notifications on this device first." };
    const probe = observeDeviceTest(win, registration);
    try {
      const payload = await apiRequest("POST", {
        action: "test-device", endpoint: subscription.endpoint, testId: probe.testId,
      }, actorId);
      if (!payload?.ok || payload.sent !== 1) return { ok: false, reason: "The push service did not accept the test." };
      const delivery = await probe.wait();
      if (actorId !== getCurrentActorId()) return { ok: false, reason: "The signed-in account changed." };
      const message = delivery === "accepted" ? "This browser accepted the test notification."
        : delivery === "rejected" ? "The test arrived, but this browser could not display it."
        : "No confirmation from this browser. The push service accepted the test.";
      return { ...payload, delivery, message, hint: platformHint() };
    } finally {
      probe.close();
    }
  }

  async function scheduleDeviceTest() {
    const actorId = getCurrentActorId();
    const subscription = await currentSubscription();
    if (!subscription?.endpoint) return { ok: false, reason: "Enable notifications on this device first." };
    const result = await apiRequest("POST", {
      action: "test-device-delayed", endpoint: subscription.endpoint,
    }, actorId);
    if (actorId !== getCurrentActorId()) return { ok: false, reason: "The signed-in account changed." };
    if (result?.ok !== true || result.delaySeconds !== 20) {
      return { ok: false, reason: "The test could not be scheduled." };
    }
    return { ok: true, message: "Test scheduled for this device in 20 seconds." };
  }

  async function testLocalDisplay() {
    const actorId = getCurrentActorId();
    const registration = await currentRegistration();
    if (!registration?.showNotification || actorId !== getCurrentActorId() || win.Notification.permission !== "granted") {
      return { ok: false, reason: "This browser cannot display notifications right now." };
    }
    try {
      await registration.showNotification("Football Science · 🔔 Test", {
        body: "Local display test only. No push was sent.",
        icon: "/assets/staff-alerts/reminder.png",
        badge: "/assets/football-science-mark.png",
        data: { url: "/?workspace=home" },
      });
      return { ok: true, message: "Local display test only. This browser accepted the notification." };
    } catch {
      return { ok: false, reason: "This browser could not display the local test." };
    }
  }

  async function disableThisDevice() {
    const actorId = getCurrentActorId();
    const subscription = await currentSubscription();
    if (!subscription) return { ok: true };
    await apiRequest("POST", { action: "unsubscribe", endpoint: subscription.endpoint }, actorId);
    if (!await subscription.unsubscribe() && await currentSubscription()) {
      throw new Error("The browser could not remove this device. Try again or turn off notifications in browser settings.");
    }
    clearStatusCache();
    return { ok: true };
  }

  async function findRegisteredDevice(subscription, registrations) {
    if (!subscription?.endpoint || !win.crypto?.subtle) return null;
    const bytes = new TextEncoder().encode(subscription.endpoint);
    const digest = new Uint8Array(await win.crypto.subtle.digest("SHA-256", bytes));
    const hash = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
    return registrations.find(device => device.endpoint_hash === hash) || null;
  }

  async function unsubscribe() {
    const subscription = await currentSubscription();
    if (subscription) {
      await apiRequest("POST", { action: "unsubscribe", subscription: subscription.toJSON() }).catch(() => null);
      await subscription.unsubscribe().catch(() => false);
    } else {
      await apiRequest("POST", { action: "unsubscribe" }).catch(() => null);
    }
    clearStatusCache();
    return { ok: true };
  }

  async function status({ force = false } = {}) {
    const actorId = getCurrentActorId();
    if (statusActorId !== actorId) {
      clearStatusCache();
      statusInFlight = null;
      statusActorId = actorId;
    }
    if (shouldUseCachedStatus(force) || shouldBackoffStatus(force)) {
      return cloneStatusResult(cachedStatus);
    }
    if (statusInFlight) {
      return statusInFlight;
    }
    const check = (async () => {
      const subscription = await currentSubscription().catch(() => null);
      let serverStatus = null;
      let statusError = null;
      try {
        serverStatus = await apiRequest("GET", null, actorId);
      } catch (error) {
        statusError = error;
      }
      const serverSubscriptions = Array.isArray(serverStatus?.subscriptions) ? serverStatus.subscriptions : [];
      const device = await findRegisteredDevice(subscription, serverSubscriptions).catch(() => null);
      if (actorId !== getCurrentActorId()) return { ok: false, reason: "The signed-in account changed. Try again." };
      lastStatusErrorAt = statusError ? nowMs() : 0;
      return rememberStatusResult({
        ok: !statusError,
        status: statusError ? "error" : "ok",
        reason: statusError?.message || "",
        supported: supported(),
        permission: win?.Notification?.permission || "unsupported",
        subscribed: Boolean(subscription),
        serverConfigured: Boolean(serverStatus?.configured),
        staffReminders: serverStatus?.staffReminders === true,
        delayedDeviceTest: serverStatus?.delayedDeviceTest === true,
        serverSubscriptions,
        registeredHere: Boolean(device),
        deviceId: device?.id || "",
        hint: platformHint(),
      });
    })().finally(() => {
      if (statusInFlight === check) statusInFlight = null;
    });
    statusInFlight = check;
    return check;
  }

  async function refreshExistingSubscription(notificationLevel = "all", { force = false } = {}) {
    if (refreshInFlight) return refreshInFlight;
    refreshInFlight = (async () => {
      if (!supported() || win.Notification.permission !== "granted") {
        return { ok: false };
      }
      const subscription = await currentSubscription();
      if (!subscription) {
        return { ok: false };
      }
      const signature = [
        normalizeString(notificationLevel || "all", 40),
        readScopeSignature(),
        normalizeString(subscription.endpoint || "", 2048),
      ].join("|");
      if (
        !force &&
        lastRefreshResult &&
        lastRefreshSignature === signature &&
        refreshCooldownMs > 0 &&
        nowMs() - lastRefreshAt < refreshCooldownMs
      ) {
        return { ...lastRefreshResult, cached: true };
      }
      const scope = getChatScope() || {};
      let result = { ok: true };
      try {
        await apiRequest("POST", {
          action: "subscribe",
          subscription: subscription.toJSON(),
          permission: "granted",
          notificationLevel,
          organizationId: scope.organizationId || scope.organization_id || "",
          teamId: scope.teamId || scope.team_id || "",
        });
      } catch (error) {
        result = { ok: false, reason: error?.message || "Push subscription refresh failed." };
      }
      lastRefreshSignature = signature;
      lastRefreshAt = nowMs();
      lastRefreshResult = result;
      if (result.ok) {
        clearStatusCache();
      }
      return result;
    })().finally(() => {
      refreshInFlight = null;
    });
    return refreshInFlight;
  }

  async function toggleFromNotificationLevel(nextLevel) {
    if (nextLevel === "muted") {
      const subscription = await currentSubscription();
      const result = subscription ? await refreshExistingSubscription("muted", { force: true }) : { ok: true };
      if (result.ok) showToast("Chat notifications muted.");
      return { ...result, enabled: false };
    }
    const result = await subscribe(nextLevel);
    showToast(result.ok ? "Push notifications enabled." : result.reason || "Push notifications could not be enabled.");
    return { ...result, enabled: result.ok };
  }

  function getStaffFeedback(deviceId) {
    return apiRequest("POST", { action: "staff-feedback-status", subscriptionId: deviceId });
  }

  function setStaffFeedback(deviceId, enabled) {
    return apiRequest("POST", { action: "staff-feedback-opt-in", subscriptionId: deviceId, enabled });
  }

  return {
    disableThisDevice,
    staffReminders(subscriptionId, teamId, enabled) {
      const action = enabled === undefined ? "staff-reminders-status" : "staff-reminders-opt-in";
      return apiRequest("POST", { action, subscriptionId, teamId, enabled });
    },
    getStaffFeedback,
    refreshExistingSubscription,
    scheduleDeviceTest,
    sendDeviceTest,
    testLocalDisplay,
    setStaffFeedback,
    sendTest,
    status,
    subscribe,
    supported,
    toggleFromNotificationLevel,
    unsubscribe,
  };
}
