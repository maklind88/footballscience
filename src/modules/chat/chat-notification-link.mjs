const threadUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const groupThread = /^group[-:][a-zA-Z0-9][a-zA-Z0-9_.:-]*$/;
const messageKey = /^[a-z0-9][a-z0-9_.:-]{0,119}$/i;

export function isDashboardChatDatabaseId(value = "") {
  return threadUuid.test(value);
}

function parseNotificationTarget(thread, message, namedThreads) {
  const threadId = String(thread || "").trim();
  const messageId = String(message || "").trim();
  const parts = threadId.split(":");
  const directThread = parts[0] === "dm" && parts.length === 3 &&
    parts.slice(1).every(isDashboardChatDatabaseId) && parts[1].toLowerCase() !== parts[2].toLowerCase();
  if (!threadId || threadId.length > 120 ||
    !(namedThreads.has(threadId) || groupThread.test(threadId) || directThread || isDashboardChatDatabaseId(threadId))) {
    return null;
  }
  return { threadId, messageId: messageKey.test(messageId) ? messageId : "" };
}

function getViewerScope(user) {
  return [user?.id, user?.organizationId, user?.teamId].join(":");
}

export function createDashboardChatNotificationLinkRuntime({
  namedThreads,
  readLocation,
  replaceLocation,
  waitForAuth,
  getUser,
  isStaff,
  readChatState,
  fetchChat,
  applyThread,
}) {
  let requestSequence = 0;

  async function open(target, stillNavigating = () => true) {
    if (!target) return false;
    const sequence = ++requestSequence;
    await waitForAuth();
    const user = getUser();
    if (!user?.id || !isStaff(user) || sequence !== requestSequence || !stillNavigating()) return false;

    const viewerScope = getViewerScope(user);
    const initialChat = readChatState();
    const response = await fetchChat({
      view: "notification",
      limit: 40,
      __activeChatRead: true,
      ...target,
    });
    const chat = readChatState();
    const currentUser = getUser();
    if (!response?.ok || !response.result?.thread || sequence !== requestSequence ||
      !stillNavigating() || !isStaff(currentUser) || viewerScope !== getViewerScope(currentUser) ||
      initialChat.isOpen !== chat.isOpen || initialChat.selectedThreadId !== chat.selectedThreadId) {
      return false;
    }
    return applyThread(response.result);
  }

  async function openFromUrl() {
    const { pathname, search } = readLocation();
    const params = new URLSearchParams(search);
    if (params.getAll("chatThread").length !== 1 || params.getAll("message").length > 1) return false;
    const thread = params.get("chatThread");
    const message = params.get("message");
    const target = parseNotificationTarget(thread, message, namedThreads);
    const stillNavigating = () => {
      const nextLocation = readLocation();
      const current = new URLSearchParams(nextLocation.search);
      return nextLocation.pathname === pathname && current.get("workspace") === params.get("workspace") &&
        current.getAll("chatThread").length === 1 && current.getAll("message").length <= 1 &&
        current.get("chatThread") === thread && current.get("message") === message;
    };
    const opened = await open(target, stillNavigating);
    if (opened && stillNavigating()) {
      const url = new URL(readLocation().href);
      url.searchParams.delete("chatThread");
      url.searchParams.delete("message");
      replaceLocation(url.href);
    }
    return opened;
  }

  function openFromNotification({ threadId, messageId }) {
    return open(parseNotificationTarget(threadId, messageId, namedThreads));
  }

  return { openFromUrl, openFromNotification };
}
