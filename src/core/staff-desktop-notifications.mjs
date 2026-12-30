import { detectInstallAppEnvironment } from "./install-app-controller.mjs";

function enabledHere(status) {
  return status.ok === true && status.supported === true &&
    status.permission === "granted" && status.registeredHere === true;
}

function macSenderHint(win, diagnostic = false) {
  const { isMac, isChromiumLike, isStandalone } = detectInstallAppEnvironment(win);
  if (!isMac) return "";
  if (isStandalone && !isChromiumLike) {
    return "Look for the app’s name and icon in System Settings → Notifications. Check Focus if banners are hidden.";
  }
  return "For a separate Mac sender, open footballscience.xyz in Safari and choose File → Add to Dock. Enable notifications in that app under Account → Desktop notifications."
    + (diagnostic ? " Check System Settings → Notifications and Focus." : "");
}

function displayHint(win) {
  return macSenderHint(win, true) || "No banner? Check Focus or Do Not Disturb and allow banners for this browser in system settings.";
}

function canTestClosed(win) {
  const env = detectInstallAppEnvironment(win);
  return env.isMac && env.isStandalone && !env.isChromiumLike;
}

// Only a successful interactive sign-in starts this check. Session hydration,
// opening a workspace and token renewal can all re-announce the same user.
function bindSignInPrompt({ win, documentRef, push, getStaffUserId, open }) {
  let pending = null;
  function cancel() {
    if (pending) win.clearTimeout(pending.timer);
    pending = null;
  }

  function busy() {
    return documentRef.hidden || documentRef.querySelector(
      'dialog[open], #dashboardModalRoot:not([hidden]), #profileMenu:not([hidden])'
    );
  }

  function schedule(job, delay) {
    job.timer = win.setTimeout(async () => {
      const current = () => pending === job && getStaffUserId() === job.user;
      if (!current()) return;
      if (busy()) return schedule(job, 600);
      const status = await push.status({ force: true }).catch(() => ({ ok: false }));
      if (!current()) return;
      if (enabledHere(status)) return cancel();
      const blocked = status.permission === "denied";
      // Chat can renew an existing subscription during sign-in. Give it a
      // chance to finish before asking someone with a granted permission.
      const renewing = status.permission === "granted" && status.subscribed;
      if (!blocked && !job.retried && (renewing || !status.ok)) {
        job.retried = true;
        return schedule(job, 1500);
      }
      const canEnable = status.ok && status.supported && status.serverConfigured;
      if (!blocked && !canEnable && !status.hint) return cancel();
      if (busy()) return schedule(job, 600);
      cancel();
      open(job.user, status);
    }, delay);
  }

  win.addEventListener("platform:interactive-sign-in", event => {
    const user = event.detail?.userId;
    if (!user || user !== getStaffUserId()) return;
    cancel();
    pending = { user };
    schedule(pending, 650);
  });
  win.addEventListener("platform:user-change", () => {
    if (pending && pending.user !== getStaffUserId()) cancel();
  });
  return cancel;
}

function createPanel(doc) {
  const panel = doc.createElement("dialog");
  panel.className = "staff-desktop-notifications";
  panel.setAttribute("aria-labelledby", "staffDesktopNotificationsTitle");
  panel.setAttribute("aria-describedby", "staffDesktopNotificationsStatus");
  panel.innerHTML = `
    <header>
      <span class="staff-notification-bell">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18.5 9a6.5 6.5 0 0 0-13 0c0 5-2 5-2 7a1 1 0 0 0 1 1h15a1 1 0 0 0 1-1c0-2-2-2-2-7ZM10 20a2.4 2.4 0 0 0 4 0"/></svg>
      </span>
      <h2 id="staffDesktopNotificationsTitle">Desktop notifications</h2>
      <button type="button" data-dismiss aria-label="Close" autofocus>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <p id="staffDesktopNotificationsStatus" role="status" aria-live="polite" data-staff-notification-status></p>
    <p data-staff-hint hidden></p>
    <div class="staff-notification-settings" hidden>
      <div data-staff-feedback-row hidden>
        <button type="button" data-staff-notification-action="feedback" aria-pressed="false" aria-label="Player feedback">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-6 3v-3a2 2 0 0 1-1-2V6a2 2 0 0 1 2-2ZM7 9h10M7 13h6"/></svg>
          <span>Player feedback</span>
          <span class="staff-notification-switch" aria-hidden="true"></span>
        </button>
      </div>
      <button type="button" data-staff-notification-action="reminders" aria-pressed="false" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="17" rx="3"/><path d="M7 2v4m10-4v4M3 10h18m-13 5 3 3 5-5"/></svg>
        <span>Reminders &amp; updates</span>
        <span class="staff-notification-switch" aria-hidden="true"></span>
      </button>
      <button type="button" data-staff-notification-action="test" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 18-7-7 18-3-8-8-3Zm8 3L21 3"/></svg>
        <span>Send a test</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
      </button>
      <button type="button" data-staff-notification-action="delayed" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>
        <span>Test in 20 seconds</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
      </button>
      <button type="button" data-staff-notification-action="display" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="14" rx="2"/><path d="M8 21h8m-4-3v3"/></svg>
        <span>Test display only</span>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
      </button>
    </div>
    <footer>
      <button type="button" data-staff-notification-action="disable" hidden>Turn off on this device</button>
      <button type="button" data-dismiss hidden>Not now</button>
      <button type="button" class="is-primary" data-staff-notification-action="enable" hidden>Enable on this device</button>
      <button type="button" class="is-primary" data-staff-notification-action="check" hidden>Check again</button>
    </footer>`;
  doc.body.append(panel);
  return panel;
}

