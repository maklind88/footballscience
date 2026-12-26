import { storageOutlook } from "./storage-forecast-store.mjs";
import { renderStorageForecast, showStorageWarning } from "./storage-forecast-ui.mjs";

async function measure(win) {
  let timeout;
  try {
    const time = Date.now();
    const estimate = await Promise.race([
      win.navigator.storage?.estimate?.(),
      new Promise(resolve => { timeout = win.setTimeout(resolve, 1500); }),
    ]);
    return { time, usage: estimate?.usage, quota: estimate?.quota };
  } catch { return null; }
  finally { win.clearTimeout(timeout); }
}

function update(doc, result, review) {
  // A failed read cannot clear the last confirmed warning.
  if (result.level !== "unknown") showStorageWarning(doc, result, review);
}

export async function inspectForecast({ host, report, indexedDB, current, review }) {
  const result = await storageOutlook({ indexedDB, current: {
    time: Date.now(), usage: report.originUsageBytes, quota: report.originQuotaBytes,
  } });
  if (!current() || !host.isConnected) return;
  renderStorageForecast(host, result);
  if (review) update(host.ownerDocument, result, review);
}

export function monitorStorage({ win, getScope, review }) {
  const doc = win.document;
  let running = false, last = null, lastCheck = 0;
  const visible = () => !doc.hidden && !doc.querySelector("dialog[data-storage-health][open]");
  async function check() {
    const scope = getScope();
    if (scope !== last) {
      last = scope;
      lastCheck = 0;
      showStorageWarning(doc, null, review);
    }
    if (running || !scope || !visible() || (lastCheck && Date.now() - lastCheck < 60000)) return;
    running = true;
    try {
      const current = await measure(win);
      const valid = () => scope === getScope() && visible();
      if (!valid()) return;
      let indexedDB;
      try { indexedDB = win.indexedDB; } catch { /* still show current pressure */ }
      const result = await storageOutlook({ indexedDB, current, record: valid });
      if (valid()) {
        update(doc, result, review);
        lastCheck = Date.now();
      }
    } finally {
      running = false;
      if (scope !== last && last) refresh();
    }
  }
  const refresh = () => { void check().catch(() => {}); };
  doc.addEventListener("visibilitychange", refresh);
  win.addEventListener("platform:user-change", refresh);
  win.addEventListener("pageshow", refresh);
  win.setInterval(refresh, 5 * 60000);
  refresh();
}
