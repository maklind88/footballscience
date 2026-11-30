const DETAILS_TABS = Object.freeze(["people", "shared"]);

function isDirectThread(thread, threadId) {
  return thread?.type === "dm" || String(threadId || "").startsWith("dm:");
}

function canEditPeople(thread, threadId) {
  return Boolean(thread?.permissions?.canManageParticipants && !thread.isTeamThread && !isDirectThread(thread, threadId));
}

export function createDashboardChatDetailsRenderer(dependencies = {}) {
  const {
    escapeHtml = (value) => String(value ?? ""),
    formatUserName = () => "Staff",
    renderPresenceAvatar = () => "",
    renderPinnedMessages = () => "",
    renderAttachmentLibrary = () => "",
    renderSavedTasks = () => "",
    getThreadDetailParticipants = () => [],
    getThreadFiles = () => [],
    getThreadLinks = () => [],
  } = dependencies;

  function renderTabs(tabs, activeTab) {
    return `
      <div class="dashboard-chat-details-tabs" role="tablist" aria-label="Conversation details">
        ${tabs.map((tab) => `
          <button
            type="button"
            class="dashboard-chat-details-tab${activeTab === tab ? " is-active" : ""}"
            id="dashboard-chat-details-${tab}"
            role="tab"
            aria-selected="${activeTab === tab}"
            aria-controls="dashboardChatDetailsContent"
            tabindex="${activeTab === tab ? 0 : -1}"
            data-dashboard-chat-details-tab="${tab}"
          >${tab[0].toUpperCase()}${tab.slice(1)}</button>
        `).join("")}
      </div>
    `;
  }

  function renderPeople({ activeThread, activeThreadId, users }) {
    const participants = getThreadDetailParticipants(activeThread, users);
    const count = participants.length;

    return `
      <div class="dashboard-chat-details-view is-people">
        <div class="dashboard-chat-details-members-header">
          <span>${count} ${count === 1 ? "member" : "members"}</span>
          ${canEditPeople(activeThread, activeThreadId) ? `<button type="button" data-dashboard-chat-participant-action="add" data-dashboard-chat-participant-thread="${escapeHtml(activeThreadId)}">Edit people</button>` : ""}
        </div>
        ${count ? `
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
    const { activeThread, activeThreadId, currentUser, users, messages, pinnedMessages } = context;
    const files = getThreadFiles(messages, activeThreadId);
    const links = getThreadLinks(messages, activeThreadId);
    const actionItems = activeThread?.apiThread?.actionItems || activeThread?.actionItems || [];
    const tasksMarkup = renderSavedTasks({ activeThreadId, users, actionItems });
    const hasSharedItems = Boolean(pinnedMessages.length || files.length || links.length || tasksMarkup);

    return `
      <div class="dashboard-chat-details-view is-shared">
        ${renderSearch(context)}
        ${pinnedMessages.length ? `
          <div class="dashboard-chat-details-section">
            <strong>Pinned</strong>
            ${renderPinnedMessages(pinnedMessages, users, currentUser)}
          </div>
        ` : ""}
        ${renderAttachmentLibrary(files, links)}
        ${tasksMarkup}
        ${hasSharedItems ? "" : '<p class="dashboard-chat-details-empty">No shared items yet.</p>'}
      </div>
    `;
  }

  function renderSettings({ activeThread, activeThreadId, notificationState, notificationDiagnosticsMarkup = "" }) {
    const threadSettings = activeThread?.settings || {};
    const canManageGroup = activeThread?.type === "group" && canEditPeople(activeThread, activeThreadId);
    const notificationsEnabled = Boolean(notificationState?.enabled);

    return `
      <div class="dashboard-chat-details-view is-settings">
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
          </div>
        </div>
        ${notificationDiagnosticsMarkup}
      </div>
    `;
  }

  function renderThreadDetailsPanel(context = {}) {
    const isDirect = isDirectThread(context.activeThread, context.activeThreadId);
    const isSettings = context.detailsTab === "settings";
    const showTabs = !isSettings && !isDirect;
    const activeTab = isSettings ? "settings" : (isDirect || context.detailsTab === "shared" ? "shared" : "people");
    const title = isSettings ? "Conversation settings" : "Chat info";
    const content = activeTab === "shared"
      ? renderShared(context)
      : activeTab === "settings"
        ? renderSettings(context)
        : renderPeople(context);

    return `
      <section class="dashboard-chat-details-panel${showTabs ? " has-tabs" : ""}" id="dashboardChatDetailsPanel" aria-label="${title}">
        <header>
          <strong>${title}</strong>
          <button type="button" data-dashboard-chat-details-close aria-label="Close conversation details">&times;</button>
        </header>
        ${showTabs ? renderTabs(DETAILS_TABS, activeTab) : ""}
        <div class="dashboard-chat-details-content" id="dashboardChatDetailsContent" data-dashboard-chat-details-view="${activeTab}" ${showTabs ? `role="tabpanel" aria-labelledby="dashboard-chat-details-${activeTab}" tabindex="0"` : ""}>${content}</div>
      </section>
    `;
  }

  return Object.freeze({ renderThreadDetailsPanel });
}
