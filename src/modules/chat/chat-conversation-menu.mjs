const icons = {
  people: '<circle cx="9" cy="8" r="3"/><path d="M3 19v-1a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v1m1-13.8a3 3 0 0 1 0 5.6m2 3.5a4 4 0 0 1 3 3.7v1"/>',
  shared: '<path d="m9 13.6 6-6a2.1 2.1 0 0 1 3 3l-7.7 7.7a4 4 0 0 1-5.7-5.7l8.3-8.3"/>',
  settings: '<path d="M4 6h7m4 0h5M4 12h3m4 0h9M4 18h9m4 0h3"/><circle cx="13" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="15" cy="18" r="2"/>',
  archive: '<rect x="3" y="4" width="18" height="4" rx="1"/><path d="M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8m-10 5h6"/>',
  personalDelete: '<circle cx="9" cy="8" r="3"/><path d="M3 19v-1a4 4 0 0 1 4-4h3a4 4 0 0 1 4 4v1m2-8h5"/>',
  leave: '<path d="M12 5H5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h7m-3-7h12m-4-4 4 4-4 4"/>',
  block: '<circle cx="12" cy="12" r="8"/><path d="m6.3 17.7 11.4-11.4"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M10 11v6m4-6v6"/>',
};

const items = {
  people: { icon: "people", label: "People" },
  shared: { icon: "shared", label: "Shared items" },
  settings: { icon: "settings", label: "Conversation settings", description: "Notifications and access" },
  archive: { icon: "archive", label: "Archive chat", description: "Hide from your inbox" },
  personalDelete: { icon: "personalDelete", label: "Delete chat for me", description: "Clear your copy only" },
  leave: { icon: "leave", label: "Leave group", description: "Remove yourself" },
  block: { icon: "block", label: "Block chat", description: "Remove this direct chat", danger: true },
  deleteHistory: { icon: "trash", label: "Delete Chat", description: "Delete messages for everyone", danger: true },
  deleteGroup: { icon: "trash", label: "Delete group", description: "Remove group for everyone", danger: true },
};

export function renderDashboardChatConversationMenuItem(key, actionAttributes) {
  const { icon, label, description, danger } = items[key];
  const labelId = `dashboardChatConversationMenu-${key}-label`;
  const descriptionId = `dashboardChatConversationMenu-${key}-description`;
  const buttonClass = [
    "dashboard-chat-more-action",
    "dashboard-chat-conversation-menu-action",
    danger ? "is-danger" : "",
    key === "deleteHistory" ? "dashboard-chat-delete-history-action" : "",
  ].filter(Boolean).join(" ");
  return `
    <button type="button" class="${buttonClass}" ${actionAttributes}
      aria-labelledby="${labelId}"${description ? ` aria-describedby="${descriptionId}"` : ""}>
      <svg class="dashboard-chat-conversation-menu-icon" width="16" height="16" viewBox="0 0 24 24"
        fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">
        ${icons[icon]}
      </svg>
      <span class="dashboard-chat-conversation-menu-copy">
        <span id="${labelId}">${label}</span>
        ${description ? `<small id="${descriptionId}">${description}</small>` : ""}
      </span>
    </button>
  `;
}
