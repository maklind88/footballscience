import { test, expect } from "@playwright/test";
import { reconcileNotificationSeen } from "../src/modules/home/notification-seen-sync.mjs";

const key = "football-dashboard-notification-seen-v1";
const seen = "2026-12-08T12:00:00.000Z";
for (const issue of ["scope changed", "denied", "missing revision", "regression", "no read", "malformed",
  "invalid time", "wrong actor", "removed", "unverified receipt"]) {
  test(`notification reconciliation keeps pending work when ${issue}`, async () => {
    const attempts = [];
    let current = true;
    const map = issue === "invalid time" ? { coach: "no date" } : { colleague: seen };
    const result = await reconcileNotificationSeen({
      actorId: "coach", value: JSON.stringify({ [issue === "wrong actor" ? "other" : "coach"]: seen }),
      minRevision: 7, isCurrent: () => current,
      read: async () => {
        if (issue === "scope changed") current = false;
        return { ok: issue !== "no read", payload: {
          entries: { [key]: issue === "malformed" ? "[]" : JSON.stringify(map) },
          deniedKeys: issue === "denied" ? [key] : [],
          metadata: { [key]: { revision: issue === "missing revision" ? null : issue === "regression" ? 6 : 7,
            removed: issue === "removed" } },
        } };
      },
      write: async body => {
        attempts.push(body);
        return { ok: true, payload: { ok: true, key, metadata: { revision: 8 }, value: "{}" } };
      },
    });
    expect(result.ok).toBe(false);
    expect(attempts).toHaveLength(issue === "unverified receipt" ? 1 : 0);
  });
}