export function bindStaffDesktopNotifications({
  documentRef, win, push, getStaffUserId, closeAccountMenu, getChatLevel, getTeamId = () => "",
}) {
  const entry = documentRef.getElementById("staffDesktopNotificationsButton");
  if (!entry) return;

  let dialog = null;
  let openedFor = "";
  let operation = 0;
  let feedback = null;
  let reminders = null;
  let lastCheck = null;
  let fromSignIn = false;
  const find = selector => dialog.querySelector(selector);

  function syncAccount() {
    const staffUserId = getStaffUserId();
    entry.hidden = !staffUserId;
    if (dialog?.open && openedFor !== staffUserId) dialog.close();
  }

  function open(user, initialStatus) {
    if (dialog?.open || !user || user !== getStaffUserId()) return;
    fromSignIn = Boolean(initialStatus);
    openedFor = user;
    feedback = null;
    reminders = null;
    lastCheck = null;
    dialog = createPanel(documentRef);
    const panel = dialog;
    panel.addEventListener("click", event => {
      const button = event.target.closest("button");
      if (button?.hasAttribute("data-dismiss")) return panel.close();
      const action = button?.dataset.staffNotificationAction;
      if (action && !button.disabled && panel.open && openedFor === getStaffUserId()) void run(action, button);
    });
    panel.addEventListener("close", () => {
      panel.remove();
      if (dialog !== panel) return;
      operation++;
      dialog = null;
      openedFor = "";
      feedback = null;
      if (!fromSignIn && user === getStaffUserId()) documentRef.getElementById("profileMenuButton")?.focus();
    }, { once: true });
    if (!fromSignIn) closeAccountMenu();
    if (initialStatus) render(initialStatus);
    panel.showModal();
    if (!initialStatus) void run();
  }

  function render(status, { message, failed, feedbackUnavailable, remindersUnavailable, diagnostic } = {}) {
    lastCheck = { status, feedbackUnavailable, remindersUnavailable };
    const blocked = status.permission === "denied";
    const unsupported = status.supported === false;
    const verified = status.ok === true && status.supported === true && !blocked;
    const enabled = enabledHere(status);
    const serviceAvailable = verified && status.serverConfigured === true;
    const enable = serviceAvailable && !enabled;
    const retry = blocked || (!unsupported && (!serviceAvailable || feedbackUnavailable || remindersUnavailable));
    const detail = blocked ? "Notifications are blocked for this site. Allow them in your browser settings."
      : unsupported ? status.hint || "Desktop notifications are unavailable in this browser."
      : !verified ? "This device could not be checked. Try again."
      : !serviceAvailable ? "The notification service is unavailable."
      : message || (enabled && getChatLevel() === "muted" ? "Enabled on this device. Chat is muted in Chat settings."
        : enabled ? "Enabled on this device."
        : fromSignIn ? "Get notifications on this device?"
        : "Turn on system notifications for this device?");
    dialog.dataset.state = !serviceAvailable || failed || feedbackUnavailable || remindersUnavailable ? "attention" : enabled ? "enabled" : "off";
    find("[data-staff-notification-status]").textContent = detail
      + (feedbackUnavailable ? " Player feedback settings could not be checked." : "")
      + (remindersUnavailable ? " Reminder settings could not be checked." : "");
    const hint = find("[data-staff-hint]");
    hint.textContent = blocked ? "Choose Allow under Notifications, then check again."
      : diagnostic && enabled ? diagnostic
      : enable ? status.hint || (getChatLevel() === "muted"
        ? "Chat will stay muted. You can choose player feedback separately."
        : "Stay up to date with your team, even in another tab.")
      : enabled ? macSenderHint(win) : "";
    hint.hidden = !hint.textContent;
    const visible = {
      enable, test: serviceAvailable && enabled, disable: enabled,
      delayed: serviceAvailable && enabled && status.delayedDeviceTest && canTestClosed(win),
      display: enabled,
      check: retry, feedback: enabled && Boolean(feedback),
      reminders: enabled && Boolean(reminders),
    };
    for (const button of dialog.querySelectorAll("[data-staff-notification-action]")) {
      button.disabled = button.hidden = !visible[button.dataset.staffNotificationAction];
    }
    find(".staff-notification-settings").hidden = !visible.test && !visible.feedback && !visible.display && !visible.reminders;
    find('[data-staff-notification-action="reminders"]').setAttribute("aria-pressed", String(reminders?.enabled === true));
    find("[data-staff-feedback-row]").hidden = !visible.feedback;
    find('[data-staff-notification-action="feedback"]').setAttribute("aria-pressed", String(feedback?.enabled === true));
    find("footer [data-dismiss]").hidden = !fromSignIn || enabled;
    find("footer").hidden = !enable && !enabled && !retry && !fromSignIn;
  }

  async function run(action = "check", trigger = null) {
    const current = ++operation;
    const user = openedFor;
    const stillOpen = () => operation === current && dialog?.open && getStaffUserId() === user && Boolean(user);
    for (const button of dialog.querySelectorAll("[data-staff-notification-action]")) button.disabled = true;
    find("[data-staff-notification-status]").textContent = action === "test"
      ? "Sending a test and waiting for this browser…" : "Checking this device…";
    let message = "";
    let failed = false;
    let delivery;
    try {
      const result = action === "enable" ? await push.subscribe(getChatLevel())
        : action === "test" ? await push.sendDeviceTest()
        : action === "delayed" ? await push.scheduleDeviceTest()
        : action === "display" ? await push.testLocalDisplay()
        : action === "reminders" && reminders?.teamId === getTeamId()
          ? await push.staffReminders(reminders.deviceId, reminders.teamId, !reminders.enabled)
        : action === "disable" ? await push.disableThisDevice()
        : action === "feedback" && feedback ? await push.setStaffFeedback(feedback.deviceId, !feedback.enabled) : null;
      failed = result?.ok === false;
      if (failed) message = result.reason || "This device could not be updated.";
      if ((action === "test" || action === "display" || action === "delayed") && result?.ok) {
        message = result.message;
        delivery = result.delivery;
        failed = action === "test" && delivery !== "accepted";
      }
    } catch (error) {
      failed = true;
      message = error?.message || "Desktop notifications could not be updated.";
    }
    if (!stillOpen()) return;
    let diagnostic = "";
    if (action === "test" || action === "display" || action === "delayed") {
      diagnostic = action === "delayed" && !failed
        ? "Save any open work first. You can now quit the app with ⌘Q and check Notification Center."
        : failed && action === "test"
        ? "Try a local display test to check banners without sending another push."
          : displayHint(win);
      // Neither test changes preferences. A second round trip can mask the
      // receipt and would make the local-only display test depend on a server.
      if (lastCheck && (action !== "test" || delivery)) {
        render(lastCheck.status, { ...lastCheck, message, failed, diagnostic });
        if (trigger && !dialog.contains(documentRef.activeElement)) {
          (trigger.hidden ? find('[data-staff-notification-action="test"]') : trigger).focus();
        }
        return;
      }
    }
    const status = await push.status({ force: true }).catch(() => ({ ok: false }));
    if (!stillOpen()) return;
    async function preference(read) {
      try {
        const value = await read();
        return typeof value?.enabled === "boolean" ? { deviceId: status.deviceId, enabled: value.enabled } : undefined;
      } catch (error) {
        return error?.status === 403 ? null : undefined;
      }
    }
    const ready = enabledHere(status) && status.deviceId;
    const teamId = ready && status.staffReminders && getTeamId();
    const [feedbackState, reminderState] = await Promise.all([
      ready ? preference(() => push.getStaffFeedback(status.deviceId)) : null,
      teamId ? preference(() => push.staffReminders(status.deviceId, teamId)) : null,
    ]);
    if (!stillOpen()) return;
    feedback = feedbackState;
    reminders = reminderState && getTeamId() === teamId ? { ...reminderState, teamId } : null;
    render(status, { message, failed, diagnostic, feedbackUnavailable: feedbackState === undefined,
      remindersUnavailable: reminderState === undefined || Boolean(teamId && getTeamId() !== teamId) });
    if (trigger && !dialog.contains(documentRef.activeElement)) {
      (trigger.hidden ? find("header button") : trigger).focus();
    }
  }

  const cancelPrompt = bindSignInPrompt({ win, documentRef, push, getStaffUserId, open });
  entry.addEventListener("click", () => {
    cancelPrompt();
    open(getStaffUserId());
  });
  win.addEventListener("platform:user-change", syncAccount);
  syncAccount();
}
