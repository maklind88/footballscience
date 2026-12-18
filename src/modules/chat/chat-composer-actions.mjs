export function resizeDashboardChatComposer(input) {
  if (!input) return;
  input.style.height = "auto";
  // The placeholder wraps at zero width as the widget opens. Only size actual drafts.
  const height = input.value ? input.scrollHeight || 0 : 0;
  input.style.height = `${Math.min(Math.max(height, 41), 136)}px`;
  input.style.overflowY = height > 136 ? "auto" : "hidden";
}

export function syncDashboardChatComposerAction(input) {
  const form = input?.form;
  const send = form?.querySelector('button[type="submit"]');
  if (!send) return;

  const record = form.querySelector("[data-dashboard-chat-record-voice]");
  const attachmentReady = form.hasAttribute("data-dashboard-chat-attachment-ready");
  const attachmentPending = form.hasAttribute("data-dashboard-chat-attachment-draft") && !attachmentReady;
  const canSend = Boolean(input.value.trim()) || attachmentReady;
  const sending = form.hasAttribute("data-dashboard-chat-sending");

  if (record) record.hidden = canSend || attachmentPending || sending;
  send.hidden = Boolean(record && !record.hidden);
  send.disabled = !canSend || attachmentPending || sending;
}
