import { reportReference, requestSupport, supportIssues } from "./staff-support.mjs";

// Keep diagnostics and manual backup tools private. Save failures still need
// to reach the person doing the work, even with the profile menu closed.
export function renderStorageAccess(ui, allowed) {
  const blocked = !allowed;
  for (const control of [ui.dataSafetyHealthButton, ui.profileStorageButton]) {
    if (!control) continue;
    if (control.hidden !== blocked) control.hidden = blocked;
    if (control.disabled !== blocked) control.disabled = blocked;
  }
  for (const item of [ui.dataSafetyImportButton, ui.dataSafetyImportInput, ui.dataSafetyExportButton]) {
    if (item && item.disabled !== blocked) item.disabled = blocked;
  }
  if (blocked) {
    if (ui.profileStorageButton?.getAttribute("aria-expanded") === "true") ui.profileStorageButton.setAttribute("aria-expanded", "false");
    if (ui.profileBackupOptions && !ui.profileBackupOptions.hidden) ui.profileBackupOptions.hidden = true;
    if (ui.dataSafetyImportInput?.value) ui.dataSafetyImportInput.value = "";
  }
}

// Dismissal belongs to this window and access scope. It is never a save receipt.
const notices = new WeakMap();

function describeWarning({ save, sync, offline, libraryReview, periodReview, review }) {
  if (!save && !sync && !libraryReview && !periodReview) {
    return offline ? { title: "Offline", detail: "Keep this tab open until your changes sync." } : null;
  }
  const title = save && sync ? "Saving and sync failed" : save ? "Could not save changes"
    : sync ? "Sync failed" : "Review needed";
  const details = [];
  if (periodReview) details.push("Period has a newer team version.");
  if (libraryReview) details.push("Exercise Library has local changes to review.");
  if (save || sync || periodReview || !review) {
    if (save) details.push("Keep this tab open until saving works again.");
    else if (sync) details.push("Keep this tab open until sync resumes.");
    else details.push("Keep this tab open.");
  }
  return { title, detail: details.join(" ") };
}

function addButton(parent, label, action) {
  const button = parent.ownerDocument.createElement("button");
  button.type = "button";
  button.textContent = label;
  button.onclick = action;
  parent.append(button);
  return button;
}

function addReportAction(warning, actions, feedback, notice) {
  const win = actions.ownerDocument.defaultView;
  const current = () => notices.get(warning) === notice &&
    notice.owner === win.footballScienceCentralState?.getReadScope?.();
  const send = addButton(actions, "Send to support", async () => {
    if (!current() || send.disabled) return;
    send.disabled = true;
    send.textContent = "Sending…";
    feedback.textContent = "";
    try {
      notice.requestId ||= win.crypto.randomUUID();
      const report = await requestSupport(win, current, "POST", {
        requestId: notice.requestId, issues: notice.issues,
      });
      if (!current()) return;
      send.textContent = "Sent to support";
      feedback.textContent = "Report " + reportReference(report.id) + " delivered to your platform admin.";
    } catch {
      if (!current()) return;
      send.disabled = false;
      send.textContent = "Send to support";
      feedback.textContent = win.navigator.onLine === false
        ? "You're offline. Reconnect and try again."
        : "Delivery not confirmed. Try again.";
    }
  });
  send.title = "Send the issue type to your platform admin. Your work stays private.";
}

export function renderSaveWarning(warning, options) {
  if (!warning) return;
  const { toggle, owner, saveKeys = [], libraryReview, review } = options;
  const previous = notices.get(warning);
  const message = describeWarning(options);
  if (!message) {
    if (!previous) return;
    notices.delete(warning);
    warning.hidden = true;
    warning.replaceChildren();
    warning.onkeydown = null;
    if (toggle) {
      toggle.hidden = true;
      toggle.onclick = null;
      toggle.removeAttribute("title");
    }
    return;
  }

  // Only generic categories are shown or sent. Raw errors, URLs, account
  // identifiers, module keys and drafts must never enter the support report.
  const issues = Object.keys(supportIssues).filter(key => options[key]);
  const canReview = Boolean(libraryReview && review);
  const noNewIssue = previous && previous.owner === owner && issues.every(key => previous.issues.includes(key)) &&
    saveKeys.every(key => previous.saveKeys.includes(key));
  if (noNewIssue && issues.length === previous.issues.length && saveKeys.length === previous.saveKeys.length &&
      canReview === Boolean(previous.reviewButton)) {
    if (canReview) previous.reviewButton.onclick = review;
    return;
  }
  const notice = { owner, issues, saveKeys, dismissed: Boolean(noNewIssue && previous.dismissed) };
  notices.set(warning, notice);
  mountWarning(warning, notice, message, options);
}

function mountWarning(warning, notice, message, { libraryReview, review, toggle }) {
  const doc = warning.ownerDocument;
  const title = doc.createElement("strong");
  title.textContent = message.title;
  const icon = toggle?.querySelector("svg");
  if (icon) title.prepend(icon.cloneNode(true));
  const detail = doc.createElement("p");
  detail.textContent = message.detail;
  const actions = doc.createElement("div");
  const feedback = doc.createElement("div");
  feedback.className = "save-warning-feedback";
  warning.replaceChildren(title, detail, actions, feedback);

  if (libraryReview && review) {
    notice.reviewButton = addButton(actions, "Review changes", review);
    notice.reviewButton.setAttribute("aria-haspopup", "dialog");
  }
  feedback.setAttribute("role", "status");
  addReportAction(warning, actions, feedback, notice);

  const show = dismissed => {
    if (notices.get(warning) !== notice) return;
    notice.dismissed = dismissed;
    warning.hidden = dismissed;
    if (toggle) toggle.hidden = !dismissed;
  };
  const dismiss = () => {
    const returnFocus = warning.contains(doc.activeElement);
    show(true);
    if (returnFocus) toggle?.focus({ preventScroll: true });
  };
  const close = addButton(warning, "×", dismiss);
  close.className = "save-warning-close";
  close.title = "Dismiss warning";
  close.setAttribute("aria-label", "Dismiss warning");
  warning.onkeydown = event => {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    dismiss();
  };
  if (toggle) {
    toggle.title = message.title + " · Show details";
    toggle.onclick = () => {
      show(false);
      close.focus({ preventScroll: true });
    };
  }
  show(notice.dismissed);
}
