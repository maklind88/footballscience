import { parseThreadActivityTime, getThreadTimeLabel } from "./chat-message-format.mjs";

export function createChatThreadRenderer({
  teamThreadId, priorityOptions, escapeHtml, formatUserName, formatTime, normalizePriority,
  getPresenceSummary, getPresenceStatus, getPresenceLabel, renderPresenceAvatar, isStaffChatRecipient,
}) {
  function getThreadPreview(thread, users, currentUser) {
    const lastMessage = getThreadLastMessage(thread);
    if (!lastMessage) {
      return thread?.isTeamThread ? "Open team room" : thread?.type === "announcement" ? "Broadcast staff updates" : "Start a conversation";
    }

    const isOwn = lastMessage.userId === currentUser?.id;
    const sender = users.find((user) => user.id === lastMessage.userId);
    const senderName = isOwn ? "You" : (sender || lastMessage.author ? formatUserName(sender || lastMessage.author) : "Staff");
    const normalizedText = String(lastMessage.text || "")
      .replace(/\s+/g, " ")
      .trim();
    const shortText = normalizedText.length > 42 ? `${normalizedText.slice(0, 39).trimEnd()}...` : normalizedText;
    const priority = normalizePriority(lastMessage.priority);
    const priorityOption = priorityOptions.find((option) => option.key === priority);
    const priorityPrefix = priority === "normal" ? "" : `${priorityOption?.label || priority}: `;
    const attachmentLabel = getMessageAttachmentLabel(lastMessage);
    const attachmentSuffix = attachmentLabel ? ` · ${attachmentLabel}` : "";
    const previewText = shortText || (attachmentLabel ? "Attachment" : "Message");

    return lastMessage.mentionedUserIds?.includes(currentUser?.id)
      ? `${priorityPrefix}Mentioned you: ${previewText}${attachmentSuffix}`
      : `${priorityPrefix}${senderName}: ${previewText}${attachmentSuffix}`;
  }

  function getThreadLastMessage(thread = {}) {
    return thread?.lastMessage || thread?.apiThread?.lastMessage || thread?.apiThread?.last_message || null;
  }

  function getMessageAttachmentLabel(message) {
    const count = Array.isArray(message?.attachments) ? message.attachments.length : 0;
    return count ? `${count} attachment${count === 1 ? "" : "s"}` : "";
  }

  function getThreadKindLabel(thread = {}) {
    if (thread.isTeamThread) {
      return "Team";
    }
    if (thread.participant) {
      return "Direct";
    }
    return {
      group: "Staff",
      medical: "Medical",
      matchday: "Matchday",
      training: "Training",
      announcement: "Announcements",
    }[thread.type] || "Group";
  }

  function getLatestThread(threads = []) {
    return [...threads].sort((first, second) => {
      return parseThreadActivityTime(second) - parseThreadActivityTime(first);
    })[0] ?? null;
  }

  function hasThreadConversationActivity(thread = {}) {
    return Boolean(
      Number(thread.messageCount || 0) > 0 ||
        getThreadLastMessage(thread) ||
        thread.apiThread?.lastMessageAt ||
        thread.apiThread?.last_message_at
    );
  }

  function isDirectConversation(thread) {
    const threadId = String(thread?.threadId || thread?.legacyThreadId || thread?.metadata?.legacyThreadId || "").trim().toLowerCase();
    const type = String(thread?.type || thread?.threadType || "").trim().toLowerCase();
    return type === "dm" || threadId.startsWith("dm:");
  }

  function isTeamConversation(thread, threadId = thread?.threadId) {
    return Boolean(thread?.isTeamThread || threadId === teamThreadId);
  }

  function shouldShowThreadInInbox(thread = {}) {
    if (!thread?.threadId) {
      return false;
    }
    return Boolean(
      thread.isTeamThread ||
        thread.threadId === teamThreadId ||
        Number(thread.unreadCount || 0) > 0 ||
        Number(thread.mentionCount || 0) > 0 ||
        hasThreadConversationActivity(thread)
    );
  }

  function getThreadStatus(thread, users = []) {
    if (thread?.isTeamThread) {
      const summary = getPresenceSummary(users);
      if (summary.online || summary.away) {
        return `${summary.online} online${summary.away ? ` \u00b7 ${summary.away} passive` : ""}`;
      }
      return `${users.length} staff`;
    }

    if (!thread?.participant) {
      return {
        group: "staff group",
        medical: "medical staff",
        matchday: "matchday",
        training: "training",
        announcement: "announcements",
      }[thread?.type] || "staff thread";
    }

    return getPresenceLabel(getPresenceStatus(thread?.participant?.id));
  }

  function getNormalizedThreadFilter(value = "") {
    const filter = String(value || "all").trim().toLowerCase();
    return ["all", "unread", "mentions", "pinned", "rooms"].includes(filter) ? filter : "all";
  }

  function doesThreadMatchFilter(thread = {}, filter = "all") {
    const normalizedFilter = getNormalizedThreadFilter(filter);
    if (normalizedFilter === "unread") {
      return Number(thread.unreadCount || 0) > 0;
    }
    if (normalizedFilter === "mentions") {
      return Number(thread.mentionCount || 0) > 0;
    }
    if (normalizedFilter === "pinned") {
      return Boolean(thread.settings?.pinned);
    }
    return true;
  }

  function getThreadFilterCounts(threads = []) {
    return {
      all: threads.length,
      unread: threads.filter((thread) => doesThreadMatchFilter(thread, "unread")).length,
      mentions: threads.filter((thread) => doesThreadMatchFilter(thread, "mentions")).length,
      pinned: threads.filter((thread) => doesThreadMatchFilter(thread, "pinned")).length,
    };
  }

  function renderThreadFilters(activeFilter = "all", threads = [], roomCount = 0) {
    const normalizedFilter = getNormalizedThreadFilter(activeFilter);
    const counts = { ...getThreadFilterCounts(threads), rooms: roomCount };
    const primaryFilters = [
      { key: "all", label: "All" },
      { key: "unread", label: "Unread" },
    ];
    const secondaryFilters = [
      { key: "mentions", label: "Mentions" },
      { key: "pinned", label: "Pinned" },
      { key: "rooms", label: "Rooms" },
    ];

    const renderFilterButton = (filter, className = "") => {
      const isActive = filter.key === normalizedFilter;
      const count = counts[filter.key] || 0;
      return `
        <button
          type="button"
          class="${[className, isActive ? "is-active" : ""].filter(Boolean).join(" ")}"
          data-dashboard-chat-thread-filter="${escapeHtml(filter.key)}"
          aria-pressed="${isActive}"
        >
          <span>${escapeHtml(filter.label)}</span>
          ${count ? `<small>${escapeHtml(String(count))}</small>` : ""}
        </button>
      `;
    };

    return `
      <div class="dashboard-chat-thread-filters" role="toolbar" aria-label="Filter chat conversations" data-dashboard-chat-thread-filters>
        ${primaryFilters.map((filter) => renderFilterButton(filter)).join("")}
        <details class="dashboard-chat-thread-filter-more">
          <summary aria-label="More conversation filters" title="More filters">&#9776;</summary>
          <div role="menu" aria-label="More conversation filters">
            ${secondaryFilters.map((filter) => renderFilterButton(filter, "is-secondary-filter")).join("")}
          </div>
        </details>
      </div>
    `;
  }

  function renderThreadFilterEmpty(activeFilter = "all") {
    const labels = {
      unread: "No unread conversations",
      mentions: "No mentions right now",
      pinned: "No pinned conversations",
      rooms: "No rooms yet",
      all: "No conversations yet",
    };
    const filter = getNormalizedThreadFilter(activeFilter);
    return `
      <div class="dashboard-chat-thread-empty" role="status">
        ${filter === "unread" ? '<span class="dashboard-chat-thread-empty-mark" aria-hidden="true">&#10003;</span>' : ""}
        <strong>${escapeHtml(labels[filter])}</strong>
      </div>
    `;
  }

  function getThreadAvatarLabel(thread = null) {
    const threadSettings = thread?.settings || {};
    const configuredLabel = String(threadSettings.avatarLabel || "").trim();
    if (configuredLabel) {
      return configuredLabel.slice(0, 2).toUpperCase();
    }
    const words = String(thread?.label || "Chat")
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const initials = words.slice(0, 2).map((word) => word[0]).join("");
    return (initials || "C").slice(0, 2).toUpperCase();
  }

  function renderThreadAvatarStack(thread = null, users = [], clubLogoUrl = "") {
    if (thread?.type === "dm" && users[0]) {
      return `
        <span class="dashboard-chat-avatar-stack" aria-hidden="true">
          ${renderPresenceAvatar(users[0], "dashboard-chat-stack-avatar")}
        </span>
      `;
    }
    const threadSettings = thread?.settings || {};
    const avatarUrl = clubLogoUrl || threadSettings.avatarUrl || thread?.avatarUrl || "";
    const clubLogoClass = clubLogoUrl ? " is-club-logo" : "";
    const avatarLabel = getThreadAvatarLabel(thread);
    return `
      <span class="dashboard-chat-avatar-stack" aria-hidden="true">
        ${
          avatarUrl
            ? `<span class="dashboard-chat-stack-avatar is-team has-photo${clubLogoClass}"><img src="${escapeHtml(avatarUrl)}" alt=""></span>`
            : `<span class="dashboard-chat-stack-avatar is-team">${escapeHtml(avatarLabel)}</span>`
        }
      </span>
    `;
  }

  function renderThreadItem(thread, currentUser, users, isSelected, isUnread, teamChatLogoUrl = "") {
    const threadLabel = thread.isTeamThread ? thread.label || "Team Room" : thread.label;
    const preview = getThreadPreview(thread, users, currentUser);
    const threadStatus = getThreadStatus(thread, users);
    const threadKindLabel = getThreadKindLabel(thread);
    const threadSettings = thread.settings || {};
    const attachmentLabel = getMessageAttachmentLabel(getThreadLastMessage(thread));
    const unreadCount = Number(isUnread || 0) || 0;
    const unreadLabel = unreadCount > 99 ? "99+" : String(unreadCount);
    const signalMarkup = [
      attachmentLabel
        ? `<span class="dashboard-chat-thread-signal is-attachment" title="${escapeHtml(attachmentLabel)}" aria-label="${escapeHtml(attachmentLabel)}">&#128206;</span>`
        : "",
      threadSettings.pinned ? `<span class="dashboard-chat-thread-signal is-pinned" title="Pinned conversation" aria-label="Pinned conversation">&#9733;</span>` : "",
      threadSettings.muted ? `<span class="dashboard-chat-thread-signal is-muted" title="Muted conversation" aria-label="Muted conversation">&#128263;</span>` : "",
      thread.mentionCount ? `<span class="dashboard-chat-thread-mention-badge" aria-label="Mentioned">@</span>` : "",
      unreadCount ? `<span class="dashboard-chat-thread-unread" aria-label="${escapeHtml(`${unreadLabel} unread message${unreadCount === 1 ? "" : "s"}`)}">${escapeHtml(unreadLabel)}</span>` : "",
    ].filter(Boolean).join("");
    let avatarMarkup;
    if (isTeamConversation(thread)) {
      avatarMarkup = renderThreadAvatarStack(thread, [], teamChatLogoUrl);
    } else if (thread.participant && isDirectConversation(thread)) {
      avatarMarkup = renderPresenceAvatar(thread.participant, "dashboard-chat-thread-avatar");
    } else {
      const avatarLabel = getThreadAvatarLabel(thread);
      const avatarUrl = threadSettings.avatarUrl || thread.avatarUrl || "";
      avatarMarkup = avatarUrl
        ? `<span class="dashboard-chat-thread-avatar is-team has-photo" aria-hidden="true"><img src="${escapeHtml(avatarUrl)}" alt=""></span>`
        : `<span class="dashboard-chat-thread-avatar is-team" aria-hidden="true">${escapeHtml(avatarLabel)}</span>`;
    }
    const threadTimeSource = thread.lastActivityAt || thread.lastMessage?.createdAt || thread.apiThread?.lastMessageAt || thread.apiThread?.last_message_at || "";
    const threadFullTime = threadTimeSource ? formatTime(threadTimeSource) : "";
    const threadTime = escapeHtml(getThreadTimeLabel(threadTimeSource, threadFullTime));
    const searchText = `${threadLabel} ${preview} ${threadStatus} ${threadKindLabel}`.toLowerCase();

    return `
    <button
      type="button"
      class="dashboard-chat-thread-item${isSelected ? " is-active" : ""}${unreadCount ? " is-unread" : ""}${thread.mentionCount ? " is-mentioned" : ""}${attachmentLabel ? " has-attachment" : ""}${threadSettings.pinned ? " is-thread-pinned" : ""}${threadSettings.muted ? " is-thread-muted" : ""}"
      data-dashboard-chat-thread="${escapeHtml(thread.threadId)}"
      data-dashboard-chat-search="${escapeHtml(searchText)}"
      title="${escapeHtml(`${threadLabel} - ${preview}`)}"
      aria-label="${escapeHtml(`${threadLabel}. ${preview}. ${unreadCount ? `${unreadLabel} unread.` : "No unread messages."}`)}"
      aria-current="${isSelected}"
    >
      ${avatarMarkup}
      <span class="dashboard-chat-thread-copy">
        <span class="dashboard-chat-thread-row">
          <strong>${escapeHtml(threadLabel)}</strong>
        </span>
        <span class="dashboard-chat-thread-preview-line">
          <small class="dashboard-chat-thread-preview">${escapeHtml(preview)}</small>
          <time class="dashboard-chat-thread-time${threadTime ? "" : " is-empty"}" datetime="${escapeHtml(threadTimeSource)}" title="${escapeHtml(threadFullTime)}">${threadTime}</time>
        </span>
      </span>
      <span class="dashboard-chat-thread-signals">${signalMarkup}</span>
    </button>
  `;
  }

  function getThreadDetailParticipants(thread, users = []) {
    if (!thread) {
      return [];
    }
    if (isTeamConversation(thread)) {
      return users.filter(isStaffChatRecipient);
    }
    if (Array.isArray(thread.participants) && thread.participants.length) {
      return thread.participants;
    }
    if (!thread.participant) {
      return users;
    }
    return [thread.participant].filter(Boolean);
  }

  function getDirectThreadForUser(user = {}, threads = [], currentUser = null) {
    const targetKeys = new Set(
      [user.id, user.userId, user.email, user.username]
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean)
    );
    const currentKeys = new Set(
      [currentUser?.id, currentUser?.userId, currentUser?.email, currentUser?.username]
        .map((value) => String(value || "").trim().toLowerCase())
        .filter(Boolean)
    );
    if (!targetKeys.size || !currentKeys.size) {
      return null;
    }

    return threads.find((thread) => {
      const hasPersistedConversation = Boolean(
        thread?.apiThread ||
          thread?.createdAt ||
          thread?.created_at ||
          thread?.lastActivityAt ||
          thread?.lastMessage ||
          Number(thread?.messageCount || 0) > 0
      );
      if (!isDirectConversation(thread) || thread?.isTeamThread || !hasPersistedConversation) {
        return false;
      }

      const participants = Array.isArray(thread.participants) && thread.participants.length
        ? thread.participants
        : [thread.participant].filter(Boolean);
      const participantKeys = participants.map((participant) =>
        [participant?.id, participant?.userId, participant?.email, participant?.username]
          .map((value) => String(value || "").trim().toLowerCase())
          .filter(Boolean)
      );
      const hasTarget = participantKeys.some((keys) => keys.some((key) => targetKeys.has(key)));
      const hasCurrent = participantKeys.some((keys) => keys.some((key) => currentKeys.has(key)));
      return hasTarget && (hasCurrent || Boolean(thread?.participant));
    }) || null;
  }

  return {
    getThreadPreview, getLatestThread, isDirectConversation, isTeamConversation,
    shouldShowThreadInInbox, getThreadStatus, getNormalizedThreadFilter, doesThreadMatchFilter,
    renderThreadFilters, renderThreadFilterEmpty, renderThreadAvatarStack, renderThreadItem,
    getThreadDetailParticipants, getDirectThreadForUser,
  };
}
