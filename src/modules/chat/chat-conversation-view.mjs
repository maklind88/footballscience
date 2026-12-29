import { renderDashboardChatDirectCreate } from "./chat-direct-create.mjs";
import { renderDashboardChatGroupCreateForm } from "./chat-group-create.mjs";
import { renderDashboardChatConversationMenuItem } from "./chat-conversation-menu.mjs";
import { renderChatBoardPreview } from "./chat-board-share.mjs";
import { isStaffPlatformAccount } from "../../core/staff-platform-account.mjs";
import { staffAlertBrand } from "../platform/staff-alert-brand.mjs";
import { homeIcon } from "../home/home-icons.mjs";
import {
  chatSearchIconMarkup, chatNavIconMarkup, getFirstUnreadMessageId, normalizeDashboardChatApiStatus,
  getStableDashboardChatApiDisplayStatus, renderDashboardChatApiStatusBanner,
} from "./chat-message-format.mjs";

export function createChatConversationView({
  teamThreadId, messageLimit, conversationMessageLimit, maxMessageLength, isVoiceRecordingSupported,
  groupNameMinLength, priorityOptions, escapeHtml, formatUserName, renderPresenceAvatar,
  renderReplyReference, renderPinnedMessages, getPinnedMessagesForThread, canClearThread,
  isStaffChatRecipient, getLatestThread, isDirectConversation, isTeamConversation,
  shouldShowThreadInInbox, getThreadStatus, getNormalizedThreadFilter, doesThreadMatchFilter,
  renderConversationTrustStrip, renderThreadFilters, renderThreadFilterEmpty, renderThreadAvatarStack,
  renderMessagesWithDateSeparators, renderThreadItem, renderConfirmDialog, renderThreadSettingsDialog,
  getDirectThreadForUser, renderAttachmentDraft, attachmentMenuMarkup, renderThreadDetailsPanel,
  resolveReplyDraft, renderConversationSearch, renderConversationEmptyState,
}) {
  function render(options = {}) {
    const {
      currentUser,
      users = [],
      notificationState = { enabled: true },
      apiStatus = null,
      state = { isOpen: false, selectedThreadId: teamThreadId },
      messages = [],
      threads = [],
      activeThreadId = threads.some((thread) => thread.threadId === state.selectedThreadId)
        ? state.selectedThreadId
        : threads[0]?.threadId || teamThreadId,
      unreadCount = 0,
      detailsOpen = false,
      mobileConversationOpen = true,
      replyDraft = null,
      priorityDraft = "normal",
      confirmAction = null,
      messageSearchOpen = false,
      messageSearchQuery = "",
      messageSearchActiveIndex = 0,
      hasOlderMessages = false,
      historyLoading = false,
      attachmentDraft = null,
      teamChatTitle = "Team Chat",
      teamChatLogoUrl = "",
      groupCreatorOpen = false,
      chatCreatorMode = "group",
      threadFilter = "all",
      threadSettingsDialog = null,
      firstUnreadMessageId = "",
      recentEmojis = [],
      detailsTab = "people",
    } = options;
    const isOpen = Boolean(state.isOpen);
    const showVoiceRecording = isOpen && isVoiceRecordingSupported();
    const activeThread = threads.find((thread) => thread.threadId === activeThreadId);
    const hasThreadMessages = messages.filter((message) =>
      message.threadId === activeThreadId && message.status !== "preview" &&
      !message.previewOnly && !message.metadata?.previewOnly
    );
    const headerSearchQuery = messageSearchOpen ? String(messageSearchQuery || "") : "";
    const normalizedMessageSearch = headerSearchQuery.trim().toLowerCase();
    const searchedMessages = normalizedMessageSearch
      ? hasThreadMessages.filter((message) =>
          `${message.text || ""} ${formatUserName(users.find((user) => user.id === message.userId) || message.author || {})}`
            .toLowerCase()
            .includes(normalizedMessageSearch)
        )
      : hasThreadMessages;
    const searchMatchCount = normalizedMessageSearch ? searchedMessages.length : 0;
    const normalizedSearchActiveIndex = Number.isFinite(Number(messageSearchActiveIndex)) ? Math.trunc(Number(messageSearchActiveIndex)) : 0;
    const searchActiveMatchIndex = normalizedMessageSearch && searchMatchCount
      ? ((normalizedSearchActiveIndex % searchMatchCount) + searchMatchCount) % searchMatchCount
      : 0;
    const activeSearchMatchId = normalizedMessageSearch && searchMatchCount ? searchedMessages[searchActiveMatchIndex]?.id || "" : "";
    const activeMessageLimit = normalizedMessageSearch
      ? messageLimit
      : Math.max(messageLimit, Number(conversationMessageLimit) || messageLimit);
    const visibleSearchWindowStart = normalizedMessageSearch && searchedMessages.length > activeMessageLimit
      ? Math.max(0, Math.min(searchActiveMatchIndex - Math.floor(activeMessageLimit / 2), searchedMessages.length - activeMessageLimit))
      : Math.max(0, searchedMessages.length - activeMessageLimit);
    const conversationMessages = historyLoading
      ? []
      : searchedMessages.slice(visibleSearchWindowStart, visibleSearchWindowStart + activeMessageLimit);
    const requestedFirstUnreadMessageId = normalizedMessageSearch ? "" : String(firstUnreadMessageId || getFirstUnreadMessageId(hasThreadMessages, currentUser)).trim();
    const visibleFirstUnreadMessageId = requestedFirstUnreadMessageId && conversationMessages.some((message) => String(message.id) === requestedFirstUnreadMessageId)
      ? requestedFirstUnreadMessageId
      : "";
    const pinnedMessages = getPinnedMessagesForThread(messages, activeThreadId);
    const latestThread = threads.find((thread) => thread.unreadCount) || getLatestThread(threads);
    const activeThreadLabel = activeThread?.label || teamChatTitle;
    const activeThreadStatus = isDirectConversation(activeThread) ? getThreadStatus(activeThread, users) : "";
    const activeThreadSubLabel = activeThread
      ? activeThreadStatus
      : "No messages";
    const headerParticipants = [activeThread?.participant].filter(Boolean);
    const headerClubLogoUrl = isTeamConversation(activeThread, activeThreadId) ? teamChatLogoUrl : "";
    const launcherThread = activeThread || latestThread;
    const launcherLabel = launcherThread?.label || teamChatTitle;
    const launcherUnreadDisplay = unreadCount > 99 ? "99+" : String(unreadCount);
    const launcherUnreadLabel = unreadCount
      ? `, ${unreadCount} unread chat message${unreadCount === 1 ? "" : "s"}`
      : "";
    const normalizedApiStatus = getStableDashboardChatApiDisplayStatus(normalizeDashboardChatApiStatus(apiStatus));
    const apiStatusBannerMarkup = renderDashboardChatApiStatusBanner(normalizedApiStatus, activeThreadId, escapeHtml);
    const directCreateUsers = users.filter((user) => isStaffChatRecipient(user) && user.id !== currentUser?.id);
    const normalizedChatCreatorMode = chatCreatorMode === "dm" ? "dm" : "group";
    const normalizedThreadFilter = getNormalizedThreadFilter(threadFilter);
    const inboxThreads = threads.filter(shouldShowThreadInInbox);
    const rooms = threads.filter((thread) => thread?.threadId && !isDirectConversation(thread));
    const filteredThreads = normalizedThreadFilter === "rooms"
      ? rooms
      : inboxThreads.filter((thread) => doesThreadMatchFilter(thread, normalizedThreadFilter));
    const threadFilterMarkup = renderThreadFilters(normalizedThreadFilter, inboxThreads, rooms.length);
    const conversationTrustMarkup = renderConversationTrustStrip({ status: normalizedApiStatus, activeThread, messages: hasThreadMessages, currentUser, users });
    const chatStatusOverlayMarkup = apiStatusBannerMarkup || conversationTrustMarkup
      ? `<div class="dashboard-chat-status-overlay" data-dashboard-chat-status-overlay>${apiStatusBannerMarkup}${conversationTrustMarkup}</div>`
      : "";
    const groupCreateOverlayMarkup = groupCreatorOpen
      ? `
          <div class="dashboard-chat-group-create-overlay" data-dashboard-chat-group-create-backdrop>
            <section id="dashboardChatGroupCreateDialog" class="dashboard-chat-group-create-card${normalizedChatCreatorMode === "group" ? " is-group-creation" : " is-direct-creation"}" role="dialog" aria-modal="true" aria-keyshortcuts="Escape" aria-labelledby="dashboardChatGroupCreateTitle" tabindex="-1">
              <header>
                <span>
                  <strong id="dashboardChatGroupCreateTitle">${normalizedChatCreatorMode === "dm" ? "New message" : "New group"}</strong>
                </span>
                ${normalizedChatCreatorMode === "dm" && directCreateUsers.length ? '<button type="button" class="dashboard-chat-create-group-link" data-dashboard-chat-open-group-creator>New group</button>' : ""}
                <button type="button" class="dashboard-chat-group-create-close" aria-controls="dashboardChatGroupCreateDialog" aria-label="${normalizedChatCreatorMode === "dm" ? "Close new chat dialog" : "Close new group dialog"}" title="${normalizedChatCreatorMode === "dm" ? "Close new chat dialog" : "Close new group dialog"}" data-dashboard-chat-group-create-close>×</button>
              </header>
              ${normalizedChatCreatorMode === "dm"
                ? renderDashboardChatDirectCreate({ users: directCreateUsers, escapeHtml, formatUserName, renderPresenceAvatar, findExistingThread: (user) => getDirectThreadForUser(user, threads, currentUser) })
                : renderDashboardChatGroupCreateForm({ users: directCreateUsers, groupNameMinLength, escapeHtml, formatUserName, renderPresenceAvatar, searchIconMarkup: chatSearchIconMarkup })}
            </section>
          </div>
        `
      : "";
    const newMessageButtonMarkup = directCreateUsers.length
      ? `
          <button type="button" class="dashboard-chat-new-message" ${options.readOnly ? 'disabled' : ''} data-dashboard-chat-create-menu-trigger data-dashboard-chat-open-direct-creator aria-haspopup="dialog">
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" fill="none"><path d="M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6M9 15l1-4L19 2l3 3-9 9-4 1ZM17 4l3 3"/></svg> New message
          </button>
        `
      : "";
    const attachmentReady = attachmentDraft?.status === "uploaded" ||
      (attachmentDraft?.board && ["review", "failed"].includes(attachmentDraft.status));
    const attachmentDraftMarkup = attachmentDraft?.board
      ? renderChatBoardPreview(attachmentDraft, activeThreadLabel, escapeHtml)
      : renderAttachmentDraft(attachmentDraft);
    const replyState = resolveReplyDraft(replyDraft, activeThreadId, messages);
    const replyComposerMarkup = replyState.activeReplyMessage
      ? renderReplyReference(replyState.activeReplyMessage, users, { cancelable: true })
      : "";
    const emojiSections = [
      { key: "recent", label: "Recent", emojis: Array.from(new Set(recentEmojis)).slice(0, 14) },
      { key: "faces", label: "Smileys", emojis: ["😀", "😂", "🤣", "😊", "😍", "😘", "😎", "😢", "😭", "😮", "😡", "🤔", "🥳", "🤩"] },
      { key: "gestures", label: "Gestures", emojis: ["👍", "👏", "🙌", "🙏", "🤝", "💪", "👌", "👀", "👋", "🤞", "✌️", "🙋"] },
      { key: "hearts", label: "Hearts", emojis: ["❤️", "🧡", "💛", "💚", "💙", "💜", "🤍", "🫶"] },
      { key: "football", label: "Football", emojis: ["⚽", "🏆", "🎯", "💯", "⭐", "🔥", "🎉", "✅", "🚀", "🥇", "📋", "⏱️"] },
    ].filter((section) => section.emojis.length);
    const emojiPickerMarkup = `
      <details class="dashboard-chat-compose-more dashboard-chat-more-menu dashboard-chat-emoji-menu">
        <summary class="dashboard-chat-emoji-toggle" aria-label="Open emoji picker" title="Insert emoji">
          <span aria-hidden="true">&#9786;&#65038;</span>
        </summary>
        <div class="dashboard-chat-more-menu-panel dashboard-chat-compose-more-panel dashboard-chat-emoji-picker" role="menu" aria-label="Insert emoji">
          ${emojiSections.map((section) => `
            <section class="dashboard-chat-emoji-section is-${escapeHtml(section.key)}">
              <strong>${escapeHtml(section.label)}</strong>
              ${section.emojis.map((emoji) => `
                <button type="button" class="dashboard-chat-emoji" data-dashboard-chat-emoji="${escapeHtml(emoji)}" aria-label="Insert ${escapeHtml(emoji)}" title="${escapeHtml(emoji)}">
                  ${escapeHtml(emoji)}
                </button>
              `).join("")}
            </section>
          `).join("")}
        </div>
      </details>
    `;
    let mentionSource = activeThread?.isTeamThread ? directCreateUsers : [];
    if (activeThread?.type === "group") {
      // A participant's role is local to the group. Check staff eligibility in the platform directory.
      const staffIds = new Set(directCreateUsers.map(user => user.id));
      mentionSource = Array.isArray(activeThread.participants)
        ? activeThread.participants.filter(user => isStaffPlatformAccount(user) && !user.leftAt && !user.left_at && staffIds.has(user.id))
        : [];
    }
    const mentionOptions = mentionSource
      .map((user) => {
        const name = formatUserName(user);
        const token = String(user.username || user.email || name.replace(/\s+/g, "."))
          .split("@", 1)[0]
          .trim()
          .replace(/^@/, "")
          .replace(/[^a-zA-Z0-9._-]/g, "");
        return token ? { user, name, token } : null;
      })
      .filter(Boolean)
      .slice(0, 30);
    const mentionPickerMarkup = mentionOptions.length
      ? `
          <div class="dashboard-chat-mention-picker" data-dashboard-chat-mention-picker role="listbox" aria-label="Mention a teammate" hidden>
            ${mentionOptions.map(({ user, name, token }) => `
              <button type="button" role="option" data-dashboard-chat-mention-option data-dashboard-chat-mention-token="${escapeHtml(token)}" data-dashboard-chat-mention-search="${escapeHtml(`${name} ${token}`.toLowerCase())}">
                ${renderPresenceAvatar(user, "dashboard-chat-mention-avatar")}
                <span><strong>${escapeHtml(name)}</strong><small>@${escapeHtml(token)}</small></span>
              </button>
            `).join("")}
          </div>
        `
      : "";
    const trimmedLauncherLabel = launcherLabel.trim() || teamChatTitle;
    const launcherActionLabel = /\bchat\b/i.test(trimmedLauncherLabel)
      ? `Open ${trimmedLauncherLabel}${launcherUnreadLabel}`
      : `Open chat with ${trimmedLauncherLabel}${launcherUnreadLabel}`;
    const widgetDialogLabel = /\bchat$/i.test(trimmedLauncherLabel)
      ? `${trimmedLauncherLabel} panel`
      : `${trimmedLauncherLabel} chat panel`;
    const widgetDialogAttributes = isOpen
      ? ` role="dialog" aria-modal="false" aria-keyshortcuts="Escape" aria-label="${escapeHtml(widgetDialogLabel)}"`
      : "";
    const mobileInboxSubLabel = unreadCount ? `${unreadCount} unread` : "Inbox";
    const headerCanManageParticipants = Boolean(activeThread?.permissions?.canManageParticipants && !activeThread?.isTeamThread);
    const headerCanManageGroup = Boolean(activeThread && activeThread.type === "group" && headerCanManageParticipants);
    const headerCanClearThread = Boolean(canClearThread(currentUser, activeThread));
    const headerCanArchiveForMe = Boolean(activeThread?.permissions?.canArchiveForMe && !activeThread?.isTeamThread);
    const headerCanDeleteForMe = Boolean(activeThread?.permissions?.canDeleteForMe && !activeThread?.isTeamThread);
    const headerCanLeaveThread = Boolean(activeThread?.permissions?.canLeave && activeThread?.type === "group");
    const headerCanBlockThread = Boolean(activeThread?.permissions?.canBlock && activeThread?.type === "dm");
    return {
      activeThreadId,
      replyDraft: replyState.replyDraft,
      html: `
    <aside${widgetDialogAttributes} class="dashboard-chat-widget${isOpen ? " is-open" : ""}${mobileConversationOpen ? " is-mobile-conversation" : " is-mobile-inbox"}${state.compact ? " is-chat-compact" : ""}">
      ${
        isOpen
          ? `
            <header class="dashboard-chat-widget-header">
              <button type="button" class="dashboard-chat-compact-back" data-dashboard-chat-compact-back aria-label="Return to inbox">
                <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>
              </button>
              <div class="dashboard-chat-widget-title">
                ${renderThreadAvatarStack(activeThread, headerParticipants, headerClubLogoUrl)}
                <span class="dashboard-chat-widget-title-copy dashboard-chat-header-desktop-label">
                  <span>${escapeHtml(activeThreadLabel)}</span>
                  ${activeThreadStatus ? `<small>${escapeHtml(activeThreadStatus)}</small>` : ""}
                </span>
                <span class="dashboard-chat-widget-title-copy dashboard-chat-header-mobile-label is-inbox">
                  <span>Chats</span>
                  <small>${escapeHtml(mobileInboxSubLabel)}</small>
                </span>
                <span class="dashboard-chat-widget-title-copy dashboard-chat-header-mobile-label is-conversation">
                  <span>${escapeHtml(activeThreadLabel)}</span>
                  ${activeThreadSubLabel ? `<small>${escapeHtml(activeThreadSubLabel)}</small>` : ""}
                </span>
              </div>
              <div class="dashboard-chat-widget-actions">
                <button type="button" data-dashboard-chat-resize aria-label="${state.compact ? "Expand chat" : "Compact chat"}" title="${state.compact ? "Expand chat" : "Compact chat"}">
                  <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                    ${state.compact ? '<path d="M4 10V4h6M20 14v6h-6M4 4l6 6m10 10-6-6"/>' : '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M14 4v16"/>'}
                  </svg>
                </button>
                <details class="dashboard-chat-more-menu" data-dashboard-chat-menu-thread="${escapeHtml(activeThreadId)}">
                  <summary aria-label="Open chat menu"><span class="dashboard-chat-action-icon" aria-hidden="true">&#8230;</span></summary>
                  <div class="dashboard-chat-more-menu-panel">
                    ${!isDirectConversation(activeThread) ? renderDashboardChatConversationMenuItem("people", "data-dashboard-chat-open-people") : ""}
                    ${renderDashboardChatConversationMenuItem("shared", "data-dashboard-chat-open-shared")}
                    ${renderDashboardChatConversationMenuItem("settings", "data-dashboard-chat-open-settings")}
                    ${
                      headerCanArchiveForMe
                        ? renderDashboardChatConversationMenuItem("archive", `data-dashboard-chat-thread-user-state="archive" data-dashboard-chat-thread-user-state-thread="${escapeHtml(activeThreadId)}"`)
                        : ""
                    }
                    ${
                      headerCanDeleteForMe
                        ? renderDashboardChatConversationMenuItem("personalDelete", `data-dashboard-chat-thread-user-state="delete" data-dashboard-chat-thread-user-state-thread="${escapeHtml(activeThreadId)}"`)
                        : ""
                    }
                    ${
                      headerCanLeaveThread
                        ? renderDashboardChatConversationMenuItem("leave", `data-dashboard-chat-leave-thread="${escapeHtml(activeThreadId)}"`)
                        : ""
                    }
                    ${
                      headerCanBlockThread
                        ? renderDashboardChatConversationMenuItem("block", `data-dashboard-chat-thread-user-state="block" data-dashboard-chat-thread-user-state-thread="${escapeHtml(activeThreadId)}"`)
                        : ""
                    }
                    ${
                      headerCanClearThread
                        ? renderDashboardChatConversationMenuItem("deleteHistory", `data-dashboard-clear-thread data-dashboard-chat-clear-thread="${escapeHtml(activeThreadId)}"`)
                        : ""
                    }
                    ${
                      headerCanManageGroup
                        ? renderDashboardChatConversationMenuItem("deleteGroup", `data-dashboard-chat-more-archive-thread="${escapeHtml(activeThreadId)}"`)
                        : ""
                    }
                  </div>
                </details>
                <button
                  type="button"
                  class="dashboard-chat-widget-close"
                  data-dashboard-chat-widget-toggle
                  aria-expanded="true"
                  aria-controls="dashboardChatWidgetRoot"
                  aria-label="${escapeHtml(`Close ${widgetDialogLabel}`)}"
                  title="${escapeHtml(`Close ${widgetDialogLabel}`)}"
                >
                  &times;
                </button>
              </div>
            </header>
          `
          : `
            <button type="button" class="dashboard-chat-launcher" data-dashboard-chat-widget-toggle aria-expanded="false" aria-controls="dashboardChatWidgetRoot" aria-haspopup="dialog" aria-label="${escapeHtml(launcherActionLabel)}" title="${escapeHtml(launcherActionLabel)}">
              <span class="dashboard-chat-launcher-icon" aria-hidden="true">
                ${chatNavIconMarkup}
              </span>
              <span class="dashboard-chat-launcher-label" aria-hidden="true">Chat</span>
              ${unreadCount ? `<span class="dashboard-chat-header-badge is-unread" aria-hidden="true">${escapeHtml(launcherUnreadDisplay)}</span>` : ""}
            </button>
          `
      }
      <div class="dashboard-chat-widget-toast" data-dashboard-chat-widget-toast aria-live="polite" aria-atomic="true" hidden>
        <button type="button" class="dashboard-chat-widget-toast-open staff-alert-open" data-dashboard-chat-toast-open>
          <span data-dashboard-chat-toast-brand hidden aria-hidden="true">${staffAlertBrand("chat")}</span>
          <span class="staff-alert-title" data-dashboard-chat-toast-text></span>
          <span class="staff-alert-detail" data-dashboard-chat-toast-context hidden></span>
        </button>
        <button type="button" class="dashboard-chat-widget-toast-dismiss staff-alert-close" data-dashboard-chat-toast-dismiss aria-label="Dismiss chat notification" title="Dismiss chat notification">${homeIcon("x")}</button>
      </div>
      ${renderConfirmDialog(confirmAction)}
      ${isOpen ? groupCreateOverlayMarkup : ""}
      ${isOpen ? renderThreadSettingsDialog(threadSettingsDialog, threads, users, currentUser) : ""}
      ${isOpen && detailsOpen ? renderThreadDetailsPanel({ activeThread, activeThreadId, currentUser, users, messages, pinnedMessages, notificationState, detailsTab }) : ""}
      <div class="dashboard-chat-widget-body">
        <section class="dashboard-chat-thread-list" aria-label="Chat threads">
          <div class="dashboard-chat-inbox-head">
            <div>
              <strong>Inbox</strong>
            </div>
            ${newMessageButtonMarkup}
            <div class="dashboard-chat-inbox-search">
              ${chatSearchIconMarkup}
              <input
                type="search"
                data-dashboard-chat-filter
                autocomplete="off"
                placeholder="Search"
                aria-label="Search chat threads"
              />
            </div>
            ${threadFilterMarkup}
          </div>
          <div class="dashboard-chat-thread-scroll" data-dashboard-chat-thread-list>
            ${filteredThreads.length
              ? filteredThreads
                  .map((thread) =>
                    renderThreadItem(
                      thread,
                      currentUser,
                      users,
                      thread.threadId === activeThreadId,
                      thread.unreadCount,
                      teamChatLogoUrl
                    )
                  )
                  .join("")
              : renderThreadFilterEmpty(normalizedThreadFilter)}
          </div>
        </section>
        <section class="dashboard-chat-conversation" aria-label="Active conversation">
          <div class="dashboard-chat-mobile-thread-bar">
            <button type="button" data-dashboard-chat-mobile-back aria-label="Back to inbox">&#8592;</button>
            <span>
              <strong>${escapeHtml(activeThreadLabel)}</strong>
              <small>${escapeHtml(activeThreadSubLabel)}</small>
            </span>
          </div>
          ${isOpen ? renderConversationSearch(headerSearchQuery, searchMatchCount, searchActiveMatchIndex, messageSearchOpen) : ""}
          ${chatStatusOverlayMarkup}
          ${renderPinnedMessages(pinnedMessages, users, currentUser)}
          ${isOpen ? `<button type="button" class="dashboard-chat-unread-jump" data-dashboard-chat-jump-unread="${escapeHtml(activeThreadId)}" hidden>
            <span data-dashboard-chat-new-count></span>
            <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M12 3v17m-6-6 6 6 6-6"/></svg>
          </button>` : ""}
          <div class="dashboard-chat-list" id="dashboardChatMessageList" data-dashboard-chat-list data-dashboard-chat-active-thread="${escapeHtml(activeThreadId)}" data-dashboard-chat-direct="${isDirectConversation(activeThread) ? 'true' : 'false'}" aria-live="polite"${historyLoading ? ' aria-busy="true"' : ""}>
            ${hasOlderMessages && !historyLoading && !normalizedMessageSearch ? `<button type="button" class="dashboard-chat-load-more" data-dashboard-chat-load-earlier="${escapeHtml(activeThreadId)}">Load earlier</button>` : ""}
            ${historyLoading
              ? '<div class="dashboard-chat-history-loading" data-dashboard-chat-history-loading role="status">Loading messages…</div>'
              : conversationMessages.length
                ? renderMessagesWithDateSeparators(conversationMessages, users, currentUser, { searchQuery: normalizedMessageSearch, activeSearchMatchId, firstUnreadMessageId: visibleFirstUnreadMessageId })
                : renderConversationEmptyState(activeThread, activeThreadLabel, Boolean(normalizedMessageSearch))}
          </div>
          ${replyComposerMarkup}
          ${attachmentDraftMarkup}
          ${isOpen ? `
            <div class="dashboard-chat-typing" data-dashboard-chat-typing role="status">
              <div data-dashboard-chat-typing-dots aria-hidden="true" hidden><i></i><i></i><i></i></div>
              <small data-dashboard-chat-typing-text></small>
            </div>
          ` : ""}
          <div class="dashboard-chat-voice-host"></div>
          ${options.readOnly ? '<div role="status">Chat is read only.</div>' : ""}
          <form class="dashboard-chat-form" ${options.readOnly ? 'inert aria-disabled="true"' : ""} data-dashboard-chat-form data-dashboard-chat-composer-thread="${escapeHtml(activeThreadId)}"${attachmentDraft ? " data-dashboard-chat-attachment-draft" : ""}${attachmentReady ? " data-dashboard-chat-attachment-ready" : ""}>
            ${attachmentMenuMarkup}
            <div class="dashboard-chat-input-shell">
              ${
                replyState.activeReplyMessage || (attachmentDraft && !attachmentDraft.board) || priorityDraft !== "normal"
                  ? `<div class="dashboard-chat-compose-status" aria-live="polite">
                      ${replyState.activeReplyMessage ? `<span>Reply</span>` : ""}
                      ${attachmentDraft && !attachmentDraft.board ? `<span>${escapeHtml(attachmentDraft.status === "failed" ? "Attachment failed" : attachmentDraft.status === "uploading" ? "Uploading file" : "File ready")}</span>` : ""}
                      ${priorityDraft !== "normal" ? `<span>${escapeHtml((priorityOptions.find((option) => option.key === priorityDraft)?.label || priorityDraft))}</span>` : ""}
                    </div>`
                  : ""
              }
              <textarea
                name="message"
                data-dashboard-chat-input
                autocomplete="off"
                rows="1"
                maxlength="${maxMessageLength}"
                ${options.readOnly ? "readonly" : ""}
                placeholder="${options.readOnly ? 'Read only' : 'Message'}"
                aria-label="${escapeHtml(`Message ${activeThreadLabel}`)}"
              ></textarea>
              ${emojiPickerMarkup}
              ${mentionPickerMarkup}
            </div>
            ${showVoiceRecording ? `<button type="button" class="dashboard-chat-record-voice" data-dashboard-chat-record-voice aria-label="Record voice message" title="Record voice message"${attachmentDraft ? " hidden" : ""}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <rect x="9" y="3" width="6" height="12" rx="3" />
                <path d="M5.5 11.5v.5a6.5 6.5 0 0 0 13 0v-.5M12 18.5V22" />
              </svg>
            </button>` : ""}
            <button type="submit" aria-label="Send message" title="Send message"${showVoiceRecording && !attachmentDraft ? " hidden" : ""}${!attachmentReady ? " disabled" : ""}>
              <span class="dashboard-chat-send-icon" aria-hidden="true">&#8593;</span>
              <span class="dashboard-chat-send-label">Send</span>
            </button>
          </form>
        </section>
      </div>
    </aside>
  `,
    };
  }

  return { render };
}
