import { createChatViewport } from "./chat-viewport.mjs";
import { createChatWidgetScroll } from "./chat-widget-scroll.mjs";
import { createChatWidgetDrafts } from "./chat-widget-drafts.mjs";
import { createChatWidgetToast } from "./chat-widget-toast.mjs";
import { createChatWidgetRegions } from "./chat-widget-regions.mjs";
import { createChatWidgetView } from "./chat-widget-view.mjs";

export function filterDashboardChatInbox(root, value = "") {
  const query = value.trim().toLowerCase();
  root?.querySelectorAll("[data-dashboard-chat-thread-list] [data-dashboard-chat-thread]").forEach((button) => {
    const text = button.dataset.dashboardChatSearch || button.textContent || "";
    button.hidden = Boolean(query) && !text.toLowerCase().includes(query);
  });
}

export function createDashboardChatWidgetRuntime(dependencies = {}) {
  const {
    dashboardChatTeamThreadId = "team",
    dashboardChatApiPageLimit = 40,
    dashboardChatWidgetRenderer = { render: () => ({ html: "", activeThreadId: "team", replyDraft: null }) },
    dashboardChatAdvancedThreadTemplates = [],
    dashboardChatSubmittedComposerDrafts = new Map(),
    getDashboardApiThreads = () => [],
    syncDashboardChatTypingConversation = () => {},
    getDashboardApiPagination = () => ({}),
    getDashboardChatThreadSummarySyncTimer = () => 0,
    getDashboardChatThreadSummaryLastRequestedAt = () => 0,
    queueDashboardChatThreadSummaryRefresh = () => {},
    queueDashboardChatApiRefresh = () => {},
    isDashboardChatHistoryLoading = () => false,
    getDashboardHydratedThreadIds = () => new Set(),
    getDashboardChatThreadList = () => [],
    readDashboardMessages = () => [],
    isDashboardChatThreadActivelyViewed = () => false,
    markDashboardMessagesReadForCurrentUser = (messages) => messages,
    getDashboardChatUnreadCountForCurrentUser = () => 0,
    isDashboardChatPageScrollActive = () => false,
    setDashboardChatPageScroll = () => {},
    dashboardChatAttachmentRenderer = { queueSignedUrls: () => {} },
    readDashboardChatWidgetNotificationState = () => ({ enabled: true, level: "all" }),
    readDashboardChatWidgetState = () => ({ isOpen: false, selectedThreadId: dashboardChatTeamThreadId }),
    writeDashboardChatWidgetState = () => {},
    readDashboardChatWidgetNotificationCursor = () => ({ threads: {} }),
    writeDashboardChatWidgetNotificationCursor = () => {},
    getCurrentPlatformUser = () => null,
    getPlatformUsers = () => [],
    getDashboardChatTeamChatTitle = () => "Team Chat",
    getDashboardChatTeamLogoUrl = () => "",
    getDashboardChatReplyDraft = () => null,
    setDashboardChatReplyDraft = () => {},
    getDashboardChatPriorityDraft = () => "normal",
    getDashboardChatConfirmAction = () => null,
    getDashboardChatMessageSearchScope = () => null,
    getDashboardChatMessageSearchQuery = () => "",
    getDashboardChatMessageSearchActiveIndex = () => 0,
    getDashboardChatModerationOpen = () => false,
    getDashboardChatDetailsOpen = () => false,
    getDashboardChatDetailsTab = () => "people",
    getDashboardChatRecentEmojis = () => [],
    getDashboardChatMobileConversationOpen = () => true,
    getDashboardChatComposerAttachmentDraft = () => null,
    getDashboardChatGroupCreatorOpen = () => false,
    getDashboardChatCreatorMode = () => "group",
    getDashboardChatThreadFilter = () => "all",
    getDashboardChatThreadSettingsDialog = () => null,
    getDashboardChatPushDiagnosticsState = () => null,
    getDashboardChatApiStatus = () => ({ key: "idle" }),
    dashboardChatThreadSettings = { get: () => ({ muted: false }) },
    dashboardChatModerationState = {},
    normalizeDashboardChatThreadId = (threadId, fallback = dashboardChatTeamThreadId) => threadId || fallback,
    normalizeDashboardApiMessage = (message) => message,
    getDashboardMessageCreatedAtMs = () => 0,
    formatDashboardChatThreadLabel = () => "",
    markDashboardChatWidgetNotificationSeenForThread = () => {},
    formatUserName = () => "Staff",
    sendBrowserNotification = () => {},
    platformNavigationController = {},
    ui = {},
    win = typeof globalThis !== "undefined" ? globalThis : {},
    documentRef = typeof document !== "undefined" ? document : null,
    ensureDashboardChatStylesheet = () => Promise.resolve(),
    resetDashboardChatLocalCacheIfNeeded = () => {},
    getRealtimeStatus = () => ({}),
  } = dependencies;

  const dashboardChatHydrationAttemptAtByThread = new Map();
  const dashboardChatComposerDraftsByThread = new Map();
  const dashboardChatHydrationRetryWindowMs = 10 * 1000;

  const viewport = createChatViewport({
    win,
    documentRef,
    isActive: (threadId, userId) =>
      getCurrentPlatformUser()?.id === userId &&
      isDashboardChatThreadActivelyViewed(threadId) && !isDashboardChatHistoryLoading(threadId) &&
      (getDashboardChatMobileConversationOpen() || (!readDashboardChatWidgetState().compact && win.innerWidth > 820)) &&
      !getDashboardChatGroupCreatorOpen() && !getDashboardChatConfirmAction() &&
      !getDashboardChatThreadSettingsDialog() && !documentRef?.querySelector?.(".dashboard-chat-attachment-preview"),
    onRead: (threadId, latestId, firstUnreadId) => {
      // Re-read the store after layout so a late receipt never overwrites another draft.
      const current = readDashboardMessages();
      if (lastReceivedMessageId(current, threadId) !== latestId) return;
      const marked = markDashboardMessagesReadForCurrentUser(current, threadId);
      if (marked !== current) renderDashboardChatView(marked, firstUnreadId);
    },
  });

  const runtimeDashboardChatAttachmentRenderer = dashboardChatAttachmentRenderer || { queueSignedUrls: () => {} };

  function getDashboardChatRenderSignature(html = "") {
    let hash = 0;
    for (let index = 0; index < html.length; index += 1) {
      hash = (hash * 31 + html.charCodeAt(index)) >>> 0;
    }
    return `${html.length}:${hash}`;
  }

  function isDashboardChatPreviewMessage(message = {}) {
    return Boolean(
      message?.previewOnly ||
        message?.metadata?.previewOnly ||
        String(message?.status || "").trim().toLowerCase() === "preview"
    );
  }

  function getDashboardChatExpectedMessageCount(thread = null) {
    return Math.max(
      0,
      Number(thread?.messageCount || 0) ||
        Number(thread?.message_count || 0) ||
        Number(thread?.apiThread?.messageCount || 0) ||
        Number(thread?.apiThread?.message_count || 0) ||
        0
    );
  }

  function renderDashboardChatWidget() {
    renderDashboardChatView();
  }

  const {
    getDashboardChatScrollToLatestRequest, focusDashboardChatWidgetComposer, focusDashboardChatElement,
    applyDashboardChatListScrollTop, scrollDashboardChatListToLatest,
    requestDashboardChatScrollToLatest, clearDashboardChatScrollToLatestRequest,
    scrollDashboardChatActiveThreadToLatest, scrollDashboardChatFirstUnread,
  } = createChatWidgetScroll({
    dashboardChatTeamThreadId, readDashboardChatWidgetState, normalizeDashboardChatThreadId, ui, win,
  });
  const {
    readInputDraft, restoreInputDraft, readDashboardChatDialogDrafts, restoreDashboardChatDialogDrafts,
  } = createChatWidgetDrafts({
    documentRef, focusDashboardChatElement,
  });
  const {
    getDashboardChatWidgetToastState, applyDashboardChatWidgetToastState, showDashboardChatWidgetToast,
    hideDashboardChatWidgetToast, dismissDashboardChatWidgetToast, lastReceivedMessageId,
    syncDashboardChatWidgetNotificationCursor,
  } = createChatWidgetToast({
    dashboardChatTeamThreadId, getDashboardApiThreads, readDashboardMessages,
    isDashboardChatThreadActivelyViewed, readDashboardChatWidgetNotificationState,
    readDashboardChatWidgetState, readDashboardChatWidgetNotificationCursor,
    writeDashboardChatWidgetNotificationCursor, getCurrentPlatformUser, getPlatformUsers,
    dashboardChatThreadSettings, normalizeDashboardChatThreadId, normalizeDashboardApiMessage,
    getDashboardMessageCreatedAtMs, formatDashboardChatThreadLabel,
    markDashboardChatWidgetNotificationSeenForThread, formatUserName, sendBrowserNotification, ui, win,
    isDashboardChatPreviewMessage,
  });
  const {
    getDashboardChatMessageRegionUpdateDeferred, getDashboardChatThreadListUpdateDeferred,
    readOpenDashboardChatMessageMenu, restoreOpenDashboardChatMessageMenu,
    patchDashboardChatStableShell,
  } = createChatWidgetRegions({
    documentRef, renderDashboardChatWidget,
  });
  const { renderDashboardChatView } = createChatWidgetView({
    getChatAccess: dependencies.getChatAccess,
    dashboardChatTeamThreadId, dashboardChatApiPageLimit, dashboardChatWidgetRenderer,
    dashboardChatAdvancedThreadTemplates, dashboardChatSubmittedComposerDrafts, getDashboardApiThreads,
    syncDashboardChatTypingConversation, getDashboardApiPagination,
    getDashboardChatThreadSummarySyncTimer, getDashboardChatThreadSummaryLastRequestedAt,
    queueDashboardChatThreadSummaryRefresh, queueDashboardChatApiRefresh, isDashboardChatHistoryLoading,
    getDashboardHydratedThreadIds, getDashboardChatThreadList, readDashboardMessages,
    getDashboardChatUnreadCountForCurrentUser, isDashboardChatPageScrollActive,
    setDashboardChatPageScroll, readDashboardChatWidgetNotificationState, readDashboardChatWidgetState,
    writeDashboardChatWidgetState, getCurrentPlatformUser, getPlatformUsers,
    getDashboardChatTeamChatTitle, getDashboardChatTeamLogoUrl, getDashboardChatReplyDraft,
    setDashboardChatReplyDraft, getDashboardChatPriorityDraft, getDashboardChatConfirmAction,
    getDashboardChatMessageSearchScope, getDashboardChatMessageSearchQuery,
    getDashboardChatMessageSearchActiveIndex, getDashboardChatModerationOpen,
    getDashboardChatDetailsOpen, getDashboardChatDetailsTab, getDashboardChatRecentEmojis,
    getDashboardChatMobileConversationOpen, getDashboardChatComposerAttachmentDraft,
    getDashboardChatGroupCreatorOpen, getDashboardChatCreatorMode, getDashboardChatThreadFilter,
    getDashboardChatThreadSettingsDialog, getDashboardChatPushDiagnosticsState,
    getDashboardChatApiStatus, dashboardChatModerationState, platformNavigationController, ui,
    documentRef, ensureDashboardChatStylesheet, resetDashboardChatLocalCacheIfNeeded, getRealtimeStatus,
    getDashboardChatWidgetToastState, getDashboardChatMessageRegionUpdateDeferred,
    getDashboardChatThreadListUpdateDeferred, getDashboardChatScrollToLatestRequest,
    dashboardChatHydrationAttemptAtByThread, dashboardChatComposerDraftsByThread,
    dashboardChatHydrationRetryWindowMs, viewport, runtimeDashboardChatAttachmentRenderer,
    readInputDraft, restoreInputDraft, readDashboardChatDialogDrafts, restoreDashboardChatDialogDrafts,
    getDashboardChatRenderSignature, isDashboardChatPreviewMessage,
    getDashboardChatExpectedMessageCount, applyDashboardChatWidgetToastState, focusDashboardChatElement,
    applyDashboardChatListScrollTop, scrollDashboardChatListToLatest,
    clearDashboardChatScrollToLatestRequest, lastReceivedMessageId, readOpenDashboardChatMessageMenu,
    restoreOpenDashboardChatMessageMenu, patchDashboardChatStableShell, filterDashboardChatInbox,
  });

  return {
    renderDashboardChatWidget,
    syncDashboardChatWidgetNotificationCursor,
    showDashboardChatWidgetToast,
    hideDashboardChatWidgetToast,
    dismissDashboardChatWidgetToast,
    focusDashboardChatWidgetComposer,
    scrollDashboardChatFirstUnread,
    requestDashboardChatScrollToLatest,
    scrollDashboardChatActiveThreadToLatest,
  };
}
