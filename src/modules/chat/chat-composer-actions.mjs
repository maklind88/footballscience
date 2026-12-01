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
