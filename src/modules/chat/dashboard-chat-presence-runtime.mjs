import { staffView } from "../../core/staff-presence.mjs";

function focusedView(id, doc) {
  if (doc?.activeElement?.closest?.("#dashboardChatWidgetRoot")) return staffView("chat");
  const find = selector => doc?.querySelector?.(selector);
  let tab = "";
  if (id === "schedule") {
    const view = find("[data-schedule-view]")?.value;
    if (view === "month" || view === "week") tab = view === "month" ? "Month" : "Week";
  } else if (id === "session-planner") {
    if (find("#sessionPlannerWorkspace [data-session-player-board-overlay]")) tab = "Player Board";
    else if (find("#sessionPlannerWorkspace [data-session-library-overlay]")) tab = "Exercise Library";
    else if (find("#sessionPlannerWorkspace .session-planner-grid")) tab = "Planner";
  } else if (id === "admin") {
    const section = find('#adminWorkspace [data-admin-section][aria-current="page"]')?.dataset.adminSection;
    tab = { users: "Staff accounts", clubs: "Clubs & teams", permissions: "Permissions", incidents: "Incidents" }[section];
  }
  return staffView(id, tab);
}

export function createDashboardChatPresenceRuntime(dependencies = {}) {
  const {
    dashboardPresenceHeartbeatMs = 90000,
    dashboardPresencePollMs = 90000,
    dashboardPresenceSteadyPushMinMs = 45000,
    dashboardPresencePollMinMs = 60000,
    dashboardPresenceIdleMs = 120000,
    dashboardPresenceOnlineTtlMs = 120000,
    dashboardPresenceAwayTtlMs = 6 * 60 * 1000,
    getCurrentPlatformUser = () => null,
    getPlatformAuthStore = () => null,
    getHubState = () => null,
    renderDashboardChatWidget = () => {},
    escapeHtml = (value) => String(value ?? ""),
    renderUserAvatar = () => "",
    win = typeof globalThis !== "undefined" ? globalThis : {},
    documentRef = typeof document !== "undefined" ? document : null,
  } = dependencies;

  const fallbackPresenceState = { online: 0, away: 0, offline: 0 };
  let dashboardPresenceEntriesByUserId = {};
  let dashboardPresenceHeartbeatTimer = null;
  let dashboardPresencePollTimer = null;
  let dashboardPresenceStarted = false;
  let dashboardPresenceInFlight = false;
  let dashboardPresenceLastActivityAt = 0;
  let session = null;
  let pendingTimer = null;
  let pendingAt = 0;
  let lastSignal = "";
  let lastSentActivity = 0;
  let pendingPush = false;
  let dashboardPresenceLastRenderedSignature = "";
  let dashboardPresenceLastPushAt = 0;
  let dashboardPresenceLastPollAt = 0;
  let dashboardPresenceBackoffUntil = 0;
  const dashboardPresenceBackoffMs = 120 * 1000;

  function normalizeDashboardPresenceStatus(value) {
    const status = String(value || "").trim().toLowerCase();
    if (status === "away" || status === "offline") {
      return status;
    }
    return "online";
  }

  function getDashboardSelfPresenceStatus() {
    if ((documentRef?.visibilityState || "") !== "visible" || !documentRef?.hasFocus?.()) {
      return "away";
    }
    return !dashboardPresenceLastActivityAt || Date.now() - dashboardPresenceLastActivityAt >= dashboardPresenceIdleMs ? "away" : "online";
  }

  function isDashboardPresenceBackoffActive() {
    return Date.now() < dashboardPresenceBackoffUntil;
  }

  function markDashboardPresenceBackoff() {
    dashboardPresenceBackoffUntil = Date.now() + dashboardPresenceBackoffMs;
  }

  function clearDashboardPresenceBackoff() {
    dashboardPresenceBackoffUntil = 0;
  }

  function resolveDashboardPresenceStatus(entry, userId = "") {
    const currentUser = getCurrentPlatformUser();
    if (!entry && currentUser?.id && currentUser.id === userId) {
      return getDashboardSelfPresenceStatus();
    }
    const lastSeenMs = new Date(entry?.lastSeenAt || entry?.updatedAt || 0).getTime();
    if (!Number.isFinite(lastSeenMs)) {
      return "offline";
    }
    const ageMs = Date.now() - lastSeenMs;
    const rawStatus = normalizeDashboardPresenceStatus(entry?.status);
    if (rawStatus === "offline" || ageMs > dashboardPresenceAwayTtlMs) {
      return "offline";
    }
    if (rawStatus === "away" || ageMs > dashboardPresenceOnlineTtlMs) {
      return "away";
    }
    return "online";
  }

  function normalizeDashboardPresenceEntries(entries = []) {
    if (!Array.isArray(entries)) {
      return {};
    }
    return Object.fromEntries(
      entries
        .map((entry) => {
          const userId = String(entry?.userId || entry?.user?.id || "").trim();
          if (!userId) {
            return null;
          }
          return [
            userId,
            {
              userId,
              status: normalizeDashboardPresenceStatus(entry.status),
              lastSeenAt: String(entry.lastSeenAt || entry.updatedAt || ""),
              updatedAt: String(entry.updatedAt || ""),
            },
          ];
        })
        .filter(Boolean)
    );
  }

  function getDashboardPresenceSignature(entriesByUserId = dashboardPresenceEntriesByUserId) {
    return Object.entries(entriesByUserId)
      .sort(([firstId], [secondId]) => firstId.localeCompare(secondId))
      .map(([userId, entry]) => `${userId}:${entry.status}:${entry.lastSeenAt}`)
      .join("|");
  }

  function applyDashboardPresenceEntries(entries = [], options = {}) {
    const nextEntries = normalizeDashboardPresenceEntries(entries);
    const nextSignature = getDashboardPresenceSignature(nextEntries);
    dashboardPresenceEntriesByUserId = nextEntries;
    if (!options.forceRender && nextSignature === dashboardPresenceLastRenderedSignature) {
      return;
    }
    dashboardPresenceLastRenderedSignature = nextSignature;
    renderDashboardChatWidget();
  }

  function getDashboardPresenceEntry(userId) {
    return dashboardPresenceEntriesByUserId[String(userId || "").trim()] || null;
  }

  function getDashboardPresenceStatus(userId) {
    return resolveDashboardPresenceStatus(getDashboardPresenceEntry(userId), String(userId || "").trim());
  }

  function getDashboardPresenceLabel(status) {
    const normalizedStatus = normalizeDashboardPresenceStatus(status);
    if (normalizedStatus === "online") {
      return "Online";
    }
    if (normalizedStatus === "away") {
      return "Passive";
    }
    return "Offline";
  }

  function getDashboardPresenceSummary(users = []) {
    return users.reduce(
      (summary, user) => {
        const status = getDashboardPresenceStatus(user.id);
        summary[status] = (summary[status] || 0) + 1;
        return summary;
      },
      { ...fallbackPresenceState }
    );
  }

  function renderDashboardPresenceDot(user, options = {}) {
    const status = getDashboardPresenceStatus(user?.id);
    const label = getDashboardPresenceLabel(status);
    return `
    <span
      class="dashboard-presence-dot is-${escapeHtml(status)}${options.inline ? " is-inline" : ""}"
      title="${escapeHtml(label)}"
      aria-label="${escapeHtml(label)}"
    ></span>
  `;
  }

  function renderDashboardPresenceAvatar(user, className) {
    return `
    <span class="dashboard-presence-avatar">
      ${renderUserAvatar(user, className)}
      ${renderDashboardPresenceDot(user)}
    </span>
  `;
  }

  function markDashboardPresenceActivity() {
    if (!dashboardPresenceStarted || !documentRef?.hasFocus?.() || documentRef.visibilityState !== "visible") return;
    dashboardPresenceLastActivityAt = Date.now();
    // Observe the resulting view after navigation settles. Never send an input
    // event, target, title, URL or text. Multiple events share one timer.
    if ((pendingTimer == null || pendingAt > dashboardPresenceLastActivityAt + 700) &&
        !isDashboardPresenceBackoffActive()) schedulePush(700);
  }

  function schedulePush(delay) {
    if (pendingTimer != null) win.clearTimeout(pendingTimer);
    pendingAt = Date.now() + delay;
    pendingTimer = win.setTimeout(() => {
      pendingTimer = null;
      pushDashboardPresence().catch(() => {});
    }, delay);
  }

  async function pushDashboardPresence(statusOverride = "", options = {}) {
    const currentUser = getCurrentPlatformUser();
    const authStore = getPlatformAuthStore();
    const source = session;
    if (!source || source.id !== currentUser?.id || !authStore?.updatePresence || isDashboardPresenceBackoffActive()) return;
    if (dashboardPresenceInFlight) {
      pendingPush = true;
      return;
    }
    if ((documentRef?.visibilityState || "") !== "visible" && statusOverride !== "away" && statusOverride !== "offline") return;

    const status = ["away", "offline"].includes(statusOverride) ? statusOverride : getDashboardSelfPresenceStatus();
    const { workspaceId, tab } = status === "online" ? focusedView(getHubState()?.activeWorkspaceId, documentRef) : {};
    const signature = [status, workspaceId, tab].join(":");
    const now = Date.now();
    const elapsed = now - dashboardPresenceLastPushAt;
    const activity = dashboardPresenceLastActivityAt;
    if (lastSignal === signature && (status !== "online" || lastSentActivity === activity)) return;
    if (lastSignal === signature && elapsed < dashboardPresenceSteadyPushMinMs) {
      schedulePush(dashboardPresenceSteadyPushMinMs - elapsed);
      return;
    }
    if (!options.force && lastSignal && elapsed < 6000) {
      schedulePush(6000 - elapsed);
      return;
    }
    if (!lastSignal && status !== "online") return;
    const current = () => session === source && getCurrentPlatformUser()?.id === source.id;
    const payload = {
      tabId: source.tabId, sequence: ++source.sequence, focused: status === "online",
      activityAgeMs: dashboardPresenceLastActivityAt ? Math.max(0, now - dashboardPresenceLastActivityAt) : null,
      workspaceId, tab, isCurrent: () => current() && (!authStore.getCurrentUser || authStore.getCurrentUser()?.id === source.id),
    };
    dashboardPresenceInFlight = true;

    try {
      const result = await authStore.updatePresence(status, payload);
      if (!current()) return;
      if (result?.ok) {
        clearDashboardPresenceBackoff();
        dashboardPresenceLastPushAt = now;
        lastSignal = signature;
        lastSentActivity = activity;
        if (Array.isArray(result.entries)) applyDashboardPresenceEntries(result.entries);
      } else {
        markDashboardPresenceBackoff();
      }
    } catch {
      if (current()) markDashboardPresenceBackoff();
    } finally {
      if (current()) {
        dashboardPresenceInFlight = false;
        if (pendingPush) {
          pendingPush = false;
          pushDashboardPresence(dashboardPresenceStarted ? "" : "away", { force: !dashboardPresenceStarted }).catch(() => {});
        }
      }
    }
  }

  async function refreshDashboardPresence(options = {}) {
    const currentUser = getCurrentPlatformUser();
    const authStore = getPlatformAuthStore();
    const source = session;
    if (!source || source.id !== currentUser?.id || !authStore?.getPresence || (documentRef?.visibilityState || "") !== "visible") return;
    if (!options.forceNetwork && isDashboardPresenceBackoffActive()) return;
    const now = Date.now();
    if (!options.forceNetwork && now - dashboardPresenceLastPollAt < dashboardPresencePollMinMs) return;
    dashboardPresenceLastPollAt = now;

    try {
      const result = await authStore.getPresence();
      if (session !== source || getCurrentPlatformUser()?.id !== source.id || !dashboardPresenceStarted) return;
      if (result?.ok) {
        clearDashboardPresenceBackoff();
        applyDashboardPresenceEntries(result.entries, { forceRender: Boolean(options.forceRender) });
      } else {
        markDashboardPresenceBackoff();
      }
    } catch {
      if (session === source) markDashboardPresenceBackoff();
    }
  }

  function startDashboardPresenceRuntime() {
    const currentUser = getCurrentPlatformUser();
    if (!currentUser?.id || currentUser.role === "guest" || currentUser.playerOnly ||
        currentUser.status === "paused") return stopDashboardPresenceRuntime();
    if (session?.id !== currentUser.id) {
      if (session) stopDashboardPresenceRuntime();
      session = { id: currentUser.id, tabId: win.crypto?.randomUUID?.(), sequence: 0 };
    }
    if (dashboardPresenceStarted) return;
    dashboardPresenceStarted = true;
    refreshDashboardPresence({ forceRender: true }).catch(() => {});

    dashboardPresenceHeartbeatTimer = win.setInterval(() => {
      pushDashboardPresence().catch(() => {});
    }, dashboardPresenceHeartbeatMs);
    dashboardPresencePollTimer = win.setInterval(() => {
      refreshDashboardPresence().catch(() => {});
    }, dashboardPresencePollMs);
  }

  function pauseDashboardPresenceRuntime(options = {}) {
    if (pendingTimer != null) win.clearTimeout(pendingTimer);
    pendingTimer = null;
    dashboardPresenceLastActivityAt = 0;
    if (dashboardPresenceHeartbeatTimer) win.clearInterval(dashboardPresenceHeartbeatTimer);
    if (dashboardPresencePollTimer) win.clearInterval(dashboardPresencePollTimer);
    dashboardPresenceHeartbeatTimer = null;
    dashboardPresencePollTimer = null;
    dashboardPresenceStarted = false;
    if (!options.clearEntries) return;
    session = null;
    lastSignal = "";
    lastSentActivity = 0;
    pendingPush = false;
    dashboardPresenceLastPushAt = dashboardPresenceLastPollAt = dashboardPresenceBackoffUntil = 0;
    dashboardPresenceInFlight = false;
    dashboardPresenceEntriesByUserId = {};
    dashboardPresenceLastRenderedSignature = "";
    renderDashboardChatWidget();
  }

  function stopDashboardPresenceRuntime() {
    pauseDashboardPresenceRuntime({ clearEntries: true });
  }

  return {
    getDashboardPresenceSummary,
    getDashboardPresenceStatus,
    getDashboardPresenceLabel,
    renderDashboardPresenceDot: renderDashboardPresenceDot,
    renderDashboardPresenceAvatar,
    markDashboardPresenceActivity,
    pushDashboardPresence,
    refreshDashboardPresence,
    startDashboardPresenceRuntime,
    pauseDashboardPresenceRuntime,
    stopDashboardPresenceRuntime,
    applyDashboardPresenceEntries,
  };
}
