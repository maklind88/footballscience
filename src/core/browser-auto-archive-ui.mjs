import { readAutoArchive, setAutoArchive, preferenceChanged } from "./browser-auto-archive-policy.mjs";
import { storageIcon } from "./storage-health-view.mjs";

export function mountAutoArchive({ win, scope, current, host }) {
  const doc = win.document;
  const description = doc.createElement("p"), toggle = doc.createElement("button"), status = doc.createElement("p");
  const title = doc.createElement("h3"), badge = doc.createElement("span"), hint = doc.createElement("p");
  title.append(storageIcon(doc, "archive"), "Automatic archiving", badge);
  const details = doc.createElement("details"), summary = doc.createElement("summary");
  summary.textContent = "How it works";
  details.append(summary, description, status);
  toggle.type = "button";
  hint.setAttribute("aria-live", "polite");
  description.textContent = "Automatic archiving applies to this account and team in this browser. " +
    "It verifies and compacts new backups after 7 days while the app is open and idle. " +
    "Current, protected and unsupported copies stay in their original format. No versions are deleted.";
  host.append(title, toggle, hint, details);
  let enabled = false;
  function show(setting) {
    if (!current()) return;
    enabled = !!setting?.enabled;
    badge.textContent = setting?.failed ? "Paused" : enabled ? "On" : "Off";
    badge.dataset.enabled = String(enabled);
    toggle.textContent = enabled ? "Pause" : "Enable";
    toggle.setAttribute("aria-label", toggle.textContent + " automatic archiving");
    toggle.disabled = false;
    hint.classList.toggle("storage-error", !!setting?.failed);
    status.textContent = "";
    if (setting?.failed) hint.textContent = "Paused after a storage or verification error. Test exact recovery before enabling again.";
    else if (!enabled) hint.textContent = "Compact future backups after 7 days. Keep every version.";
    else {
      hint.textContent = setting.status === "deferred" ? "Waiting for safe access. Will retry automatically."
        : "Backups older than 7 days · " + setting.converted + " archived and verified";
      const since = new Date(setting.since).toLocaleString("en-GB");
      const checked = setting.checkedAt ? " Last checked " + new Date(setting.checkedAt).toLocaleString("en-GB") + "." : "";
      status.textContent = "On since " + since + "." + checked;
    }
  }
  async function refresh() {
    try { show(await readAutoArchive(win, scope)); }
    catch { if (current()) { toggle.hidden = true; badge.textContent = ""; hint.textContent = "Automatic archiving unavailable in this browser."; } }
  }
  toggle.disabled = true;
  toggle.addEventListener("click", async () => {
    if (!current()) return;
    toggle.disabled = true;
    try { show(await setAutoArchive({ win, scope, current, enabled: !enabled })); }
    catch {
      if (current()) { toggle.disabled = false; hint.textContent = "Could not confirm this setting. Reopen Storage health."; }
    }
  });
  const onStorage = event => { if (event.key?.startsWith("football-data-safety-auto-archive-v1:")) void refresh(); };
  win.addEventListener(preferenceChanged, refresh);
  win.addEventListener("storage", onStorage);
  void refresh();
  return () => {
    win.removeEventListener(preferenceChanged, refresh);
    win.removeEventListener("storage", onStorage);
  };
}
