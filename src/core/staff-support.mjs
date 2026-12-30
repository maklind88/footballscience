export const supportIssues = Object.freeze({
  save: "Local save failed",
  sync: "Sync failed",
  periodReview: "Period review needed",
  libraryReview: "Exercise Library review needed",
  offline: "Offline",
});

export const supportDiagnoses = Object.freeze({
  offline: "Device offline",
  network: "Connection interrupted",
  busy: "Service busy",
  session: "Sign-in needed",
  denied: "Access denied",
  conflict: "Conflicting versions",
  quota: "Local storage full",
  storage: "Local storage unavailable",
  unverified: "Save not confirmed",
  unknown: "Cause unknown",
});

export function isSupportDiagnosis(code) {
  return typeof code === "string" && Object.hasOwn(supportDiagnoses, code);
}

export function reportReference(id) {
  return "#" + id.slice(0, 8).toUpperCase();
}

function validReceipt(row) {
  return typeof row?.id === "string" && /^[a-f0-9]{64}$/.test(row.id)
    && typeof row.createdAt === "string" && new Date(row.createdAt).toISOString() === row.createdAt
    && Array.isArray(row.issues) && row.issues.length > 0
    && (row.issues.length === 1 && row.issues[0] === "test"
      || row.issues.every(key => typeof key === "string" && Object.hasOwn(supportIssues, key)));
}

export async function requestSupport(win, current, method, body) {
  if (body && Object.hasOwn(body, "diagnosis")
    && (method !== "POST" || !isSupportDiagnosis(body.diagnosis) || body.issues?.[0] === "test")) {
    throw new Error("Invalid support diagnosis");
  }
  const store = win.platformAuthStore;
  const user = store?.getCurrentUser?.();
  const active = () => current() && user?.id && store.getCurrentUser()?.id === user.id;
  if (!active() || win.navigator.onLine === false) throw new Error("Unavailable");
  const token = await store.getAccessToken();
  if (!token || !active()) throw new Error("Account changed");
  const path = method === "GET" ? "/api/support-reports?includeTests=1" : "/api/support-reports";
  const response = await win.fetch(path, {
    method, cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    signal: win.AbortSignal.timeout(15000),
    headers: { Authorization: "Bearer " + token, ...(body && { "Content-Type": "application/json" }) },
    ...(body && { body: JSON.stringify(body) }),
  });
  const result = response.ok && await response.json();
  if (!active() || result?.ok !== true) throw new Error("Support unavailable");
  if (method === "POST" && body?.macAlerts && typeof result.enabled === "boolean") return result.enabled;
  if (method === "GET") {
    if (!Array.isArray(result.reports) || !result.reports.every(row => validReceipt(row) && typeof row.read === "boolean"))
      throw new Error("Invalid inbox");
    return result.reports;
  }
  const { report } = result;
  if (!validReceipt(report) || (method === "PATCH" && (report.id !== body.id || report.read !== true))
    || (method === "POST" && JSON.stringify(report.issues) !== JSON.stringify(body.issues))) {
    throw new Error("Unconfirmed report");
  }
  return method === "POST" && body.issues[0] === "test" ? { ...report, macPush: result.macPush } : report;
}
