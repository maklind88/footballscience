import { chatSearchIconMarkup, chatNavIconMarkup } from "./chat-message-format.mjs";

export function createChatDialogRenderer({
  teamThreadId, escapeHtml, formatUserName, renderPresenceAvatar, getMessageById,
  isDirectConversation, getThreadDetailParticipants,
}) {
  function renderConfirmDialog(confirmAction) {
    if (!confirmAction) {
      return "";
    }

    return `
    <div class="dashboard-chat-confirm-backdrop" data-dashboard-chat-confirm-backdrop>
      <section class="dashboard-chat-confirm-card" role="dialog" aria-modal="true" aria-labelledby="dashboardChatConfirmTitle" aria-describedby="dashboardChatConfirmMessage">
        <span class="dashboard-chat-confirm-kicker">Chat safety</span>
        <h3 id="dashboardChatConfirmTitle">${escapeHtml(confirmAction.title)}</h3>
        <p id="dashboardChatConfirmMessage">${escapeHtml(confirmAction.message)}</p>
        <div class="dashboard-chat-confirm-actions">
          <button type="button" class="dashboard-chat-confirm-secondary" data-dashboard-chat-confirm-cancel>Cancel</button>
          <button type="button" class="dashboard-chat-confirm-danger" data-dashboard-chat-confirm-apply>${escapeHtml(confirmAction.confirmLabel)}</button>
        </div>
      </section>
    </div>
  `;
  }

  function renderThreadSettingsDialog(dialog = null, threads = [], users = [], currentUser = null) {
    if (!dialog) {
      return "";
    }

    const type = String(dialog.type || "").trim().toLowerCase();
    const threadId = String(dialog.threadId || teamThreadId).trim() || teamThreadId;
    const activeThread = threads.find((thread) => thread.threadId === threadId) || threads[0] || null;
    const activeThreadLabel = activeThread?.label || "Conversation";
    const settings = activeThread?.settings || {};
    const dialogTitle = type === "avatar" ? "Conversation image" : type === "participants" ? "People" : "Conversation name";
    const dialogDescription = type === "participants"
      ? activeThreadLabel
      : `${activeThreadLabel} settings`;
    const selectedParticipantIds = new Set(
      getThreadDetailParticipants(activeThread, users)
        .map((participant) => String(participant.id || participant.userId || "").trim())
        .filter(Boolean)
    );
    const participantRows = users
      .filter((user) => user?.id && user.id !== currentUser?.id)
      .map((user) => {
        const userName = formatUserName(user);
        const userMeta = user.role || user.teamRole || user.email || "Staff";
        const checked = selectedParticipantIds.has(user.id);
        const search = `${userName} ${userMeta} ${user.email || ""} ${user.username || ""}`.toLowerCase();
        return `
          <label class="dashboard-chat-settings-person" data-dashboard-chat-participant-row data-dashboard-chat-participant-search="${escapeHtml(search)}">
            <input type="checkbox" name="participantIds" value="${escapeHtml(user.id)}" ${checked ? "checked" : ""}>
            ${renderPresenceAvatar(user, "dashboard-chat-settings-avatar")}
            <span>
              <strong>${escapeHtml(userName)}</strong>
              <small>${escapeHtml(userMeta)}</small>
            </span>
          </label>
        `;
      })
      .join("");

    const formMarkup = type === "participants"
      ? `
        <form class="dashboard-chat-settings-form is-participants" data-dashboard-chat-participants-form data-dashboard-chat-thread="${escapeHtml(threadId)}">
          <label class="dashboard-chat-settings-field">
            <span>Find staff</span>
            <input type="search" data-dashboard-chat-participant-filter autocomplete="off" placeholder="Search people">
          </label>
          <div class="dashboard-chat-settings-people" role="group" aria-label="Conversation participants">
            ${participantRows || `<em>No staff available.</em>`}
          </div>
          <footer>
            <button type="button" class="dashboard-chat-settings-secondary" data-dashboard-chat-settings-close>Cancel</button>
            <button type="submit" class="dashboard-chat-settings-primary" data-dashboard-chat-participants-save>Save people</button>
          </footer>
        </form>
      `
      : `
        <form class="dashboard-chat-settings-form" data-dashboard-chat-settings-form data-dashboard-chat-settings-type="${escapeHtml(type === "avatar" ? "avatar" : "rename")}" data-dashboard-chat-thread="${escapeHtml(threadId)}">
          <label class="dashboard-chat-settings-field">
            <span>${escapeHtml(type === "avatar" ? "Image URL or initials" : "Display name")}</span>
            <input
              name="value"
              type="text"
              maxlength="${type === "avatar" ? "800" : "80"}"
              value="${escapeHtml(type === "avatar" ? settings.avatarUrl || settings.avatarLabel || "" : settings.customTitle || activeThreadLabel)}"
              autocomplete="off"
              spellcheck="${type === "avatar" ? "false" : "true"}"
              data-dashboard-chat-settings-input
            >
          </label>
          <footer>
            <button type="button" class="dashboard-chat-settings-secondary" data-dashboard-chat-settings-close>Cancel</button>
            <button type="submit" class="dashboard-chat-settings-primary" data-dashboard-chat-settings-save>Save</button>
          </footer>
        </form>
      `;

    return `
      <div class="dashboard-chat-settings-overlay" data-dashboard-chat-settings-backdrop>
        <section class="dashboard-chat-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="dashboardChatSettingsTitle" aria-describedby="dashboardChatSettingsDescription">
          <header>
            <span>
              <strong id="dashboardChatSettingsTitle">${escapeHtml(dialogTitle)}</strong>
              <small id="dashboardChatSettingsDescription">${escapeHtml(dialogDescription)}</small>
            </span>
            <button type="button" data-dashboard-chat-settings-close aria-label="Close conversation settings">&times;</button>
          </header>
          ${formMarkup}
        </section>
      </div>
    `;
  }

  function resolveReplyDraft(replyDraft, activeThreadId, messages) {
    if (replyDraft?.threadId !== activeThreadId) {
      return { replyDraft: null, activeReplyMessage: null };
    }

    const activeReplyMessage = getMessageById(replyDraft.messageId, messages);
    return activeReplyMessage
      ? { replyDraft, activeReplyMessage }
      : { replyDraft: null, activeReplyMessage: null };
  }

  function renderConversationSearch(query, count, activeIndex, isOpen) {
    const position = count ? activeIndex + 1 : 0;
    return `
      <div class="dashboard-chat-conversation-search" role="search" aria-label="Current conversation">
        <button type="button" class="dashboard-chat-search-toggle${isOpen ? " is-active" : ""}" data-dashboard-chat-search-toggle
          aria-expanded="${isOpen}"${isOpen ? ' aria-controls="dashboardChatConversationSearch"' : ""} aria-label="Search messages" title="Search messages">
          ${chatSearchIconMarkup}
        </button>
        ${isOpen ? `
          <div id="dashboardChatConversationSearch" data-dashboard-chat-search-panel>
            <input type="search" data-dashboard-chat-message-search value="${escapeHtml(query)}" maxlength="120"
              placeholder="Search messages" aria-label="Search messages" aria-controls="dashboardChatMessageList" autocomplete="off">
            <div class="dashboard-chat-search-nav" role="group" aria-label="Search result navigation">
              <strong role="status"${query.trim() ? ` aria-label="${position} of ${count} matches"` : ""}>${query.trim() ? `${position} / ${count}` : ""}</strong>
              <button type="button" data-dashboard-chat-search-step="previous" ${count > 1 ? "" : "disabled"} aria-label="Previous search result" title="Previous search result"><span aria-hidden="true">&#8249;</span></button>
              <button type="button" data-dashboard-chat-search-step="next" ${count > 1 ? "" : "disabled"} aria-label="Next search result" title="Next search result"><span aria-hidden="true">&#8250;</span></button>
            </div>
          </div>` : ""}
      </div>`;
  }

  function renderConversationEmptyState(thread, threadLabel, isSearching) {
    const isDirect = isDirectConversation(thread);
    const heading = isSearching ? "No matching messages" : isDirect ? "Start a conversation" : "No messages yet";
    const description = isSearching
      ? "Try a different search term."
      : isDirect ? `Send your first message to ${threadLabel}.` : "Write the first message below.";
    return `
      <div class="dashboard-chat-empty-state dashboard-chat-conversation-empty${isSearching ? " is-search" : ""}">
        <span class="dashboard-chat-conversation-empty-icon" aria-hidden="true">${isSearching ? chatSearchIconMarkup : chatNavIconMarkup}</span>
        <strong>${heading}</strong>
        <p>${escapeHtml(description)}</p>
        ${isSearching ? '<button type="button" data-dashboard-chat-search-clear>Clear search</button>' : ""}
      </div>`;
  }

  return {
    renderConfirmDialog, renderThreadSettingsDialog, resolveReplyDraft, renderConversationSearch,
    renderConversationEmptyState,
  };
}
