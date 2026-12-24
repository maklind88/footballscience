const key = "football-medical-team-v1";
const schema = "availability-v1";

export async function homeMedicalDay(win, read, scope, isCurrent) {
  try {
    const home = () => {
      const workspace = new URL(win.location.href).searchParams.get("workspace");
      const active = win.document.body?.dataset.activeWorkspace;
      return (workspace || active) === "home" && (!active || active === "home");
    };
    const eligible = () => {
      if (!scope || !isCurrent() || !home() || read(key) !== null || read("football-data-safety-v1:medical-recovery")) return false;
      const manifest = JSON.parse(read("football-data-safety-v1") ?? '{"entries":{}}');
      if (!manifest?.entries || typeof manifest.entries !== "object" || Array.isArray(manifest.entries)) return false;
      const entry = manifest.entries[key];
      if (Object.hasOwn(manifest.entries, key) && (!entry || typeof entry !== "object" || Array.isArray(entry))) return false;
      return !(entry?.pendingCentralSync || entry?.localWritePrepared || entry?.deletedAt ||
        (entry?.principalScope && entry.principalScope !== scope) ||
        (manifest.lastError && manifest.lastKey === key) || manifest.localSaveIssues?.some(row => row.key === key));
    };
    if (!eligible() || !win.indexedDB?.databases) return "";
    const databases = await win.indexedDB.databases();
    if (databases.some(db => db.name === "football-science-medical-drafts-v1") || !eligible()) return "";
    const now = new Date();
    return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, "0"), String(now.getDate()).padStart(2, "0")].join("-");
  } catch { return ""; } // Uncertain local recovery requires the normal reconciliation path.
}

export function parseHomeMedical(payload, date) {
  const summary = payload?.homeMedical;
  if (!date || !summary || summary.schema !== schema || payload.ok !== true ||
      Object.keys(payload.entries || {}).length || Object.keys(payload.metadata || {}).length ||
      payload.absentKeys?.length || payload.deniedKeys?.length) return null;
  if (summary.unavailable === true) return { unavailable: true };
  const { logged, limited } = summary;
  if (summary.date !== date || !Number.isSafeInteger(logged) || !Number.isSafeInteger(limited) ||
      limited < 0 || limited > logged) return null;
  return { date, logged, limited };
}

// A lightweight response is never a Medical revision or an empty clinical record.
export function isFullMedicalResponse(payload) {
  if (!payload?.readKeys?.includes(key) || payload.deniedKeys?.includes(key)) return false;
  if (!Object.hasOwn(payload.entries, key)) return payload.absentKeys?.includes(key) === true;
  if (payload.absentKeys?.includes(key)) return false;
  const revision = payload.metadata?.[key]?.revision;
  try {
    return Number.isSafeInteger(revision) && revision > 0 && !payload.metadata[key].removed &&
      Array.isArray(JSON.parse(payload.entries[key])?.records);
  } catch { return false; }
}
