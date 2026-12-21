import { createDashboardChatDetailsRenderer } from "./chat-details-renderer.mjs";
import { createDashboardChatSavedTasksRenderer } from "./chat-saved-tasks-renderer.mjs";
import { createDashboardChatAttachmentViews } from "./chat-attachment-renderer.mjs";
import { isStaffPlatformAccount } from "../../core/staff-platform-account.mjs";
import {
  defaultEscapeHtml, defaultFormatUserName, defaultNormalizePriority, defaultRenderMessageText,
} from "./chat-message-format.mjs";
import { createChatThreadRenderer } from "./chat-thread-renderer.mjs";
import { createChatMessageRenderer } from "./chat-message-renderer.mjs";
import { createChatDialogRenderer } from "./chat-dialog-renderer.mjs";
import { createChatConversationView } from "./chat-conversation-view.mjs";

export {
  renderDashboardChatTextPartWithSearchHighlight, createDashboardChatMessageTextRenderer,
  renderDashboardChatMessageStatus,
} from "./chat-message-format.mjs";

export function createDashboardChatWidgetRenderer(dependencies = {}) {
  const {
    teamThreadId = "team",
    messageLimit = 50,
    conversationMessageLimit = 500,
    maxMessageLength = 1600,
    isVoiceRecordingSupported = () => false,
    isPlatformStaffUser = () => true,
    groupNameMinLength = 2,
    priorityOptions = [],
    escapeHtml = defaultEscapeHtml,
    formatUserName = defaultFormatUserName,
    formatTime = () => "",
    normalizePriority = (value) => defaultNormalizePriority(value, priorityOptions),
    getPresenceSummary = () => ({ online: 0, away: 0, offline: 0 }),
    getPresenceStatus = () => "offline",
    getPresenceLabel = (status) => String(status || "Offline"),
    renderPresenceAvatar = () => `<span class="dashboard-chat-stack-avatar is-team">T</span>`,
    renderMessageStatus = () => "",
    renderMessageText = (message, _users, options = {}) => defaultRenderMessageText(message, options, escapeHtml),
    renderMessageReactions = () => "",
    renderMessageAttachments = () => "",
    getAttachmentPreviewTarget = () => ({ key: "", url: "" }),
    renderReplyReference = () => "",
    renderPinnedMessages = () => "",
    getPinnedMessagesForThread = () => [],
    getMessageById = (messageId, messages = []) => messages.find((message) => message.id === messageId) || null,
    canDeleteMessage = () => false,
    canPinMessage = () => false,
    canClearThread = (currentUser) => canDeleteMessage(null, currentUser),
  } = dependencies;
  const renderSavedTasks = createDashboardChatSavedTasksRenderer({ escapeHtml, formatUserName, formatTime });
  const isStaffChatRecipient = (user) => Boolean(user?.id && isStaffPlatformAccount(user) && isPlatformStaffUser(user));

  const {
    getThreadPreview, getLatestThread, isDirectConversation, isTeamConversation,
    shouldShowThreadInInbox, getThreadStatus, getNormalizedThreadFilter, doesThreadMatchFilter,
    renderThreadFilters, renderThreadFilterEmpty, renderThreadAvatarStack, renderThreadItem,
    getThreadDetailParticipants, getDirectThreadForUser,
  } = createChatThreadRenderer({
    teamThreadId, priorityOptions, escapeHtml, formatUserName, formatTime, normalizePriority,
    getPresenceSummary, getPresenceStatus, getPresenceLabel, renderPresenceAvatar, isStaffChatRecipient,
  });
  const {
    renderConversationTrustStrip, renderMessage, renderMessagesWithDateSeparators,
  } = createChatMessageRenderer({
    escapeHtml, formatUserName, formatTime, normalizePriority, renderPresenceAvatar,
    renderMessageStatus, renderMessageText, renderMessageReactions, renderMessageAttachments,
    renderReplyReference, getMessageById, canDeleteMessage, canPinMessage, getThreadStatus,
  });
  const {
    renderConfirmDialog, renderThreadSettingsDialog, resolveReplyDraft, renderConversationSearch,
    renderConversationEmptyState,
  } = createChatDialogRenderer({
    teamThreadId, escapeHtml, formatUserName, renderPresenceAvatar, getMessageById,
    isDirectConversation, getThreadDetailParticipants,
  });

  const { getThreadFiles, getThreadLinks, renderAttachmentLibrary, renderAttachmentDraft, attachmentMenuMarkup } =
    createDashboardChatAttachmentViews({ teamThreadId, escapeHtml, getAttachmentPreviewTarget });
  const { renderThreadDetailsPanel } = createDashboardChatDetailsRenderer({
    escapeHtml,
    formatUserName,
    renderPresenceAvatar,
    renderPinnedMessages,
    renderAttachmentLibrary,
    renderSavedTasks,
    getThreadDetailParticipants,
    getThreadFiles,
    getThreadLinks,
  });

  const { render } = createChatConversationView({
    teamThreadId, messageLimit, conversationMessageLimit, maxMessageLength, isVoiceRecordingSupported,
    groupNameMinLength, priorityOptions, escapeHtml, formatUserName, renderPresenceAvatar,
    renderReplyReference, renderPinnedMessages, getPinnedMessagesForThread, canClearThread,
    isStaffChatRecipient, getLatestThread, isDirectConversation, isTeamConversation,
    shouldShowThreadInInbox, getThreadStatus, getNormalizedThreadFilter, doesThreadMatchFilter,
    renderConversationTrustStrip, renderThreadFilters, renderThreadFilterEmpty, renderThreadAvatarStack,
    renderMessagesWithDateSeparators, renderThreadItem, renderConfirmDialog, renderThreadSettingsDialog,
    getDirectThreadForUser, renderAttachmentDraft, attachmentMenuMarkup, renderThreadDetailsPanel,
    resolveReplyDraft, renderConversationSearch, renderConversationEmptyState,
  });

  return Object.freeze({
    render,
    renderMessage,
    renderThreadItem,
    renderConfirmDialog,
    getThreadPreview,
    getLatestThread,
    getThreadStatus,
  });
}
