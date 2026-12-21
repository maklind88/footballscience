import { createChatReadReceipts } from "./chat-read-receipts.mjs";
import { createChatMessageReactions } from "./chat-message-reactions.mjs";

export function createDashboardChatMessageActionsRuntime(dependencies = {}) {
  const {
    dashboardChatTeamThreadId = "team",
    dashboardChatMaxMessageLength = 1600,
    applyDashboardChatApiPayload = () => {},
    canFallbackDashboardChatApiResult = () => false,
    canPinDashboardChatMessage = () => false,
    createDashboardId = () => `msg-${Date.now()}`,
    getCurrentPlatformUser = () => null,
    getDashboardChatApiUiActions = () => null,
    getDashboardChatThreadLabel = () => "Team",
    getDashboardChatThreadTypeForApi = () => "team",
    getDashboardChatParticipantIdsForApi = () => [],
    getDashboardMentionUserIds = () => [],
    getDashboardMessageCreatedAtMs = (message) => Date.parse(message.createdAt),
    getPlatformUsers = () => [],
    getDashboardChatThreads = () => [],
    setDashboardChatThreads = () => {},
    getDashboardComposerAttachmentDraft = () => null,
    getDashboardChatReplyDraft = () => null,
    getDashboardChatPriorityDraft = () => "normal",
    logDashboardChatApiFailure = () => {},
    getDashboardChatReactionOptions = () => [],
    normalizeDashboardApiMessage = () => ({}),
    normalizeDashboardChatThreadId = (threadId, fallbackThreadId = dashboardChatTeamThreadId) =>
      String(threadId || fallbackThreadId || "").trim() || String(fallbackThreadId || "").trim(),
    normalizeDashboardMessage = (message = {}) => message,
    normalizeDashboardReactions = () => ({}),
    queueDashboardChatThreadSummaryRefresh = () => {},
    readDashboardMessages = () => [],
    refreshDashboardChatFromApi = async () => {},
    rememberDashboardDeletedMessageId = () => {},
    renderDashboardChatWidget = () => {},
    sanitizeDashboardMessageText = (text) => String(text || "").trim(),
    sendDashboardChatApiAction = async () => ({ ok: false }),
    setDashboardChatConfirmAction = () => {},
    setDashboardChatPriorityDraft = () => {},
    setDashboardChatReplyDraft = () => {},
    setDashboardChatComposerAttachmentDraft = () => {},
    showDashboardChatWidgetToast = () => {},
    writeDashboardMessages = () => {},
  } = dependencies;

  async function commitDashboardChatApiAction(payload, localCommit) {
    const result = await sendDashboardChatApiAction(payload);
    if (result.ok) {
      applyDashboardChatApiPayload(result.result || {}, {
        threadId: payload?.threadId,
      });
    }
    if (result.ok || canFallbackDashboardChatApiResult(result)) {
      return localCommit(result);
    }
    logDashboardChatApiFailure(payload?.action || "unknown", result);
    return null;
  }

  function createDashboardMessage(text, threadId = dashboardChatTeamThreadId, options = {}) {
    const currentUser = getCurrentPlatformUser();
    const cleanText = sanitizeDashboardMessageText(text);
    if (!currentUser || !cleanText) {
      return null;
    }
    const replyDraft = getDashboardChatReplyDraft();
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    const message = normalizeDashboardMessage({
      id: options.id || "",
      clientMessageId: options.clientMessageId || options.id || "",
      threadId: normalizedThreadId,
      text: cleanText,
      userId: currentUser.id,
      readBy: [currentUser.id],
      mentionedUserIds: getDashboardMentionUserIds(cleanText, getPlatformUsers(), currentUser.id, normalizedThreadId),
      replyToId: replyDraft?.threadId === normalizedThreadId ? replyDraft.messageId : "",
      priority: getDashboardChatPriorityDraft(),
      author: currentUser,
      attachments: options.attachments || [],
      status: options.status || "sent",
    });
    writeDashboardMessages([...readDashboardMessages(), message], {
      skipCentralSync: Boolean(options.skipCentralSync),
    });
    return message;
  }

  function updateDashboardMessageLocalStatus(messageId, status, patch = {}) {
    const normalizedMessageId = String(messageId || "").trim();
    if (!normalizedMessageId) {
      return null;
    }
    let updatedMessage = null;
    writeDashboardMessages(
      readDashboardMessages().map((message) => {
        if (message.id !== normalizedMessageId) {
          return message;
        }
        updatedMessage = normalizeDashboardMessage({ ...message, ...patch, status });
        return updatedMessage;
      }),
      { skipCentralSync: true }
    );
    return updatedMessage;
  }

  async function createDashboardMessageWithApi(text, threadId = dashboardChatTeamThreadId) {
    const currentUser = getCurrentPlatformUser();
    const cleanText = sanitizeDashboardMessageText(text).slice(0, dashboardChatMaxMessageLength);
    if (!currentUser || !cleanText) {
      return null;
    }
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    const messageId = createDashboardId("message");
    const replyDraft = getDashboardChatReplyDraft();
    const replyToId = replyDraft?.threadId === normalizedThreadId ? replyDraft.messageId : "";
    const priority = getDashboardChatPriorityDraft();
    const attachmentDraft = getDashboardComposerAttachmentDraft(normalizedThreadId);
    if (attachmentDraft && attachmentDraft.status !== "uploaded") return null;
    const attachmentIds = attachmentDraft?.id ? [attachmentDraft.id] : [];
    const pendingAttachments = attachmentIds.length
      ? [{
          id: attachmentDraft.id,
          metadata: {
            fileName: attachmentDraft.metadata?.fileName || "Attachment",
            mimeType: attachmentDraft.metadata?.mimeType || "",
            byteSize: attachmentDraft.metadata?.byteSize || 0,
          },
        }]
      : [];

    const pendingMessage = createDashboardMessage(cleanText, normalizedThreadId, {
      id: messageId,
      status: "pending",
      attachments: pendingAttachments,
      skipCentralSync: true,
    });
    renderDashboardChatWidget();

    const result = await sendDashboardChatApiAction({
      action: "sendMessage",
      id: messageId,
      clientMessageId: messageId,
      threadId: normalizedThreadId,
      threadType: getDashboardChatThreadTypeForApi(normalizedThreadId),
      threadTitle: getDashboardChatThreadLabel(normalizedThreadId, currentUser),
      participantIds: getDashboardChatParticipantIdsForApi(normalizedThreadId),
      text: cleanText,
      replyToId,
      priority,
      mentionedUserIds: getDashboardMentionUserIds(cleanText, getPlatformUsers(), currentUser.id, normalizedThreadId),
      attachmentIds,
    });

    if (
      attachmentDraft && (!attachmentDraft.board || result.ok) &&
      attachmentDraft.id === getDashboardComposerAttachmentDraft(normalizedThreadId)?.id &&
      getCurrentPlatformUser()?.id === currentUser.id
    ) {
      setDashboardChatComposerAttachmentDraft(null, normalizedThreadId);
    }
    if (result.ok) {
      applyDashboardChatApiPayload(result.result || {}, { threadId: normalizedThreadId });
      const message = result.result?.message ? normalizeDashboardApiMessage(result.result.message, result.result.thread) : null;
      return message || updateDashboardMessageLocalStatus(messageId, "sent") || pendingMessage;
    }
    if (!attachmentIds.length && canFallbackDashboardChatApiResult(result)) {
      return updateDashboardMessageLocalStatus(messageId, "sent") || pendingMessage;
    }
    logDashboardChatApiFailure("sendMessage", result);
    updateDashboardMessageLocalStatus(messageId, "failed");
    showDashboardChatWidgetToast(result.reason || "Message could not be sent.", normalizedThreadId);
    renderDashboardChatWidget();
    return null;
  }

  function retryDashboardMessageWithApi(messageId) {
    const apiActions = getDashboardChatApiUiActions();
    return apiActions?.retryMessageWithApi ? apiActions.retryMessageWithApi(messageId) : Promise.resolve(false);
  }

  function removeDashboardMessage(messageId, options = {}) {
    rememberDashboardDeletedMessageId(messageId);
    writeDashboardMessages(readDashboardMessages().filter((message) => message.id !== messageId), {
      skipCentralSync: Boolean(options.skipCentralSync),
    });
  }

  async function removeDashboardMessageWithApi(messageId) {
    const normalizedMessageId = String(messageId || "").trim();
    if (!normalizedMessageId) {
      return null;
    }
    const result = await sendDashboardChatApiAction({
      action: "deleteMessage",
      messageId: normalizedMessageId,
    });
    if (result.ok) {
      applyDashboardChatApiPayload(result.result || {}, { threadId: result.result?.thread?.metadata?.legacyThreadId });
      removeDashboardMessage(normalizedMessageId);
      queueDashboardChatThreadSummaryRefresh({ delayMs: 50 });
      return true;
    }
    if (result.status === 404) {
      removeDashboardMessage(normalizedMessageId);
      queueDashboardChatThreadSummaryRefresh({ delayMs: 50 });
      return true;
    }
    logDashboardChatApiFailure("deleteMessage", result);
    showDashboardChatWidgetToast(result.reason || "Message could not be deleted.");
    return false;
  }

  async function deleteDashboardMessageForMeWithApi(messageId) {
    const normalizedMessageId = String(messageId || "").trim();
    if (!normalizedMessageId) {
      return false;
    }
    const result = await sendDashboardChatApiAction({
      action: "deleteMessageForMe",
      messageId: normalizedMessageId,
    });
    if (result.ok || canFallbackDashboardChatApiResult(result) || result.status === 404) {
      removeDashboardMessage(normalizedMessageId, { skipCentralSync: Boolean(result.ok) });
      queueDashboardChatThreadSummaryRefresh({ delayMs: 50 });
      renderDashboardChatWidget();
      return true;
    }
    logDashboardChatApiFailure("deleteMessageForMe", result);
    showDashboardChatWidgetToast(result.reason || "Message could not be deleted for you.");
    return false;
  }

  async function editDashboardMessageWithApi(messageId, nextText) {
    const normalizedMessageId = String(messageId || "").trim();
    const cleanText = sanitizeDashboardMessageText(nextText).slice(0, dashboardChatMaxMessageLength);
    if (!normalizedMessageId || !cleanText) {
      return false;
    }
    const previousMessages = readDashboardMessages();
    let changed = false;
    writeDashboardMessages(previousMessages.map((message) => {
      if (message.id !== normalizedMessageId) {
        return message;
      }
      changed = true;
      return normalizeDashboardMessage({
        ...message,
        text: cleanText,
        editedAt: new Date().toISOString(),
      });
    }), { skipCentralSync: true });
    if (!changed) {
      return false;
    }
    renderDashboardChatWidget();
    const result = await sendDashboardChatApiAction({
      action: "editMessage",
      messageId: normalizedMessageId,
      text: cleanText,
    });
    if (result.ok || canFallbackDashboardChatApiResult(result)) {
      if (result.ok) {
        applyDashboardChatApiPayload(result.result || {}, { threadId: result.result?.thread?.metadata?.legacyThreadId });
      }
      queueDashboardChatThreadSummaryRefresh({ delayMs: 50 });
      renderDashboardChatWidget();
      return true;
    }
    writeDashboardMessages(previousMessages, { skipCentralSync: true });
    logDashboardChatApiFailure("editMessage", result);
    showDashboardChatWidgetToast(result.reason || "Message could not be edited.");
    renderDashboardChatWidget();
    return false;
  }

  async function forwardDashboardMessageWithApi(messageId, targetThreadId) {
    const normalizedMessageId = String(messageId || "").trim();
    const normalizedTargetThreadId = normalizeDashboardChatThreadId(targetThreadId, "");
    if (!normalizedMessageId || !normalizedTargetThreadId) {
      return false;
    }
    const targetThread = getDashboardChatThreads().find((thread) => thread.threadId === normalizedTargetThreadId) || null;
    const result = await sendDashboardChatApiAction({
      action: "forwardMessage",
      messageId: normalizedMessageId,
      targetThreadId: normalizedTargetThreadId,
      targetThreadType: getDashboardChatThreadTypeForApi(normalizedTargetThreadId),
      targetThreadTitle: getDashboardChatThreadLabel(normalizedTargetThreadId, getCurrentPlatformUser()),
      participantIds: getDashboardChatParticipantIdsForApi(normalizedTargetThreadId),
    });
    if (result.ok || canFallbackDashboardChatApiResult(result)) {
      if (result.ok) {
        applyDashboardChatApiPayload(result.result || {}, { threadId: normalizedTargetThreadId });
      }
      queueDashboardChatThreadSummaryRefresh({ delayMs: 50 });
      showDashboardChatWidgetToast(`Forwarded to ${targetThread?.label || getDashboardChatThreadLabel(normalizedTargetThreadId, getCurrentPlatformUser())}.`, normalizedTargetThreadId);
      renderDashboardChatWidget();
      return true;
    }
    logDashboardChatApiFailure("forwardMessage", result);
    showDashboardChatWidgetToast(result.reason || "Message could not be forwarded.");
    return false;
  }

  function clearDashboardMessagesForThread(threadId, options = {}) {
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    const clearedAtMs = Date.parse(options.clearedAt);
    const remainingMessages = readDashboardMessages().filter((message) =>
      message.threadId !== normalizedThreadId ||
      (Number.isFinite(clearedAtMs) && (message.status === "pending" || getDashboardMessageCreatedAtMs(message) > clearedAtMs))
    );
    writeDashboardMessages(remainingMessages, {
      skipCentralSync: Boolean(options.skipCentralSync),
    });
  }

  async function clearDashboardMessagesForThreadWithApi(threadId) {
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, "");
    if (!normalizedThreadId) {
      return false;
    }

    showDashboardChatWidgetToast("Clearing conversation…", normalizedThreadId);
    const result = await sendDashboardChatApiAction({
      action: "clearThread",
      threadId: normalizedThreadId,
      threadType: getDashboardChatThreadTypeForApi(normalizedThreadId),
    });
    if (!result.ok && !canFallbackDashboardChatApiResult(result)) {
      logDashboardChatApiFailure("clearThread", result);
      const reason = result.status === 403
        ? "You do not have permission to clear this conversation."
        : "Could not clear this conversation. Try again.";
      showDashboardChatWidgetToast(reason, normalizedThreadId);
      return false;
    }

    const payload = result.result || {};
    const clearedAt = payload.clearedAt || payload.thread?.clearedAt || new Date().toISOString();
    clearDashboardMessagesForThread(normalizedThreadId, { skipCentralSync: result.ok, clearedAt });
    applyDashboardChatApiPayload({ ...payload, nextCursor: "" }, { threadId: normalizedThreadId, clearedAt });
    if (result.ok) {
      void refreshDashboardChatFromApi({ threadId: normalizedThreadId, forceNetwork: true });
      queueDashboardChatThreadSummaryRefresh({ immediate: true, forceNetwork: true });
    }
    showDashboardChatWidgetToast("Conversation cleared.", normalizedThreadId);
    return true;
  }

  function setDashboardChatReplyDraftAction(messageId, threadId) {
    setDashboardChatReplyDraft(
      messageId
        ? {
            messageId: String(messageId || "").trim(),
            threadId: normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId),
          }
        : null
    );
  }

  function setDashboardChatPriorityDraftAction(priority) {
    setDashboardChatPriorityDraft(priority);
  }

  function setDashboardChatConfirmActionState(action = null) {
    setDashboardChatConfirmAction(
      action
        ? {
            type: String(action.type || "").trim(),
            messageId: String(action.messageId || "").trim(),
            threadId: normalizeDashboardChatThreadId(action.threadId, dashboardChatTeamThreadId),
            title: String(action.title || "Confirm chat action").trim(),
            message: String(action.message || "This action cannot be undone.").trim(),
            confirmLabel: String(action.confirmLabel || "Confirm").trim(),
          }
        : null
    );
  }

  const {
    markDashboardChatApiThreadRead, queueDashboardChatReadReceiptApiFromPayload,
    markDashboardMessagesReadForCurrentUser,
  } = createChatReadReceipts({
    dashboardChatTeamThreadId, canFallbackDashboardChatApiResult, getCurrentPlatformUser,
    getDashboardChatThreads, setDashboardChatThreads, logDashboardChatApiFailure,
    normalizeDashboardApiMessage, normalizeDashboardChatThreadId, normalizeDashboardMessage,
    readDashboardMessages, renderDashboardChatWidget, sendDashboardChatApiAction,
    writeDashboardMessages,
  });
  const {
    toggleDashboardMessagePin, toggleDashboardMessagePinWithApi, toggleDashboardMessageReaction,
    toggleDashboardMessageReactionWithApi,
  } = createChatMessageReactions({
    canPinDashboardChatMessage, getCurrentPlatformUser, getDashboardChatReactionOptions,
    normalizeDashboardMessage, normalizeDashboardReactions, readDashboardMessages,
    writeDashboardMessages, commitDashboardChatApiAction,
  });

  return {
    commitDashboardChatApiAction,
    createDashboardMessage,
    updateDashboardMessageLocalStatus,
    createDashboardMessageWithApi,
    retryDashboardMessageWithApi,
    markDashboardChatApiThreadRead,
    queueDashboardChatReadReceiptApi: queueDashboardChatReadReceiptApiFromPayload,
    markDashboardMessagesReadForCurrentUser,
    removeDashboardMessage,
    removeDashboardMessageWithApi,
    deleteDashboardMessageForMeWithApi,
    editDashboardMessageWithApi,
    forwardDashboardMessageWithApi,
    toggleDashboardMessagePin,
    toggleDashboardMessagePinWithApi,
    toggleDashboardMessageReaction,
    toggleDashboardMessageReactionWithApi,
    clearDashboardMessagesForThread,
    clearDashboardMessagesForThreadWithApi,
    setDashboardChatReplyDraft: setDashboardChatReplyDraftAction,
    setDashboardChatPriorityDraft: setDashboardChatPriorityDraftAction,
    setDashboardChatConfirmAction: setDashboardChatConfirmActionState,
  };
}
