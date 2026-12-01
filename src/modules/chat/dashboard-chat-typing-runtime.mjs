const typingRefreshMs = 3500;
const typingIdleMs = 5500;
const typingMaxVisibleMs = 7000;
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createDashboardChatTypingRuntime({
  getClient,
  sendAction,
  getCurrentUserId,
  getRoot,
  formatUserName,
  win = globalThis,
  documentRef = globalThis.document,
}) {
  let scope = null;
  let outgoing = null;
  let outgoingTimer = null;
  let expiryTimer = null;
  const incoming = new Map();
  const leavingChannels = new Map();

  function updateStatus() {
    win.clearTimeout(expiryTimer);
    expiryTimer = null;
    const now = Date.now();
    let nextExpiry = Infinity;
    const typingUsers = new Set();
    for (const [key, entry] of incoming) {
      if (entry.expiresAt <= now) {
        incoming.delete(key);
        continue;
      }
      nextExpiry = Math.min(nextExpiry, entry.expiresAt);
      typingUsers.add(entry.userId);
    }
    if (Number.isFinite(nextExpiry)) {
      expiryTimer = win.setTimeout(updateStatus, nextExpiry - now);
    }

    const root = getRoot();
    const label = root?.querySelector("[data-dashboard-chat-typing-text]");
    if (!label) return;
    const names = [...typingUsers].slice(0, 2).map((id) => scope?.names.get(id) || "Someone");
    let nextLabel = "";
    if (typingUsers.size === 1) {
      nextLabel = `${names[0]} is typing…`;
    } else if (typingUsers.size === 2) {
      nextLabel = `${names[0]} and ${names[1]} are typing…`;
    } else if (typingUsers.size > 2) {
      nextLabel = `${names[0]}, ${names[1]} and ${typingUsers.size - 2} more are typing…`;
    }
    if (label.textContent === nextLabel) return;

    const list = root.querySelector("[data-dashboard-chat-list]");
    const atEnd = list && list.scrollHeight - list.clientHeight - list.scrollTop < 4;
    label.textContent = nextLabel;
    const dots = root.querySelector("[data-dashboard-chat-typing-dots]");
    if (dots) dots.hidden = !nextLabel;
    if (atEnd) list.scrollTop = list.scrollHeight;
  }

  function receiveTyping({ userId, active, sessionId, expiresAt } = {}) {
    if (!uuidPattern.test(userId || "") || userId === scope?.userId ||
      !uuidPattern.test(sessionId || "") || typeof active !== "boolean") {
      return;
    }
    const key = `${userId}:${sessionId}`;
    if (active) {
      const now = Date.now();
      if (!Number.isFinite(expiresAt) || expiresAt <= now) return;
      incoming.set(key, { userId, expiresAt: Math.min(expiresAt, now + typingMaxVisibleMs) });
    } else {
      incoming.delete(key);
    }
    updateStatus();
  }

  function publish(session, active) {
    if (getCurrentUserId() !== session.userId) return Promise.resolve();
    return Promise.resolve().then(() => sendAction({
      action: "setTyping",
      threadId: session.threadId,
      active,
      sessionId: session.id,
    })).catch(() => {});
  }

  function stopTyping() {
    win.clearTimeout(outgoingTimer);
    outgoingTimer = null;
    const session = outgoing;
    outgoing = null;
    if (session?.lastSent) {
      // Keep stop ordered after any start already on the way to the server.
      void Promise.resolve(session.pending).then(() => publish(session, false));
    }
  }

  function noteTyping(logicalThreadId) {
    if (!scope || scope.logicalThreadId !== logicalThreadId ||
      documentRef?.visibilityState === "hidden" || !win.crypto?.randomUUID) {
      return;
    }
    if (!outgoing) {
      outgoing = { id: win.crypto.randomUUID(), userId: scope.userId, threadId: scope.threadId, pending: null, lastSent: 0 };
    }
    const session = outgoing;
    win.clearTimeout(outgoingTimer);
    outgoingTimer = win.setTimeout(stopTyping, typingIdleMs);
    const now = Date.now();
    if (scope.subscribed && !session.pending && now - session.lastSent >= typingRefreshMs) {
      session.lastSent = now;
      session.pending = publish(session, true).finally(() => { session.pending = null; });
    }
  }

  function subscribe(current) {
    if (scope !== current) return;
    current.channel = current.client.channel(current.topic, { config: { private: true } });
    current.channel.on("broadcast", { event: "typing" }, ({ payload }) => {
      if (scope === current) receiveTyping(payload);
    }).subscribe((status) => {
      if (scope !== current) return;
      current.subscribed = status === "SUBSCRIBED";
      if (current.subscribed && outgoing && !outgoing.lastSent) {
        noteTyping(current.logicalThreadId);
      } else if (!current.subscribed) {
        stopTyping();
        incoming.clear();
        updateStatus();
      }
    });
  }

  function leave(previous) {
    if (!previous?.channel) return;
    // The SDK reuses a channel for a topic until its unsubscribe completes.
    const pending = Promise.resolve(previous.client.removeChannel(previous.channel))
      .catch(() => {})
      .finally(() => leavingChannels.delete(previous.topic));
    leavingChannels.set(previous.topic, pending);
  }

  function syncConversation({ logicalThreadId, threadId, userId, users = [] } = {}) {
    const client = logicalThreadId && uuidPattern.test(threadId || "") && userId ? getClient() : null;
    const names = new Map(users
      .filter((user) => user?.id || user?.userId)
      .map((user) => [user.userId || user.id, formatUserName(user)]));
    if (client && scope?.client === client && scope.threadId === threadId &&
      scope.userId === userId && scope.logicalThreadId === logicalThreadId) {
      scope.names = names;
      updateStatus();
      return;
    }

    stopTyping();
    const previous = scope;
    scope = null;
    incoming.clear();
    updateStatus();
    leave(previous);
    if (!client?.channel) return;

    const topic = `chat-typing:${threadId.toLowerCase()}`;
    const current = { client, topic, channel: null, threadId, logicalThreadId, userId, names, subscribed: false };
    scope = current;
    const pending = leavingChannels.get(topic);
    if (pending) {
      void pending.then(() => subscribe(current));
    } else {
      subscribe(current);
    }
  }

  documentRef?.addEventListener("visibilitychange", () => {
    if (documentRef.visibilityState === "hidden") stopTyping();
    else updateStatus();
  });

  return { noteTyping, stopTyping, syncConversation };
}
