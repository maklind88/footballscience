import { readAutoArchive, setAutoArchive, preferenceChanged } from "./browser-auto-archive-policy.mjs";

export function mountAutoArchive({ win, scope, current, host }) {
  const doc = win.document;
  const description = doc.createElement("p"), toggle = doc.createElement("button"), status = doc.createElement("p");
  toggle.type = "button";
  status.setAttribute("aria-live", "polite");
  description.textContent = "Automatic archiving applies to this account and team in this browser. " +
    "It verifies and compacts new backups after 7 days while the app is open and idle. " +
    "Current, protected and unsupported copies stay in their original format. No versions are deleted.";
  host.append(description, toggle, status);
  let enabled = false;
  function show(setting) {
    if (!current()) return;
    enabled = !!setting?.enabled;
    toggle.textContent = enabled ? "Pause automatic archiving" : "Enable automatic archiving";
    toggle.disabled = false;
    if (setting?.failed) status.textContent = "Paused after a storage or verification error. Test exact recovery before enabling again.";
    else if (!enabled) status.textContent = "Off. Enabling applies only to backups made from now on.";
    else {
      const since = new Date(setting.since).toLocaleString("en-GB");
      const checked = setting.checkedAt ? " Last checked " + new Date(setting.checkedAt).toLocaleString("en-GB") + "." : "";
      status.textContent = "On since " + since + ". " + setting.converted + " archived and verified." + checked +
        (setting.status === "deferred" ? " Waiting for safe access. Will retry automatically." : "");
    }
  }
  async function refresh() {
    try { show(await readAutoArchive(win, scope)); }
    catch { if (current()) { toggle.hidden = true; status.textContent = "Automatic archiving unavailable in this browser."; } }
  }
  toggle.disabled = true;
  toggle.addEventListener("click", async () => {
    if (!current()) return;
    toggle.disabled = true;
    try { show(await setAutoArchive({ win, scope, current, enabled: !enabled })); }
    catch {
      if (current()) { toggle.disabled = false; status.textContent = "Could not confirm this setting. Reopen Storage health."; }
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
