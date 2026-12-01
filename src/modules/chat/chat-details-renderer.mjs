const settingsIcons = {
  mute: '<path d="M10 5.2a4.5 4.5 0 0 1 6.5 4v2.3m2 6.5H5.5c1.5-1.7 2-3.1 2-5.5V9.2m2.8 11a2.2 2.2 0 0 0 3.4 0M3 3l18 18"/>',
  pin: '<path d="m15.5 3.5 5 5-3.1 1.3-2.3 4.1.4 2.9-1 1-8.3-8.3 1-1 2.9.4 4.1-2.3 1.3-3.1ZM10.4 13.6l-6.9 6.9"/>',
  edit: '<path d="m14.6 5.4 4 4M4 20l4.5-1 11-11a2.8 2.8 0 0 0-4-4l-11 11L4 20Z"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9" r="1.5"/><path d="m3.5 16.5 4.2-3.8a1 1 0 0 1 1.4.1l2.2 2.2 4.1-4a1 1 0 0 1 1.4 0l4.2 4.2"/>',
  monitor: '<rect x="3" y="4" width="18" height="12.5" rx="2"/><path d="M12 16.5v3.5m-4 0h8"/>',
  troubleshoot: '<circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.5a2.4 2.4 0 1 1 3.4 2.2c-.8.4-1.1 1-1.1 1.6m0 2.6h.01"/>',
  check: '<circle cx="12" cy="12" r="8.5"/><path d="m8.5 12 2.4 2.4 4.8-4.8"/>',
  bell: '<path d="M5.5 17.5c1.5-1.7 2-3.1 2-5.5V9a4.5 4.5 0 0 1 9 0v3c0 2.4.5 3.8 2 5.5ZM10.3 20a2.2 2.2 0 0 0 3.4 0"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
};

function renderSettingsIcon(icon, className = "dashboard-chat-setting-icon") {
  return `<svg class="${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${settingsIcons[icon]}</svg>`;
}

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

  function renderSettingCopy(icon, label, detail, detailId = "") {
    return `
      <span class="dashboard-chat-setting-symbol">${renderSettingsIcon(icon)}</span>
      <span class="dashboard-chat-setting-copy">
        <strong>${label}</strong>
        ${detail ? `<small${detailId ? ` id="${detailId}"` : ""}>${escapeHtml(detail)}</small>` : ""}
      </span>
    `;
  }

  function renderThreadSetting(threadId, { action, icon, label, detail, checked }) {
    const detailId = `dashboardChatSetting-${action}-detail`;
    const stateAttributes = typeof checked === "boolean" ? ` role="switch" aria-checked="${checked}"` : "";
    return `
      <button type="button" class="dashboard-chat-setting-row" data-dashboard-chat-thread-setting="${action}"
        data-dashboard-chat-thread-setting-thread="${threadId}" data-dashboard-chat-settings-focus="${action}"
        aria-label="${label}" aria-describedby="${detailId}"${stateAttributes}>
        ${renderSettingCopy(icon, label, detail, detailId)}
        ${stateAttributes ? '<span class="dashboard-chat-setting-switch" aria-hidden="true"></span>' : renderSettingsIcon("chevron", "dashboard-chat-setting-chevron")}
      </button>
    `;
  }

  function renderSettings({ activeThread, activeThreadId, notificationState }) {
    const threadSettings = activeThread?.settings || {};
    const canManageGroup = activeThread?.type === "group" && canEditPeople(activeThread, activeThreadId);
    const threadId = escapeHtml(activeThreadId);
    const notificationLevel = notificationState?.level || (notificationState?.enabled === false ? "muted" : "all");
    const notificationsOff = notificationLevel === "muted";

    return `
      <div class="dashboard-chat-details-view is-settings">
        <section class="dashboard-chat-settings-section" aria-labelledby="dashboardChatConversationSettingsLabel">
          <h3 id="dashboardChatConversationSettingsLabel">This conversation</h3>
          <div class="dashboard-chat-settings-card">
            ${renderThreadSetting(threadId, {
              action: "toggle-mute", icon: "mute", label: "Mute alerts", detail: "Silence this chat", checked: Boolean(threadSettings.muted),
            })}
            ${renderThreadSetting(threadId, {
              action: "toggle-pin", icon: "pin", label: "Pin conversation", detail: "Keep at top of inbox", checked: Boolean(threadSettings.pinned),
            })}
          </div>
        </section>
        ${canManageGroup ? `
          <section class="dashboard-chat-settings-section" aria-labelledby="dashboardChatGroupSettingsLabel">
            <h3 id="dashboardChatGroupSettingsLabel">Group</h3>
            <div class="dashboard-chat-settings-card">
              ${renderThreadSetting(threadId, {
                action: "rename", icon: "edit", label: "Rename group", detail: threadSettings.customTitle || "Change the display name",
              })}
              ${renderThreadSetting(threadId, {
                action: "avatar", icon: "image", label: "Group image", detail: activeThread.avatarUrl || threadSettings.avatarUrl ? "Photo set" : threadSettings.avatarLabel || "Photo or initials",
              })}
            </div>
          </section>
        ` : ""}
        <section class="dashboard-chat-settings-section" aria-labelledby="dashboardChatBrowserSettingsLabel">
          <h3 id="dashboardChatBrowserSettingsLabel">This browser</h3>
          <div class="dashboard-chat-settings-card">
            <div class="dashboard-chat-setting-row">
              ${renderSettingCopy("monitor", "Desktop notifications", "Applies to all chats", "dashboardChatNotificationScope")}
            </div>
            <div class="dashboard-chat-notification-levels" role="group" aria-label="Desktop notifications" aria-describedby="dashboardChatNotificationScope">
              ${[["all", "All"], ["mentions", "Mentions"], ["muted", "Off"]].map(([level, label]) => `
                <button type="button" data-dashboard-chat-widget-toggle-notifications="${level}" data-dashboard-chat-settings-focus="notifications-${level}"
                  aria-pressed="${level === notificationLevel}">${label}</button>
              `).join("")}
            </div>
          </div>
          <details class="dashboard-chat-notification-diagnostics" data-dashboard-chat-notification-diagnostics>
            <summary class="dashboard-chat-setting-row" data-dashboard-chat-settings-focus="notification-diagnostics">
              ${renderSettingCopy("troubleshoot", "Troubleshoot notifications")}
              ${renderSettingsIcon("chevron", "dashboard-chat-setting-chevron")}
            </summary>
            <div class="dashboard-chat-settings-card">
              <button type="button" class="dashboard-chat-setting-row" data-dashboard-chat-widget-refresh-push-status data-dashboard-chat-settings-focus="refresh-notifications">
                ${renderSettingCopy("check", "Check status")}
              </button>
              <button type="button" class="dashboard-chat-setting-row" data-dashboard-chat-widget-test-push data-dashboard-chat-settings-focus="test-notifications"
                ${notificationsOff ? 'aria-describedby="dashboardChatNotificationTestDetail"' : ""}>
                ${renderSettingCopy("bell", "Send test notification", notificationsOff ? "A successful test turns notifications back on." : "", "dashboardChatNotificationTestDetail")}
              </button>
            </div>
          </details>
        </section>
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
