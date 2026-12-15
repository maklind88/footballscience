import { setDashboardChatDirectCreateBusy } from "./chat-direct-create.mjs";
import { maxChatGroupInvitees } from "./chat-group-create.mjs";

export function createDashboardChatComposerRuntime({
  createDashboardId,
  dashboardChatAdvancedThreadTemplates,
  dashboardChatGroupNameMinLength = 2,
  dashboardChatTeamThreadId,
  dashboardChatThreadSettings = null,
  formatUserName,
  getCurrentPlatformUser,
  getDashboardChatComposerAttachmentDraft,
  getDashboardChatParticipantIdsForApi,
  getDashboardChatThreadLabel,
  getDashboardChatThreadTypeForApi,
  getDashboardChatApiAccessToken,
  getDashboardSupabaseClient,
  logDashboardChatApiFailure,
  normalizeDashboardChatThreadId,
  normalizeDashboardChatGroupNameInput = (value = "") => String(value ?? "").trim().replace(/\s+/g, " "),
  refreshDashboardChatFromApi = null,
  queueDashboardChatThreadSummaryRefresh,
  readDashboardChatWidgetState,
  renderDashboardChatWidget,
  sendDashboardChatApiAction,
  setDashboardChatComposerAttachmentDraft,
  setDashboardChatGroupCreatorOpen,
  setDashboardChatMessageSearchQuery,
  showDashboardChatWidgetToast,
  activateDashboardChatThread,
  syncDashboardChatGroupCreateForm = () => {},
  writeDashboardChatWidgetState,
  focusDashboardChatWidgetComposer,
  applyDashboardChatApiPayload,
  uploadDashboardChatAttachmentFileWithClient,
}) {
  function setDashboardChatAttachmentDraft(next, threadId = readDashboardChatWidgetState().selectedThreadId) {
    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    setDashboardChatComposerAttachmentDraft(next, normalizedThreadId);
    const current = readDashboardChatWidgetState();
    if (current.isOpen && normalizeDashboardChatThreadId(current.selectedThreadId, dashboardChatTeamThreadId) === normalizedThreadId) {
      renderDashboardChatWidget();
      focusDashboardChatWidgetComposer();
    }
  }

  async function uploadDashboardChatAttachmentFile(file, attachment = {}) {
    return uploadDashboardChatAttachmentFileWithClient(
      file,
      attachment,
      getDashboardSupabaseClient(),
      getDashboardChatApiAccessToken
    );
  }

  async function createDashboardChatAttachmentIntent(file, threadId = dashboardChatTeamThreadId) {
    if (!file) {
      return null;
    }

    const normalizedThreadId = normalizeDashboardChatThreadId(threadId, dashboardChatTeamThreadId);
    const fileMetadata = {
      fileName: file.name || "Attachment",
      byteSize: file.size || 0,
      mimeType: file.type || "application/octet-stream",
    };

    const userId = getCurrentPlatformUser()?.id;
    if (!userId) return null;
    const board = getDashboardChatComposerAttachmentDraft(normalizedThreadId)?.board;
    if (board && board.file !== file) {
      showDashboardChatWidgetToast("Send or remove the tactical board first.", normalizedThreadId);
      return null;
    }
    const draft = { id: createDashboardId("attachment"), status: "uploading", metadata: fileMetadata, ...(board && { board }) };
    setDashboardChatAttachmentDraft(draft, normalizedThreadId);

    const isCurrentDraft = () => getCurrentPlatformUser()?.id === userId &&
      getDashboardChatComposerAttachmentDraft(normalizedThreadId)?.id === draft.id;
    let operation = "createAttachmentIntent";
    try {
      const result = await sendDashboardChatApiAction({
        action: "createAttachmentIntent",
        threadId: normalizedThreadId,
        threadType: getDashboardChatThreadTypeForApi(normalizedThreadId),
        threadTitle: getDashboardChatThreadLabel(normalizedThreadId, getCurrentPlatformUser()),
        participantIds: getDashboardChatParticipantIdsForApi(normalizedThreadId),
        fileName: file.name,
        mimeType: fileMetadata.mimeType,
        byteSize: fileMetadata.byteSize,
      });
      if (!isCurrentDraft()) return null;
      if (!result.ok || !result.result?.attachment?.id) {
        throw new Error(result.reason || "Attach failed.");
      }

      const uploadIntent = result.result.upload || null;
      const attachment = {
        ...result.result.attachment,
        upload: uploadIntent,
        token: uploadIntent?.token || "",
      };
      operation = "uploadAttachment";
      const upload = await uploadDashboardChatAttachmentFile(file, attachment);
      if (!isCurrentDraft()) return null;
      if (!upload.ok) throw new Error(upload.reason || "Upload failed.");

      const uploadedDraft = {
        ...attachment,
        ...(board && { board }),
        status: "uploaded",
        metadata: { ...fileMetadata, ...attachment.metadata, uploadReady: true },
      };
      setDashboardChatAttachmentDraft(uploadedDraft, normalizedThreadId);
      return uploadedDraft;
    } catch (error) {
      if (!isCurrentDraft()) return null;
      const reason = error?.message || "Upload failed.";
      logDashboardChatApiFailure(operation, { reason });
      showDashboardChatWidgetToast(reason, normalizedThreadId);
      setDashboardChatAttachmentDraft({ ...draft, status: "failed", error: reason }, normalizedThreadId);
      return null;
    }
  }

  async function createDashboardAdvancedChatThread(templateKey) {
    const template = dashboardChatAdvancedThreadTemplates.find((candidate) => candidate.key === templateKey);
    if (!template) {
      return null;
    }

    const legacyThreadId = template.key;
    const result = await sendDashboardChatApiAction({
      action: "createThread",
      threadId: legacyThreadId,
      type: template.type,
      title: template.title,
      visibility: template.visibility,
      participantIds: getDashboardChatParticipantIdsForApi(legacyThreadId),
    });

    if (!result.ok) {
      logDashboardChatApiFailure("createThread", result);
      return null;
    }

    applyDashboardChatApiPayload(result.result || {}, { threadId: legacyThreadId });
    setDashboardChatMessageSearchQuery("");
    setDashboardChatGroupCreatorOpen(false);
    writeDashboardChatWidgetState({
      isOpen: true,
      selectedThreadId: legacyThreadId,
    });

    renderDashboardChatWidget();
    focusDashboardChatWidgetComposer();
    return result.result?.thread || null;
  }

  function setDashboardChatGroupCreateError(form, message = "") {
    const errorElement = form?.querySelector("[data-dashboard-chat-group-create-error]");
    if (!errorElement) {
      return;
    }

    const normalizedMessage = String(message || "").trim();
    errorElement.textContent = normalizedMessage;
    errorElement.hidden = !normalizedMessage;
  }

  async function openDashboardChatDirectThread(picker, recipient) {
    if (!picker?.contains(recipient) || picker.dataset.busy === "true") {
      return null;
    }

    const currentUser = getCurrentPlatformUser();
    const selectedParticipant = {
      id: String(recipient.dataset.dashboardChatDirectRecipient || "").trim(),
      email: String(recipient.dataset.dashboardChatDirectParticipantEmail || "").trim().toLowerCase(),
      username: String(recipient.dataset.dashboardChatDirectParticipantUsername || "").trim(),
      name: String(recipient.getAttribute("aria-label") || "").trim(),
    };

    setDashboardChatGroupCreateError(picker, "");

    if (!currentUser?.id) {
      setDashboardChatGroupCreateError(picker, "Sign in before starting a private chat.");
      return null;
    }

    if (!selectedParticipant?.id && !selectedParticipant?.email && !selectedParticipant?.username) {
      setDashboardChatGroupCreateError(picker, "Choose a teammate.");
      return null;
    }

    if (selectedParticipant.id && selectedParticipant.id === currentUser.id) {
      setDashboardChatGroupCreateError(picker, "Choose another teammate.");
      return null;
    }

    const legacyThreadId = normalizeDashboardChatThreadId(
      `dm:${currentUser.id}:${selectedParticipant.id || selectedParticipant.email || selectedParticipant.username}`,
      dashboardChatTeamThreadId
    );
    const rawExistingThreadId = String(recipient.dataset.dashboardChatDirectExistingThread || "").trim();
    const existingThreadId = rawExistingThreadId
      ? normalizeDashboardChatThreadId(rawExistingThreadId, dashboardChatTeamThreadId)
      : "";
    if (existingThreadId && existingThreadId !== dashboardChatTeamThreadId) {
      activateDashboardChatThread(existingThreadId);
      return { threadId: existingThreadId };
    }

    if (!legacyThreadId || legacyThreadId === dashboardChatTeamThreadId) {
      setDashboardChatGroupCreateError(picker, "This private chat could not be started.");
      return null;
    }

    const participantIds = Array.from(new Set([currentUser.id, selectedParticipant.id].filter(Boolean)));
    setDashboardChatDirectCreateBusy(picker, recipient, true);

    try {
      const result = await sendDashboardChatApiAction({
        action: "createThread",
        threadId: legacyThreadId,
        type: "dm",
        title: "Direct message",
        visibility: "private",
        participantIds,
        participants: [{
          id: currentUser.id,
          email: currentUser.email || "",
          username: currentUser.username || "",
          name: formatUserName(currentUser),
        }, selectedParticipant],
      });

      if (!result.ok) {
        logDashboardChatApiFailure("createDirectThread", result);
        setDashboardChatGroupCreateError(picker, result.reason || "Could not start private chat.");
        return null;
      }

      if (getCurrentPlatformUser()?.id !== currentUser.id) return null;
      const apiPayload = result.result || {};
      const rawCreatedThread = apiPayload.thread || {};
      const createdThreadCreatedAt = String(rawCreatedThread.createdAt || rawCreatedThread.created_at || new Date().toISOString()).trim();
      const createdThreadId = normalizeDashboardChatThreadId(
        rawCreatedThread.threadId || rawCreatedThread.legacyThreadId || rawCreatedThread.metadata?.legacyThreadId || legacyThreadId,
        legacyThreadId
      );
      const fallbackParticipants = participantIds.map((userId, index) => ({
        userId,
        id: userId,
        participantRole: index === 0 ? "owner" : "member",
        role: index === 0 ? "owner" : "member",
      }));
      const createdThread = {
        ...rawCreatedThread,
        threadId: createdThreadId,
        legacyThreadId: createdThreadId,
        type: rawCreatedThread.type || "dm",
        title: rawCreatedThread.title || "Direct message",
        visibility: rawCreatedThread.visibility || "private",
        createdAt: createdThreadCreatedAt,
        created_at: rawCreatedThread.created_at || createdThreadCreatedAt,
        participants: Array.isArray(rawCreatedThread.participants) && rawCreatedThread.participants.length
          ? rawCreatedThread.participants
          : fallbackParticipants,
        permissions: rawCreatedThread.permissions || {},
        metadata: {
          ...(rawCreatedThread.metadata || {}),
          legacyThreadId: createdThreadId,
        },
      };
      const payloadThreads = Array.isArray(apiPayload.threads)
        ? apiPayload.threads.filter((thread) => {
            const threadId = normalizeDashboardChatThreadId(
              thread?.threadId || thread?.legacyThreadId || thread?.metadata?.legacyThreadId || "",
              ""
            );
            return threadId !== createdThreadId;
          })
        : [];

      applyDashboardChatApiPayload(
        {
          ...apiPayload,
          thread: createdThread,
          threads: [createdThread, ...payloadThreads],
        },
        { threadId: createdThreadId }
      );
      if (picker.isConnected) activateDashboardChatThread(createdThreadId);
      return result.result?.thread || null;
    } catch (error) {
      logDashboardChatApiFailure("createDirectThread", {
        ok: false,
        status: 0,
        reason: error?.message || "Could not start private chat.",
        retryable: true,
      });
      setDashboardChatGroupCreateError(picker, error?.message || "Could not start private chat.");
      return null;
    } finally {
      setDashboardChatDirectCreateBusy(picker, recipient, false);
    }
  }

  async function createDashboardCustomGroupThreadFromForm(form) {
    if (!form || form.dataset.busy === "true" || form.dataset.photoPreparing === "true") {
      return null;
    }

    const currentUser = getCurrentPlatformUser();
    const formData = new FormData(form);
    const title = normalizeDashboardChatGroupNameInput(formData.get("title")).slice(0, 80);
    const titleInput = form.querySelector("[data-dashboard-chat-group-name-input]");
    if (titleInput && titleInput.value !== title) {
      titleInput.value = title;
    }
    setDashboardChatGroupCreateError(form, "");

    const selectedParticipantInputs = Array.from(form.querySelectorAll("input[name='participantIds']:checked"));
    const selectedParticipants = selectedParticipantInputs
      .map((input) => ({
        id: String(input.value || "").trim(),
        email: String(input.dataset.dashboardChatGroupParticipantEmail || "").trim().toLowerCase(),
        username: String(input.dataset.dashboardChatGroupParticipantUsername || "").trim(),
        name: String(input.dataset.dashboardChatGroupParticipantName || "").trim(),
      }))
      .filter((participant) => participant.id || participant.email || participant.username);

    const selectedParticipantIds = Array.from(new Set(selectedParticipants.map((participant) => participant.id).filter(Boolean)));

    if (!currentUser?.id) {
      setDashboardChatGroupCreateError(form, "Sign in before creating a group.");
      return null;
    }

    if (title.length < dashboardChatGroupNameMinLength) {
      const message = `Add a group name with at least ${dashboardChatGroupNameMinLength} characters.`;
      setDashboardChatGroupCreateError(form, message);
      return null;
    }

    if (!selectedParticipants.length) {
      setDashboardChatGroupCreateError(form, "Choose at least one teammate.");
      return null;
    }

    if (selectedParticipants.length > maxChatGroupInvitees) {
      setDashboardChatGroupCreateError(form, `Choose up to ${maxChatGroupInvitees} teammates.`);
      return null;
    }

    const legacyThreadId = createDashboardId("group");
    const avatarImage = form.querySelector("[data-dashboard-chat-group-photo-preview]")?.getAttribute("src") || "";
    const participantIds = Array.from(new Set([currentUser.id, ...selectedParticipantIds].filter(Boolean)));
    const submitButton = form.querySelector("button[type='submit']");
    form.dataset.busy = "true";
    form.setAttribute("aria-busy", "true");
    syncDashboardChatGroupCreateForm(form);
    if (submitButton) submitButton.textContent = "Creating…";
    form.closest("[role='dialog']")?.focus({ preventScroll: true });

    try {
      const result = await sendDashboardChatApiAction({
        action: "createThread",
        threadId: legacyThreadId,
        type: "group",
        title,
        visibility: "members",
        ...(avatarImage ? { avatarImage } : {}),
        participantIds,
        participants: [{
          id: currentUser.id,
          email: currentUser.email || "",
          username: currentUser.username || "",
          name: formatUserName(currentUser),
        },
        ...selectedParticipants],
      });

      if (!result.ok) {
        logDashboardChatApiFailure("createGroupThread", result);
        setDashboardChatGroupCreateError(form, result.reason || "Could not create group.");
        return null;
      }

      const apiPayload = result.result || {};
      const rawCreatedThread = apiPayload.thread || {};
      const createdThreadCreatedAt = String(rawCreatedThread.createdAt || rawCreatedThread.created_at || new Date().toISOString()).trim();
      const createdThreadId = normalizeDashboardChatThreadId(
        rawCreatedThread.threadId || rawCreatedThread.legacyThreadId || rawCreatedThread.metadata?.legacyThreadId || legacyThreadId,
        legacyThreadId
      );
      const fallbackParticipants = participantIds.map((userId, index) => ({
        userId,
        id: userId,
        participantRole: index === 0 ? "owner" : "member",
        role: index === 0 ? "owner" : "member",
      }));
      const createdThread = {
        ...rawCreatedThread,
        threadId: createdThreadId,
        legacyThreadId: createdThreadId,
        type: rawCreatedThread.type || "group",
        title: rawCreatedThread.title || title,
        visibility: rawCreatedThread.visibility || "members",
        createdAt: createdThreadCreatedAt,
        created_at: rawCreatedThread.created_at || createdThreadCreatedAt,
        participants: Array.isArray(rawCreatedThread.participants) && rawCreatedThread.participants.length
          ? rawCreatedThread.participants
          : fallbackParticipants,
        permissions: rawCreatedThread.permissions || { canManageParticipants: true },
        metadata: {
          ...(rawCreatedThread.metadata || {}),
          legacyThreadId: createdThreadId,
        },
      };
      const payloadThreads = Array.isArray(apiPayload.threads)
        ? apiPayload.threads.filter((thread) => {
            const threadId = normalizeDashboardChatThreadId(
              thread?.threadId || thread?.legacyThreadId || thread?.metadata?.legacyThreadId || "",
              ""
            );
            return threadId !== createdThreadId;
          })
        : [];
      if (dashboardChatThreadSettings?.write) {
        dashboardChatThreadSettings.write(createdThreadId, {
          customTitle: title,
          avatarLabel: createdThread.metadata?.avatarLabel || "",
          avatarUrl: createdThread.metadata?.avatarUrl || "",
          createdAt: createdThreadCreatedAt,
        });
      }
      applyDashboardChatApiPayload(
        {
          ...apiPayload,
          thread: createdThread,
          threads: [createdThread, ...payloadThreads],
        },
        { threadId: createdThreadId }
      );
      setDashboardChatMessageSearchQuery("");
      writeDashboardChatWidgetState({
        isOpen: true,
        selectedThreadId: createdThreadId,
      });
      setDashboardChatGroupCreatorOpen(false);
      form.reset();
      renderDashboardChatWidget();
      focusDashboardChatWidgetComposer();
      showDashboardChatWidgetToast("Group created.", createdThreadId);
      queueDashboardChatThreadSummaryRefresh({ delayMs: 0, render: true });
      if (typeof refreshDashboardChatFromApi === "function") {
        void refreshDashboardChatFromApi({ threadId: createdThreadId, forceNetwork: true });
      }
      return result.result?.thread || null;
    } catch (error) {
      logDashboardChatApiFailure("createGroupThread", {
        ok: false,
        status: 0,
        reason: error?.message || "Could not create group.",
        retryable: true,
      });
      setDashboardChatGroupCreateError(form, error?.message || "Could not create group.");
      return null;
    } finally {
      delete form.dataset.busy;
      form.removeAttribute("aria-busy");
      syncDashboardChatGroupCreateForm(form);
      if (form.isConnected) submitButton?.focus({ preventScroll: true });
    }
  }

  return {
    setDashboardChatAttachmentDraft,
    uploadDashboardChatAttachmentFile,
    createDashboardChatAttachmentIntent,
    createDashboardAdvancedChatThread,
    setDashboardChatGroupCreateError,
    openDashboardChatDirectThread,
    createDashboardCustomGroupThreadFromForm,
  };
}
