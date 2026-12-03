export function bindStaffDesktopNotifications({
  documentRef, win, push, getStaffUserId, closeAccountMenu, getChatLevel,
}) {
  const entry = documentRef.getElementById("staffDesktopNotificationsButton");
  if (!entry) return;

  let dialog = null;
  let openedFor = "";
  let operation = 0;
  let feedback = null;

  function syncAccount() {
    const staffUserId = getStaffUserId();
    entry.hidden = !staffUserId;
    if (dialog?.open && openedFor !== staffUserId) dialog.close();
  }

  function createDialog() {
    const panel = documentRef.createElement("dialog");
    panel.className = "staff-desktop-notifications";
    panel.setAttribute("aria-labelledby", "staffDesktopNotificationsTitle");
    panel.innerHTML = `
      <header>
        <h2 id="staffDesktopNotificationsTitle">Desktop notifications</h2>
        <form method="dialog"><button type="submit" autofocus>Close</button></form>
      </header>
      <p role="status" aria-live="polite" data-staff-notification-status></p>
      <div class="staff-desktop-notification-actions">
        <button type="button" data-staff-notification-action="enable">Enable on this device</button>
        <button type="button" data-staff-notification-action="test" hidden>Send a test</button>
        <button type="button" data-staff-notification-action="disable" hidden>Turn off on this device</button>
        <button type="button" data-staff-notification-action="check" hidden>Check again</button>
      </div>
      <p data-staff-feedback-row hidden><button type="button" data-staff-notification-action="feedback" aria-pressed="false">Player feedback</button></p>`;
    panel.addEventListener("click", event => {
      const button = event.target.closest("[data-staff-notification-action]");
      const action = button?.dataset.staffNotificationAction;
      if (!action || openedFor !== getStaffUserId()) return;
      void run(action, button);
    });
    panel.addEventListener("close", () => {
      operation++;
      openedFor = "";
      documentRef.getElementById("profileMenuButton")?.focus();
    });
    documentRef.body.append(panel);
    return panel;
  }

  function render(status, { message, feedbackUnavailable }) {
    const blocked = status.permission === "denied";
    const unsupported = status.supported === false;
    const verified = status.ok === true && status.supported === true && !blocked;
    const enabled = verified && status.permission === "granted" && status.registeredHere === true;
    const serviceAvailable = verified && status.serverConfigured === true;
    const needsRetry = !blocked && !unsupported && (!verified || feedbackUnavailable);
    const detail = blocked ? "Notifications are blocked for this site. Allow them in your browser settings."
      : unsupported ? status.hint || "Desktop notifications are unavailable in this browser."
      : !verified ? "This device could not be checked. Try again."
      : !serviceAvailable ? "The notification service is unavailable."
      : message || (enabled && getChatLevel() === "muted" ? "Enabled on this device. Chat is muted in Chat settings."
        : enabled ? "Enabled on this device."
        : status.hint || "Turn on system notifications for this browser or installed desktop app.");
    dialog.querySelector("[data-staff-notification-status]").textContent = feedbackUnavailable
      ? `${detail} Player feedback settings could not be checked.` : detail;
    const visibleActions = {
      enable: serviceAvailable && !enabled,
      test: serviceAvailable && enabled,
      disable: enabled,
      check: needsRetry,
    };
    for (const button of dialog.querySelectorAll(".staff-desktop-notification-actions button")) {
      button.hidden = !visibleActions[button.dataset.staffNotificationAction];
      button.disabled = button.hidden;
    }
    const feedbackRow = dialog.querySelector("[data-staff-feedback-row]");
    feedbackRow.hidden = !enabled || !feedback;
    const feedbackButton = feedbackRow.querySelector("button");
    feedbackButton.disabled = feedbackRow.hidden;
    feedbackButton.setAttribute("aria-pressed", feedback?.enabled === true ? "true" : "false");
  }

  async function run(action = "check", trigger = null) {
    const current = ++operation;
    const user = openedFor;
    const stillOpen = () => operation === current && dialog.open && getStaffUserId() === user && Boolean(user);
    for (const button of dialog.querySelectorAll("[data-staff-notification-action]")) button.disabled = true;
    dialog.querySelector("[data-staff-notification-status]").textContent = action === "test" ? "Sending test…" : "Checking this device…";
    let message = "";
    try {
      const result = action === "enable" ? await push.subscribe(getChatLevel())
        : action === "test" ? await push.sendDeviceTest()
        : action === "disable" ? await push.disableThisDevice()
        : action === "feedback" && feedback ? await push.setStaffFeedback(feedback.deviceId, !feedback.enabled) : null;
      if (result?.ok === false) message = result.reason || "This device could not be updated.";
      if (action === "test" && result?.ok) message = "Test sent to this device. Check your system notifications.";
    } catch (error) {
      message = error?.message || "Desktop notifications could not be updated.";
    }
    if (!stillOpen()) return;
    const status = await push.status({ force: true }).catch(() => ({ ok: false }));
    if (!stillOpen()) return;
    let preference = null;
    let feedbackUnavailable = false;
    if (status.ok === true && status.permission === "granted" && status.deviceId) {
      try {
        preference = await push.getStaffFeedback(status.deviceId);
        feedbackUnavailable = typeof preference?.enabled !== "boolean";
      } catch (error) {
        feedbackUnavailable = error?.status !== 403;
      }
    }
    if (!stillOpen()) return;
    feedback = typeof preference?.enabled === "boolean" ? { deviceId: status.deviceId, enabled: preference.enabled } : null;
    render(status, { message, feedbackUnavailable });
    if (trigger && !dialog.contains(documentRef.activeElement)) {
      (trigger.hidden ? dialog.querySelector("header button") : trigger).focus();
    }
  }

  entry.addEventListener("click", () => {
    const user = getStaffUserId();
    if (!user) return;
    dialog ||= createDialog();
    openedFor = user;
    if (!dialog.open) dialog.showModal();
    closeAccountMenu();
    void run();
  });
  win.addEventListener("platform:user-change", syncAccount);
  syncAccount();
}
