// The thread summary may only say "has unread". Use the received messages
// themselves when there are several of them in the loaded conversation.
export function getChatUnreadByThread(messages, userId) {
  const unread = new Map();
  for (const message of messages) {
    if (
      !userId || !message?.id || !message.threadId || !message.userId || message.userId === userId ||
      message.isDeleted || message.previewOnly || message.metadata?.previewOnly ||
      ["deleted", "failed", "pending", "preview"].includes(message.status) ||
      message.readBy?.includes(userId)
    ) continue;
    const entry = unread.get(message.threadId) || { count: 0, firstId: message.id };
    entry.count++;
    unread.set(message.threadId, entry);
  }
  return unread;
}

export function atChatBottom(list) {
  return Boolean(list?.clientHeight && list.scrollHeight - list.scrollTop - list.clientHeight <= 2);
}

// Replacing a page can evict messages at the top while appending at the bottom.
// Keep the first visible row in place, including its partially scrolled text.
export function captureChatAnchor(list) {
  if (!list?.clientHeight || !list.getBoundingClientRect) return null;
  const top = list.getBoundingClientRect().top;
  for (const row of list.querySelectorAll("[data-dashboard-chat-message-id]")) {
    const rect = row.getBoundingClientRect();
    if (rect.bottom > top) return { id: row.dataset.dashboardChatMessageId, offset: rect.top - top };
  }
  return null;
}

export function resolveChatAnchor(list, anchor, fallbackTop) {
  if (!anchor) return fallbackTop;
  const row = Array.from(list.querySelectorAll("[data-dashboard-chat-message-id]"))
    .find((element) => element.dataset.dashboardChatMessageId === anchor.id);
  if (!row) return fallbackTop;
  return list.scrollTop + row.getBoundingClientRect().top - list.getBoundingClientRect().top - anchor.offset;
}

export function createChatViewport({ win, documentRef, isActive, onRead }) {
  let disconnect = null;

  function clear() {
    disconnect?.();
    disconnect = null;
  }

  function observe({ root, threadId, userId, count, ready, latestId, firstUnreadId }) {
    clear();
    const list = root.querySelector("[data-dashboard-chat-list]");
    const jump = root.querySelector("[data-dashboard-chat-jump-unread]");
    if (!ready || !count || !list || list.dataset?.dashboardChatActiveThread !== threadId) {
      if (jump) jump.hidden = true;
      return;
    }

    const label = jump?.querySelector("[data-dashboard-chat-new-count]");
    if (label) label.textContent = count === 1 ? "1 new message" : `${count} new messages`;
    let scheduled = false;
    let scrolledUp = false;
    function update() {
      scheduled = false;
      if (disconnect !== detach || list.dataset?.dashboardChatActiveThread !== threadId) return;
      const visible = list.clientHeight > 0 && list.isConnected !== false && !list.hidden &&
        list.checkVisibility?.({ visibilityProperty: true }) !== false &&
        list.getAttribute?.("aria-busy") !== "true";
      const atEnd = atChatBottom(list);
      if (jump) jump.hidden = !visible || atEnd;
      if (!atEnd) scrolledUp = true;
      if (visible && atEnd && isActive(threadId, userId)) {
        // A notification can initiate a smooth scroll to an older message
        // immediately after render, while the first frame is still at the end.
        const target = list.querySelector?.(".is-deep-link-target");
        if (!scrolledUp && target && target.getBoundingClientRect().bottom < list.getBoundingClientRect().top) return;
        clear();
        onRead(threadId, latestId, firstUnreadId);
      }
    }
    function schedule() {
      if (scheduled) return;
      scheduled = true;
      if (win.requestAnimationFrame) win.requestAnimationFrame(update);
      else update();
    }
    function detach() {
      list.removeEventListener?.("scroll", schedule);
      win.removeEventListener?.("focus", schedule);
      win.removeEventListener?.("resize", schedule);
      documentRef?.removeEventListener?.("visibilitychange", schedule);
      documentRef?.removeEventListener?.("focusin", schedule);
    }
    disconnect = detach;
    list.addEventListener?.("scroll", schedule, { passive: true });
    win.addEventListener?.("focus", schedule);
    win.addEventListener?.("resize", schedule);
    documentRef?.addEventListener?.("visibilitychange", schedule);
    documentRef?.addEventListener?.("focusin", schedule);
    schedule();
  }

  return { clear, observe };
}
