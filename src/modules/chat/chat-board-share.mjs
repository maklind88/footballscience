// A frame is a local attachment draft. Nothing is uploaded when the user
// chooses Share, changes the conversation, or removes the preview.
export function bindChatBoardSharing({
  documentRef, root, getUser, isStaff, readState, getDraft, setDraft, render, notify, upload, openInbox,
}) {
  const visibleConversation = (threadId) => {
    const state = readState();
    const list = root?.querySelector(".dashboard-chat-widget.is-open [data-dashboard-chat-list]");
    return state.isOpen && state.selectedThreadId === threadId &&
      list?.dataset.dashboardChatActiveThread === threadId && list.getClientRects().length > 0;
  };
  const allowed = (user, id) => user?.id && user.id === id && isStaff(user) &&
    !user.playerOnly && !user.staffIdentityUnknown;

  documentRef.addEventListener("footballscience:open-board-chat", (event) => {
    const { source, userId } = event.detail || {};
    if (source !== "session-tactical-board" || !allowed(getUser(), userId) ||
        readState().isOpen || documentRef.defaultView.innerWidth <= 820 ||
        !documentRef.querySelector("#sessionPlannerWorkspace [data-session-tacticalboard-overlay] [data-session-share-in-chat]") ||
        !root?.querySelector(".dashboard-chat-launcher")) return;
    openInbox();
  });

  documentRef.addEventListener("footballscience:share-in-chat", (event) => {
    const { source, file, title, threadId, userId } = event.detail || {};
    if (source !== "session-tactical-board" || !allowed(getUser(), userId) ||
        !(file instanceof File) || file.type !== "image/png" || !file.size ||
        !readState().compact || !visibleConversation(threadId)) return;
    event.preventDefault();
    if (getDraft(threadId)) {
      notify("Send or remove the current attachment first.", threadId);
      return;
    }
    const preview = URL.createObjectURL(file);
    setDraft({
      status: "review",
      board: { file, preview, userId, threadId, title: String(title || "Tactical board").slice(0, 128) },
      metadata: { fileName: file.name, byteSize: file.size, mimeType: file.type },
    }, threadId);
    render();
    root.querySelector("[data-dashboard-chat-input]")?.focus({ preventScroll: true });
  });

  return async function uploadReviewedBoard(draft, caption) {
    const { threadId, userId, file } = draft.board;
    if (!allowed(getUser(), userId) || !visibleConversation(threadId) || getDraft(threadId) !== draft) return;
    const uploaded = await upload(file, threadId);
    // Upload renders a fresh form. A later edit or a switch during upload
    // must never submit somebody else's draft or the new caption.
    if (!uploaded || !allowed(getUser(), userId) || !visibleConversation(threadId) ||
        getDraft(threadId) !== uploaded) return;
    const input = root.querySelector("[data-dashboard-chat-input]");
    if (input?.value.trim() === caption) input.form?.requestSubmit();
  };
}

export function renderChatBoardPreview(draft, recipient, escapeHtml) {
  const { title, preview } = draft.board;
  const detail = draft.status === "uploading" ? "Uploading…" :
    draft.status === "failed" ? "Upload failed. Send to retry." : `To ${recipient}`;
  return `<div class="dashboard-chat-attachment-draft chat-board-preview" role="group" aria-label="Tactical board preview">
    <img src="${escapeHtml(preview)}" alt="Tactical board snapshot" />
    <span class="dashboard-chat-attachment-draft-copy">
      <strong>${escapeHtml(title)}</strong>
      <small>${escapeHtml(detail)}</small>
    </span>
    <button type="button" data-dashboard-chat-attachment-clear aria-label="Remove attachment">&times;</button>
  </div>`;
}
