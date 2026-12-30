import { requestSupport } from "../../core/staff-support.mjs";

// Only the installed Apple web app can pair. Chrome and Safari tabs must
// neither redirect delivery to themselves nor replace macOS's app icon.
export function macAlertControls(doc, current) {
  const win = doc.defaultView;
  const nav = win.navigator;
  const box = doc.createElement("section");
  if (!/^Mac/i.test(nav.platform) || nav.maxTouchPoints > 1 ||
      !(nav.standalone || win.matchMedia?.("(display-mode: standalone)")?.matches)) {
    box.hidden = true;
    return box;
  }
  const label = doc.createElement("small");
  label.setAttribute("aria-live", "polite");
  const button = doc.createElement("button");
  button.type = "button";
  button.hidden = true;
  box.className = "support-mac-alerts";
  box.append(label, button);

  async function update(action) {
    if (!current()) return;
    button.disabled = true;
    label.textContent = "Checking Mac notifications…";
    try {
      const registration = await nav.serviceWorker?.getRegistration("/");
      const subscription = await registration?.pushManager?.getSubscription();
      if (!current()) return;
      if (win.Notification?.permission !== "granted" || !subscription?.endpoint ||
          !new URL(subscription.endpoint).hostname.endsWith(".push.apple.com")) {
        button.hidden = true;
        label.textContent = "Enable Staff notifications in Settings on this Mac first.";
        return;
      }
      if (action === "enable") await registration.update();
      const hash = await win.crypto.subtle.digest("SHA-256", new TextEncoder().encode(subscription.endpoint));
      const device = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
      const enabled = await requestSupport(win, current, "POST", { macAlerts: action, device });
      if (!current()) return;
      if (typeof enabled !== "boolean" || (action !== "status" && enabled !== (action === "enable"))) throw new Error();
      label.textContent = enabled ? "Support notifications are on for this Mac." : "Use this Mac for support notifications.";
      button.textContent = enabled ? "Disable on this Mac" : "Enable on this Mac";
      button.onclick = () => update(enabled ? "disable" : "enable");
    } catch {
      if (!current()) return;
      label.textContent = "Could not confirm Mac notifications.";
      button.textContent = "Check again";
      button.onclick = () => update("status");
    } finally {
      if (current() && button.textContent) {
        button.hidden = false;
        button.disabled = false;
      }
    }
  }
  void update("status");
  return box;
}
