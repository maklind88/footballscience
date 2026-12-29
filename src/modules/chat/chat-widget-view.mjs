import { createStaffChatVisibility } from "./chat-staff-visibility.mjs";
import {
  atChatBottom, captureChatAnchor, getChatUnreadByThread, resolveChatAnchor,
} from "./chat-viewport.mjs";
import { resizeDashboardChatComposer, syncDashboardChatComposerAction } from "./chat-composer-actions.mjs";

export function createChatWidgetView({
  getChatAccess = () => undefined,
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
}) {
  function renderDashboardChatView(markedMessages, readBoundary) {
    viewport.clear();
    const root = ui.dashboardChatWidgetRoot;
    if (!root) {
      return;
    }

    const currentUser = getCurrentPlatformUser();
    const access = getChatAccess();
    root.hidden = root.inert = access === "none";
    if (currentUser && root.hidden) {
      syncDashboardChatTypingConversation();
      documentRef?.body?.classList.remove("has-dashboard-chat-widget", "is-dashboard-chat-closed", "is-dashboard-chat-open");
      delete root.dataset.dashboardChatRenderSignature;
      return;
    }
    if (!currentUser) {
      syncDashboardChatTypingConversation();
      readDashboardChatWidgetState(); // Drop the previous principal's navigation on logout.
      documentRef?.body?.classList.remove("has-dashboard-chat-widget");
      documentRef?.body?.classList.remove("is-dashboard-chat-closed");
      documentRef?.body?.classList.remove("is-dashboard-chat-open");
      delete root.dataset.dashboardChatRenderSignature;
      root.innerHTML = "";
      return;
    }

    ensureDashboardChatStylesheet().catch(() => {});
    resetDashboardChatLocalCacheIfNeeded();

    const state = readDashboardChatWidgetState();
    const lastRequestedAt = Number(getDashboardChatThreadSummaryLastRequestedAt?.() || 0);
    const syncTimer = Number(getDashboardChatThreadSummarySyncTimer?.() || 0);
    if (!syncTimer && Date.now() - lastRequestedAt > 30000) {
      queueDashboardChatThreadSummaryRefresh({
        delayMs: 50,
        render: true,
        forceNetwork: !state.isOpen,
      });
    }

    const directory = getPlatformUsers();
    const visibility = createStaffChatVisibility(directory, getDashboardApiThreads?.() || []);
    const users = directory.filter((user) => user.status === "active" && visibility.allowsUser(user));
    const notificationState = readDashboardChatWidgetNotificationState();
    const pushDiagnostics = getDashboardChatPushDiagnosticsState();
    const apiStatus = getDashboardChatApiStatus();

    documentRef?.body?.classList.add("has-dashboard-chat-widget");
    documentRef?.body?.classList.toggle("is-dashboard-chat-open", Boolean(state.isOpen));
    documentRef?.body?.classList.toggle("is-dashboard-chat-closed", !state.isOpen);

    const activeElement = documentRef?.activeElement;
    const existingComposer = root.querySelector("[data-dashboard-chat-input]");
    const existingChatList = root.querySelector("[data-dashboard-chat-list]");
    const wasComposerFocused = Boolean(existingComposer && activeElement === existingComposer);
    const previousComposerSelectionStart = wasComposerFocused ? existingComposer.selectionStart : null;
    const previousComposerSelectionEnd = wasComposerFocused ? existingComposer.selectionEnd : null;
    const previousComposerThreadId = String(
      existingChatList?.dataset?.dashboardChatActiveThread || state.selectedThreadId || dashboardChatTeamThreadId
    );
    const previousComposerRawDraft = existingComposer?.value || "";
    const submittedComposerDraft = dashboardChatSubmittedComposerDrafts.get(previousComposerThreadId) || "";
    const shouldClearSubmittedComposerDraft = Boolean(submittedComposerDraft) &&
      (!previousComposerRawDraft || previousComposerRawDraft.trim() === submittedComposerDraft);
    const previousComposerDraft = shouldClearSubmittedComposerDraft ? "" : previousComposerRawDraft;
    if (shouldClearSubmittedComposerDraft || !previousComposerDraft) {
      dashboardChatComposerDraftsByThread.delete(previousComposerThreadId);
    } else {
      dashboardChatComposerDraftsByThread.set(previousComposerThreadId, previousComposerDraft);
    }
    const previousOpenMessageMenuState = readOpenDashboardChatMessageMenu(root);
    const wasNewMessageFocused = Boolean(activeElement?.hasAttribute?.("data-dashboard-chat-create-menu-trigger"));

    const existingThreadList = root.querySelector("[data-dashboard-chat-thread-list]");
    const previousThreadListScrollTop = existingThreadList?.scrollTop ?? 0;
    const previousThreadListScrollLeft = existingThreadList?.scrollLeft ?? 0;
    const previousWidgetWasOpen = Boolean(root.querySelector(".dashboard-chat-widget.is-open"));
    const previousActiveChatThreadId = String(existingChatList?.dataset?.dashboardChatActiveThread || previousComposerThreadId || "");
    const previousChatListScrollTop = existingChatList?.scrollTop ?? null;
    const previousChatListScrollHeight = existingChatList?.scrollHeight ?? 0;
    const previousChatListWasAtBottom = atChatBottom(existingChatList);
    const preserveChatScroll = isDashboardChatPageScrollActive();
    const loadedMessages = markedMessages || readDashboardMessages();
    const resolvedMessages = visibility.projectMessages(loadedMessages);
    const unreadByThread = getChatUnreadByThread(resolvedMessages, currentUser.id);

    runtimeDashboardChatAttachmentRenderer.queueSignedUrls(resolvedMessages);

    const threads = getDashboardChatThreadList(currentUser, users, resolvedMessages, visibility).map((thread) => {
      const count = unreadByThread.get(thread.threadId)?.count || 0;
      return count > (thread.unreadCount || 0) ? { ...thread, unreadCount: count } : thread;
    });
    const activeThreadId = threads.some((thread) => thread.threadId === state.selectedThreadId)
      ? state.selectedThreadId
      : threads[0]?.threadId || dashboardChatTeamThreadId;
    const incoming = unreadByThread.get(activeThreadId);
    const firstUnreadMessageId = incoming?.firstId || readBoundary || "";

    const hydratedThreadIds = getDashboardHydratedThreadIds();
    const activeThread = threads.find((thread) => thread.threadId === activeThreadId) || null;
    const activeThreadMessages = resolvedMessages.filter((message) => message.threadId === activeThreadId);
    // Hydration counts stored records, even when their author is hidden in the UI.
    const activeThreadRealMessageCount = loadedMessages.filter((message) =>
      message.threadId === activeThreadId && !isDashboardChatPreviewMessage(message)).length;
    const activeThreadExpectedMessageCount = Math.min(getDashboardChatExpectedMessageCount(activeThread), dashboardChatApiPageLimit);
    const apiPagination = getDashboardApiPagination?.() || {};
    const hasOlderMessages = Boolean(apiPagination[activeThreadId]);
    const activeThreadIsHydrated = hydratedThreadIds instanceof Set && hydratedThreadIds.has(activeThreadId);
    const activeThreadHasPartialHistory =
      activeThreadRealMessageCount < activeThreadExpectedMessageCount &&
      !(activeThreadIsHydrated && hasOlderMessages);
    const activeThreadHasServerActivity = Boolean(
      activeThread &&
        (
          Number(activeThread.messageCount || 0) > 0 ||
          activeThread.lastMessage ||
          activeThread.lastActivityAt ||
          activeThread.apiThread?.lastMessage ||
          activeThread.apiThread?.last_message ||
          activeThread.apiThread?.lastMessageAt ||
          activeThread.apiThread?.last_message_at
        )
    );
    const activeThreadNeedsHydration = Boolean(
      activeThreadId &&
        hydratedThreadIds instanceof Set &&
        (
          !activeThreadIsHydrated ||
          (activeThreadHasServerActivity && activeThreadRealMessageCount === 0) ||
          activeThreadHasPartialHistory
        )
    );
    if (activeThreadId && activeThreadRealMessageCount > 0 && !activeThreadHasPartialHistory) {
      dashboardChatHydrationAttemptAtByThread.delete(activeThreadId);
    }
    const lastHydrationAttemptAt = Number(dashboardChatHydrationAttemptAtByThread.get(activeThreadId) || 0);
    const canQueueActiveThreadHydration =
      !lastHydrationAttemptAt || Date.now() - lastHydrationAttemptAt >= dashboardChatHydrationRetryWindowMs;
    const widgetAppearsOpen = Boolean(
      state.isOpen ||
        root.querySelector(".dashboard-chat-widget.is-open") ||
        root.querySelector("[data-dashboard-chat-form]")
    );
    const historyRequestPending = isDashboardChatHistoryLoading(activeThreadId);
    const shouldQueueHistory =
      widgetAppearsOpen && activeThreadNeedsHydration && canQueueActiveThreadHydration && !historyRequestPending;
    if (shouldQueueHistory) {
      dashboardChatHydrationAttemptAtByThread.set(activeThreadId, Date.now());
      queueDashboardChatApiRefresh({
        threadId: activeThreadId,
        delayMs: 0,
        immediate: true,
        forceNetwork: true,
      });
    }

    const localUnreadCount = getDashboardChatUnreadCountForCurrentUser(currentUser, resolvedMessages);
    const apiUnreadCount = threads.reduce((total, thread) => total + (Number(thread?.unreadCount || 0) || 0), 0);
    const serverThreads = getDashboardApiThreads?.();
    const unreadCount = Array.isArray(serverThreads) && serverThreads.length ? apiUnreadCount : localUnreadCount;
    const wasLoadingHistory = existingChatList?.getAttribute?.("aria-busy") === "true" &&
      previousActiveChatThreadId === activeThreadId;
    const isOpeningThread = !previousWidgetWasOpen || previousActiveChatThreadId !== activeThreadId;
    const historyLoading = Boolean(
      state.isOpen &&
      (historyRequestPending || shouldQueueHistory) &&
      (wasLoadingHistory || (
        isOpeningThread && (activeThreadHasPartialHistory || !activeThreadRealMessageCount)
      ))
    );
    const messageSearchScope = getDashboardChatMessageSearchScope();
    const messageSearchOpen = state.isOpen &&
      messageSearchScope?.threadId === activeThreadId &&
      messageSearchScope?.userId === currentUser.id;
    const latestId = lastReceivedMessageId(activeThreadMessages, activeThreadId);
    const summaryId = activeThread?.apiThread?.lastMessageId;
    const observeIncoming = () => viewport.observe({
      root,
      threadId: activeThreadId,
      userId: currentUser.id,
      count: incoming?.count,
      firstUnreadId: firstUnreadMessageId,
      latestId,
      ready: state.isOpen && !markedMessages && !messageSearchOpen && !historyLoading &&
        !activeThreadHasPartialHistory && (!activeThread?.apiThread || activeThreadIsHydrated) &&
        latestId && (!summaryId || activeThreadMessages.some((message) => message.id === summaryId && !isDashboardChatPreviewMessage(message))),
    });
    // Inserting a Recent row while someone scrolls replaces the picker and loses focus.
    const openPicker = state.isOpen && !isOpeningThread && root.querySelector(".dashboard-chat-emoji-menu[open]");
    const recentEmojis = openPicker
      ? Array.from(openPicker.querySelectorAll(".is-recent [data-dashboard-chat-emoji]"), (button) => button.dataset.dashboardChatEmoji)
      : getDashboardChatRecentEmojis();
    const renderedWidget = dashboardChatWidgetRenderer.render({
      readOnly: access === "view",
      currentUser,
      users,
      notificationState,
      pushDiagnostics,
      apiStatus,
      state,
      messages: resolvedMessages,
      threads,
      activeThreadId,
      unreadCount,
      realtimeStatus: getRealtimeStatus(),
      detailsOpen: getDashboardChatDetailsOpen(),
      detailsTab: getDashboardChatDetailsTab(),
      recentEmojis,
      mobileConversationOpen: getDashboardChatMobileConversationOpen(),
      replyDraft: getDashboardChatReplyDraft(),
      priorityDraft: getDashboardChatPriorityDraft(),
      confirmAction: getDashboardChatConfirmAction(),
      messageSearchOpen,
      messageSearchQuery: getDashboardChatMessageSearchQuery(),
      messageSearchActiveIndex: getDashboardChatMessageSearchActiveIndex(),
      hasOlderMessages,
      historyLoading,
      advancedThreadTemplates: dashboardChatAdvancedThreadTemplates,
      moderationOpen: getDashboardChatModerationOpen(),
      moderationState: dashboardChatModerationState,
      attachmentDraft: getDashboardChatComposerAttachmentDraft(activeThreadId),
      teamChatTitle: getDashboardChatTeamChatTitle(),
      teamChatLogoUrl: state.isOpen ? getDashboardChatTeamLogoUrl(currentUser) : "",
      groupCreatorOpen: getDashboardChatGroupCreatorOpen(),
      chatCreatorMode: getDashboardChatCreatorMode(),
      threadFilter: getDashboardChatThreadFilter(),
      threadSettingsDialog: getDashboardChatThreadSettingsDialog(),
      firstUnreadMessageId,
    });

    setDashboardChatReplyDraft(renderedWidget.replyDraft);
    if (renderedWidget.activeThreadId !== state.selectedThreadId) {
      writeDashboardChatWidgetState({
        ...state,
        selectedThreadId: renderedWidget.activeThreadId,
      });
    }

    const typingConversation = state.isOpen && activeThread?.apiThread?.databaseThreadId ? {
      logicalThreadId: activeThreadId,
      threadId: activeThread.apiThread.databaseThreadId,
      userId: currentUser.id,
      users: [...users, ...(activeThread.participants || [])],
    } : undefined;
    const renderSignature = getDashboardChatRenderSignature(renderedWidget.html);
    if (root.dataset.dashboardChatRenderSignature === renderSignature) {
      syncDashboardChatTypingConversation(typingConversation);
      if (shouldClearSubmittedComposerDraft) {
        dashboardChatSubmittedComposerDrafts.delete(previousComposerThreadId);
      }
      setDashboardChatPageScroll(false);
      observeIncoming();
      platformNavigationController.renderTopIconMenu?.();
      return;
    }

    const previousAnchor = previousChatListWasAtBottom ? null : captureChatAnchor(existingChatList);
    const previousMessageSearchInput = root.querySelector("[data-dashboard-chat-message-search]");
    const wasMessageSearchFocused = Boolean(
      previousMessageSearchInput && documentRef?.activeElement === previousMessageSearchInput
    );
    const previousMessageSearchSelectionStart = wasMessageSearchFocused ? previousMessageSearchInput.selectionStart : null;
    const previousMessageSearchSelectionEnd = wasMessageSearchFocused ? previousMessageSearchInput.selectionEnd : null;
    const wasMessageSearchToggleFocused = activeElement?.hasAttribute?.("data-dashboard-chat-search-toggle");
    const previousMessageSearchStep = activeElement?.dataset?.dashboardChatSearchStep;
    const previousInboxSearch = readInputDraft(root.querySelector("[data-dashboard-chat-filter]"));
    const previousDetails = root.querySelector("[data-dashboard-chat-details-view]");
    const previousDetailsView = previousDetails?.dataset.dashboardChatDetailsView;
    const previousDetailsScrollTop = previousDetails?.scrollTop ?? 0;
    const focusedSetting = previousDetails?.contains(activeElement) ? activeElement?.dataset.dashboardChatSettingsFocus : "";
    const wereDiagnosticsOpen = root.querySelector("[data-dashboard-chat-notification-diagnostics]")?.open;
    const previousDialogDrafts = readDashboardChatDialogDrafts(root);

    if (!patchDashboardChatStableShell(root, renderedWidget.html)) {
      root.innerHTML = renderedWidget.html;
    }
    if (getDashboardChatMessageRegionUpdateDeferred() || getDashboardChatThreadListUpdateDeferred()) {
      delete root.dataset.dashboardChatRenderSignature;
    } else {
      root.dataset.dashboardChatRenderSignature = renderSignature;
    }
    applyDashboardChatWidgetToastState(root, getDashboardChatWidgetToastState());
    restoreOpenDashboardChatMessageMenu(root, previousOpenMessageMenuState);
    if (wasNewMessageFocused && state.isOpen && !getDashboardChatGroupCreatorOpen()) {
      focusDashboardChatElement(root.querySelector("[data-dashboard-chat-create-menu-trigger]"));
    }
    restoreDashboardChatDialogDrafts(root, previousDialogDrafts);
    if (previousActiveChatThreadId === renderedWidget.activeThreadId) {
      const nextDetails = root.querySelector("[data-dashboard-chat-details-view]");
      if (wereDiagnosticsOpen) root.querySelector("[data-dashboard-chat-notification-diagnostics]")?.setAttribute("open", "");
      if (nextDetails && nextDetails.dataset.dashboardChatDetailsView === previousDetailsView) {
        nextDetails.scrollTop = previousDetailsScrollTop;
        if (focusedSetting && documentRef?.activeElement === documentRef?.body) {
          const nextSetting = [...nextDetails.querySelectorAll("[data-dashboard-chat-settings-focus]")]
            .find((element) => element.dataset.dashboardChatSettingsFocus === focusedSetting);
          focusDashboardChatElement(nextSetting);
        }
      }
    }
    if (shouldClearSubmittedComposerDraft) {
      dashboardChatSubmittedComposerDrafts.delete(previousComposerThreadId);
    }

    const nextThreadList = root.querySelector("[data-dashboard-chat-thread-list]");
    if (nextThreadList) {
      nextThreadList.scrollTop = previousThreadListScrollTop;
      nextThreadList.scrollLeft = previousThreadListScrollLeft;
    }
    if (state.isOpen && previousInboxSearch) {
      restoreInputDraft(root.querySelector("[data-dashboard-chat-filter]"), previousInboxSearch);
      if (previousInboxSearch.value) filterDashboardChatInbox(root, previousInboxSearch.value);
    }
    if (previousActiveChatThreadId === renderedWidget.activeThreadId && wasMessageSearchFocused) {
      const nextMessageSearchInput = root.querySelector("[data-dashboard-chat-message-search]");
      if (nextMessageSearchInput) {
        focusDashboardChatElement(nextMessageSearchInput);
        if (previousMessageSearchSelectionStart !== null && previousMessageSearchSelectionEnd !== null) {
          nextMessageSearchInput.setSelectionRange(previousMessageSearchSelectionStart, previousMessageSearchSelectionEnd);
        }
      }
    } else if (previousActiveChatThreadId === renderedWidget.activeThreadId && previousMessageSearchStep) {
      const step = root.querySelector(`[data-dashboard-chat-search-step="${previousMessageSearchStep}"]:not(:disabled)`);
      focusDashboardChatElement(step || root.querySelector("[data-dashboard-chat-message-search]"));
    } else if (previousActiveChatThreadId === renderedWidget.activeThreadId && wasMessageSearchToggleFocused) {
      focusDashboardChatElement(root.querySelector("[data-dashboard-chat-search-toggle]"));
    }

    const nextChatList = root.querySelector("[data-dashboard-chat-list]");
    const activeSearchMatchElement = root.querySelector("[data-dashboard-chat-search-active='true']");
    const previousChatListThreadMatches = previousActiveChatThreadId === renderedWidget.activeThreadId;
    const dashboardChatScrollToLatestRequest = getDashboardChatScrollToLatestRequest();
    const shouldForceLatestScroll = Boolean(
      dashboardChatScrollToLatestRequest.threadId &&
        dashboardChatScrollToLatestRequest.threadId === renderedWidget.activeThreadId &&
        Date.now() - Number(dashboardChatScrollToLatestRequest.requestedAt || 0) < 1800
    );
    if (activeSearchMatchElement) {
      activeSearchMatchElement.scrollIntoView({ block: "center", inline: "nearest" });
    } else if (nextChatList && shouldForceLatestScroll) {
      scrollDashboardChatListToLatest(nextChatList, renderedWidget.activeThreadId);
      clearDashboardChatScrollToLatestRequest(renderedWidget.activeThreadId);
    } else if (nextChatList && previousChatListScrollTop !== null && previousChatListThreadMatches) {
      const nextMaxScrollTop = Math.max(0, nextChatList.scrollHeight - nextChatList.clientHeight);
      const fallbackTop = preserveChatScroll
        ? previousChatListScrollTop + Math.max(0, nextChatList.scrollHeight - previousChatListScrollHeight)
        : previousChatListScrollTop;
      const nextScrollTop = resolveChatAnchor(nextChatList, previousAnchor, fallbackTop);
      if (previousChatListWasAtBottom) {
        scrollDashboardChatListToLatest(nextChatList, renderedWidget.activeThreadId);
      } else {
        applyDashboardChatListScrollTop(nextChatList, Math.min(Math.max(0, nextScrollTop), nextMaxScrollTop), renderedWidget.activeThreadId);
      }
    } else if (nextChatList && state.isOpen && (!previousWidgetWasOpen || !previousChatListThreadMatches)) {
      scrollDashboardChatListToLatest(nextChatList, renderedWidget.activeThreadId);
    }

    setDashboardChatPageScroll(false);
    const nextComposer = root.querySelector("[data-dashboard-chat-input]");
    if (nextComposer) {
      const nextComposerDraft = previousComposerThreadId === renderedWidget.activeThreadId
        ? previousComposerDraft
        : dashboardChatComposerDraftsByThread.get(renderedWidget.activeThreadId) || "";
      nextComposer.value = nextComposerDraft;
      syncDashboardChatComposerAction(nextComposer);
      resizeDashboardChatComposer(nextComposer);
      const characterCount = nextComposer.closest("[data-dashboard-chat-form]")?.querySelector("[data-dashboard-chat-character-count]");
      if (characterCount) {
        characterCount.textContent = `${String(nextComposerDraft || "").length}/${nextComposer.getAttribute("maxlength") || ""}`;
      }
      if (wasComposerFocused && previousComposerThreadId === renderedWidget.activeThreadId) {
        focusDashboardChatElement(nextComposer);
      }
      if (wasComposerFocused && previousComposerThreadId === renderedWidget.activeThreadId && previousComposerSelectionStart !== null && previousComposerSelectionEnd !== null) {
        nextComposer.setSelectionRange(previousComposerSelectionStart, previousComposerSelectionEnd);
      }
    }

    syncDashboardChatTypingConversation(typingConversation);
    observeIncoming();
    platformNavigationController.renderTopIconMenu?.();
  }

  return { renderDashboardChatView };
}
