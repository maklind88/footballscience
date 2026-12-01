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

  function renderShared(context) {
    const { activeThread, activeThreadId, currentUser, users, messages, pinnedMessages } = context;
    const files = getThreadFiles(messages, activeThreadId);
    const links = getThreadLinks(messages, activeThreadId);
    const actionItems = activeThread?.apiThread?.actionItems || activeThread?.actionItems || [];
    const tasksMarkup = renderSavedTasks({ activeThreadId, users, actionItems });
    const hasSharedItems = Boolean(pinnedMessages.length || files.length || links.length || tasksMarkup);

    return `
      <div class="dashboard-chat-details-view is-shared">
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
                <small>${escapeHtml(activeThread.avatarUrl || threadSettings.avatarUrl ? "Photo set" : threadSettings.avatarLabel || "Photo or initials")}</small>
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
    const activeTab = isSettings ? "settings" : (isDirect || context.detailsTab === "shared" ? "shared" : "people");
    const title = isSettings ? "Conversation settings" : (activeTab === "shared" ? "Shared items" : "People");
    const content = activeTab === "shared"
      ? renderShared(context)
      : activeTab === "settings"
        ? renderSettings(context)
        : renderPeople(context);

    return `
      <section class="dashboard-chat-details-panel" id="dashboardChatDetailsPanel" aria-label="${title}">
        <header>
          <strong>${title}</strong>
          <button type="button" data-dashboard-chat-details-close aria-label="Close conversation details">&times;</button>
        </header>
        <div class="dashboard-chat-details-content" id="dashboardChatDetailsContent" data-dashboard-chat-details-view="${activeTab}" tabindex="0">${content}</div>
      </section>
    `;
  }

  return Object.freeze({ renderThreadDetailsPanel });
}
