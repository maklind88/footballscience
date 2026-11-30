const DETAILS_TABS = Object.freeze(["people", "shared", "settings"]);
const DIRECT_DETAILS_TABS = Object.freeze(["shared", "settings"]);

function isDirectThread(thread, threadId) {
  return thread?.type === "dm" || String(threadId || "").startsWith("dm:");
}

export function createDashboardChatDetailsRenderer(dependencies = {}) {
  const {
    escapeHtml = (value) => String(value ?? ""),
    formatUserName = () => "Staff",
    renderPresenceAvatar = () => "",
    renderPinnedMessages = () => "",
    renderAttachmentLibrary = () => "",
    renderThreadIntelligencePanel = () => "",
    renderThreadActionPlanPanel = () => "",
    getThreadDetailParticipants = () => [],
    getThreadFiles = () => [],
    getThreadLinks = () => [],
    canClearThread = () => false,
  } = dependencies;

  function renderTabs(tabs, activeTab) {
    return `
      <div class="dashboard-chat-details-tabs" role="tablist" aria-label="Conversation details">
        ${tabs.map((tab) => `
          <button
            type="button"
            class="dashboard-chat-details-tab${activeTab === tab ? " is-active" : ""}"
            role="tab"
            aria-selected="${activeTab === tab}"
            data-dashboard-chat-details-tab="${tab}"
          >${tab[0].toUpperCase()}${tab.slice(1)}</button>
        `).join("")}
      </div>
    `;
  }

  function renderPeople({ activeThread, users }) {
    const participants = getThreadDetailParticipants(activeThread, users).slice(0, 40);

    return `
      <div class="dashboard-chat-details-view is-people" role="tabpanel">
        ${participants.length ? `
          <ul class="dashboard-chat-details-people">
            ${participants.map((participant) => `
              <li>
                ${renderPresenceAvatar(participant, "dashboard-chat-details-avatar")}
                <span class="dashboard-chat-details-person-name">${escapeHtml(formatUserName(participant))}</span>
              </li>
            `).join("")}
          </ul>
        ` : '<p class="dashboard-chat-details-empty">No participants to show.</p>'}
      </div>
    `;
  }

  function renderSearch({ messageSearchQuery, searchMatchCount, searchActiveMatchIndex, threadMessageCount }) {
    const normalizedSearch = String(messageSearchQuery || "").trim();
    const activeMatchPosition = searchMatchCount
      ? Math.min(Math.max(Number(searchActiveMatchIndex) || 0, 0), searchMatchCount - 1) + 1
      : 0;
    const searchSummary = searchMatchCount
      ? `${activeMatchPosition} of ${searchMatchCount} matches in ${threadMessageCount} messages`
      : `No matches in ${threadMessageCount} messages`;

    return `
      <label class="dashboard-chat-details-search">
        <input type="search" data-dashboard-chat-message-search value="${escapeHtml(normalizedSearch)}" placeholder="Search messages" aria-label="Search messages" autocomplete="off">
        ${normalizedSearch ? `<small>${escapeHtml(searchSummary)}</small>` : ""}
      </label>
      ${normalizedSearch ? `
        <div class="dashboard-chat-search-nav" aria-label="Search result navigation">
          <button type="button" data-dashboard-chat-search-step="previous" ${searchMatchCount > 1 ? "" : "disabled"} aria-label="Previous search result">Previous</button>
          <strong>${escapeHtml(searchMatchCount ? `${activeMatchPosition} / ${searchMatchCount}` : "0 / 0")}</strong>
          <button type="button" data-dashboard-chat-search-step="next" ${searchMatchCount > 1 ? "" : "disabled"} aria-label="Next search result">Next</button>
        </div>
      ` : ""}
    `;
  }

  function renderShared(context) {
    const { activeThread, activeThreadId, activeThreadLabel, currentUser, users, messages, pinnedMessages } = context;
    const files = getThreadFiles(messages, activeThreadId);
    const links = getThreadLinks(messages, activeThreadId);
    const actionItems = activeThread?.apiThread?.actionItems || activeThread?.actionItems || [];
    const hasSharedItems = Boolean(pinnedMessages.length || files.length || links.length);
    const assistantMarkup = hasSharedItems || actionItems.length ? `
      ${renderThreadIntelligencePanel({ activeThreadId, activeThreadLabel, messages, pinnedMessages, users, currentUser })}
      ${renderThreadActionPlanPanel({
        activeThreadId,
        messages,
        pinnedMessages,
        users,
        currentUser,
        actionItems,
      })}
    `.trim() : "";

    return `
      <div class="dashboard-chat-details-view is-shared" role="tabpanel">
        ${renderSearch(context)}
        ${pinnedMessages.length ? `
          <div class="dashboard-chat-details-section">
            <strong>Pinned</strong>
            ${renderPinnedMessages(pinnedMessages, users, currentUser)}
          </div>
        ` : ""}
        ${renderAttachmentLibrary(files, links)}
        ${hasSharedItems ? "" : '<p class="dashboard-chat-details-empty">No shared items yet.</p>'}
        ${assistantMarkup ? `
          <details class="dashboard-chat-assistant-section">
            <summary>Conversation assistant</summary>
            <div>${assistantMarkup}</div>
          </details>
        ` : ""}
      </div>
    `;
  }

  function renderSettings({ activeThread, activeThreadId, currentUser, notificationState, notificationDiagnosticsMarkup = "" }) {
    const participants = getThreadDetailParticipants(activeThread, []).slice(0, 40);
    const threadSettings = activeThread?.settings || {};
    const canManageParticipants = Boolean(activeThread?.permissions?.canManageParticipants && !activeThread?.isTeamThread && !isDirectThread(activeThread, activeThreadId));
    const canManageGroup = activeThread?.type === "group" && canManageParticipants;
    const canArchiveForMe = Boolean(activeThread?.permissions?.canArchiveForMe && !activeThread?.isTeamThread);
    const canDeleteForMe = Boolean(activeThread?.permissions?.canDeleteForMe && !activeThread?.isTeamThread);
    const canLeaveThread = Boolean(activeThread?.permissions?.canLeave && activeThread?.type === "group");
    const canBlockThread = Boolean(activeThread?.permissions?.canBlock && activeThread?.type === "dm");
    const canClearActiveThread = Boolean(canClearThread(currentUser, activeThread));
    const notificationsEnabled = Boolean(notificationState?.enabled);

    return `
      <div class="dashboard-chat-details-view is-settings" role="tabpanel">
        <div class="dashboard-chat-details-section">
          <div class="dashboard-chat-settings-grid">
            <button type="button" data-dashboard-chat-thread-setting="toggle-mute" data-dashboard-chat-thread-setting-thread="${escapeHtml(activeThreadId)}" aria-pressed="${Boolean(threadSettings.muted)}" class="${threadSettings.muted ? "is-active" : ""}">
              <span>${threadSettings.muted ? "Muted" : "Mute"}</span>
              <small>${threadSettings.muted ? "Notifications paused" : "Pause this chat"}</small>
            </button>
            <button type="button" data-dashboard-chat-thread-setting="toggle-pin" data-dashboard-chat-thread-setting-thread="${escapeHtml(activeThreadId)}" aria-pressed="${Boolean(threadSettings.pinned)}" class="${threadSettings.pinned ? "is-active" : ""}">
              <span>${threadSettings.pinned ? "Pinned" : "Pin"}</span>
              <small>${threadSettings.pinned ? "Shown first" : "Keep near top"}</small>
            </button>
            <button type="button" data-dashboard-chat-widget-toggle-notifications aria-pressed="${notificationsEnabled}">
              <span>Device notifications</span>
              <small>${notificationsEnabled ? "On" : "Off"}</small>
            </button>
            ${canManageGroup ? `
              <button type="button" data-dashboard-chat-thread-setting="rename" data-dashboard-chat-thread-setting-thread="${escapeHtml(activeThreadId)}">
                <span>Rename group</span>
                <small>${escapeHtml(threadSettings.customTitle || "Set group name")}</small>
              </button>
              <button type="button" data-dashboard-chat-thread-setting="avatar" data-dashboard-chat-thread-setting-thread="${escapeHtml(activeThreadId)}">
                <span>Group image</span>
                <small>${escapeHtml(threadSettings.avatarUrl ? "Photo set" : threadSettings.avatarLabel || "Photo or initials")}</small>
              </button>
            ` : ""}
            ${canManageParticipants ? `
              <button type="button" data-dashboard-chat-participant-action="add" data-dashboard-chat-participant-thread="${escapeHtml(activeThreadId)}">
                <span>Edit people</span>
                <small>${escapeHtml(`${participants.length || 0} participant${participants.length === 1 ? "" : "s"}`)}</small>
              </button>
            ` : ""}
          </div>
        </div>
        ${(canArchiveForMe || canDeleteForMe || canLeaveThread || canBlockThread || canClearActiveThread || canManageGroup || notificationDiagnosticsMarkup) ? `
          <details class="dashboard-chat-details-actions" data-dashboard-chat-details-actions>
            <summary>More actions</summary>
            <div class="dashboard-chat-settings-grid">
              ${canArchiveForMe ? `<button type="button" data-dashboard-chat-thread-user-state="archive" data-dashboard-chat-thread-user-state-thread="${escapeHtml(activeThreadId)}"><span>Archive</span><small>Hide from your inbox</small></button>` : ""}
              ${canDeleteForMe ? `<button type="button" class="is-danger" data-dashboard-chat-thread-user-state="delete" data-dashboard-chat-thread-user-state-thread="${escapeHtml(activeThreadId)}"><span>Delete for me</span><small>Remove your copy</small></button>` : ""}
              ${canLeaveThread ? `<button type="button" class="is-danger" data-dashboard-chat-leave-thread="${escapeHtml(activeThreadId)}"><span>Leave group</span><small>Remove yourself</small></button>` : ""}
              ${canBlockThread ? `<button type="button" class="is-danger" data-dashboard-chat-thread-user-state="block" data-dashboard-chat-thread-user-state-thread="${escapeHtml(activeThreadId)}"><span>Block chat</span><small>Remove this direct chat</small></button>` : ""}
              ${canClearActiveThread ? `<button type="button" class="is-danger" data-dashboard-clear-thread data-dashboard-chat-clear-thread="${escapeHtml(activeThreadId)}"><span>Clear chat</span><small>Delete for everyone</small></button>` : ""}
              ${canManageGroup ? `<button type="button" class="is-danger" data-dashboard-chat-archive-thread="${escapeHtml(activeThreadId)}"><span>Delete group</span><small>Remove group for everyone</small></button>` : ""}
            </div>
            ${notificationDiagnosticsMarkup}
          </details>
        ` : ""}
      </div>
    `;
  }

  function renderThreadDetailsPanel(context = {}) {
    const isDirect = isDirectThread(context.activeThread, context.activeThreadId);
    const tabs = isDirect ? DIRECT_DETAILS_TABS : DETAILS_TABS;
    const requestedTab = String(context.detailsTab || "").trim().toLowerCase();
    const activeTab = tabs.includes(requestedTab) ? requestedTab : tabs[0];
    const content = activeTab === "shared"
      ? renderShared(context)
      : activeTab === "settings"
        ? renderSettings(context)
        : renderPeople(context);

    return `
      <section class="dashboard-chat-details-panel${isDirect ? " is-direct" : ""}" aria-label="Conversation details">
        <header>
          <strong>Conversation details</strong>
          <button type="button" data-dashboard-chat-details-close aria-label="Close conversation details">&times;</button>
        </header>
        ${renderTabs(tabs, activeTab)}
        <div class="dashboard-chat-details-content">${content}</div>
      </section>
    `;
  }

  return Object.freeze({ renderThreadDetailsPanel });
}
