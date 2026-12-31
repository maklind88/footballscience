import { isSupportDiagnosis, reportReference, requestSupport, supportIssues } from "./staff-support.mjs";

// Never infer a diagnosis from server text, an unrelated principal or a stale success.
export function diagnoseSaveWarning({ localIssues = [], owner, centralStatus: state = {}, libraryReadDenied,
  libraryStorageUnknown, review, offline, syncError }) {
  if (localIssues.some(item => item.quota)) return "quota";
  if (localIssues.some(item => item.storageUnavailable)) return "storage";
  if (review) return "conflict";
  if (libraryReadDenied) return "denied";
  if (offline) return "offline";
  if (owner && syncError) {
    const code = state.lastError && state.readDiagnosisScope === owner ? state.readDiagnosis
      : !state.lastError && state.lastWriteError && state.writeDiagnosisScope === owner ? state.writeDiagnosis : "";
    if (isSupportDiagnosis(code)) return code;
  }
  return libraryStorageUnknown ? "storage" : "";
}

const guidance = Object.freeze({
  network: "Connection interrupted. Check your network.",
  busy: "The service is temporarily busy.",
  session: "Sign-in is needed. Keep this tab open.",
  denied: "Access denied. Ask your admin to check permissions.",
  conflict: "The team version has changed. Review both versions.",
  quota: "Local storage is full. Keep this tab open.",
  storage: "Local storage is unavailable. Keep this tab open.",
  unverified: "The server response could not be verified.",
  offline: "You’re offline. Reconnect to resume syncing.",
});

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

function describeWarning({ save, sync, offline, waiting, libraryReview, periodReview, review, diagnosis }) {
  if (!save && !sync && !libraryReview && !periodReview) {
    if (waiting) return { waiting: true, title: "Sync pending", detail: "Keep this tab open until your changes sync." };
    return offline ? { title: "Offline", detail: "Keep this tab open until your changes sync." } : null;
  }
  const title = save && sync ? "Saving and sync failed" : save ? "Could not save changes"
    : sync ? "Sync failed" : "Review needed";
  const details = [];
  if (periodReview) details.push("Period has a newer team version.");
  if (libraryReview) details.push("Exercise Library has local changes to review.");
  if (isSupportDiagnosis(diagnosis) && guidance[diagnosis] &&
      !(diagnosis === "conflict" && (libraryReview || periodReview))) details.push(guidance[diagnosis]);
  if ((save || sync || periodReview || !review) && !["quota", "storage", "session"].includes(diagnosis)) {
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
      // Freeze the optional code alongside the request ID, including after a lost reply.
      if (!notice.requestId) {
        notice.requestId = win.crypto.randomUUID();
        notice.sentDiagnosis = notice.diagnosis;
      }
      const report = await requestSupport(win, current, "POST", {
        requestId: notice.requestId, issues: notice.issues,
        ...(isSupportDiagnosis(notice.sentDiagnosis) ? { diagnosis: notice.sentDiagnosis } : {}),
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
    if (previous.diagnosis !== options.diagnosis) {
      previous.diagnosis = options.diagnosis;
      previous.detail.textContent = message.detail;
    }
    return;
  }
  const notice = { owner, issues, saveKeys, diagnosis: options.diagnosis, dismissed: Boolean(noNewIssue && previous.dismissed) };
  notices.set(warning, notice);
  mountWarning(warning, notice, message, options);
}

function mountWarning(warning, notice, message, { libraryReview, review, toggle }) {
  const doc = warning.ownerDocument;
  const title = doc.createElement("strong");
  title.textContent = message.title;
  const icon = toggle?.querySelector("svg");
  const { waiting } = message;
  warning.setAttribute("role", waiting ? "status" : "alert");
  if (icon && !waiting) title.prepend(icon.cloneNode(true));
  const detail = doc.createElement("p");
  notice.detail = detail;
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
  if (!waiting) addReportAction(warning, actions, feedback, notice);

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
