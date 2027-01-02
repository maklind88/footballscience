import { expect, test } from "@playwright/test";
import { reconcileHomeWrite } from "../src/modules/home/online-reconciliation.mjs";

const news = "football-dashboard-news-seen-v1";
const tutorial = "football-dashboard-tutorial-prefs-v1";
const presentation = "football-dashboard-presentation-mode-v1";

function exercise({ key = news, before = { me: "old", peer: "old" }, local = { ...before, me: "new" },
  latest = { ...before, peer: "new" }, metadata = {}, flags = {}, current = () => true, receipt } = {}) {
  const base = { revision: 7, moduleId: "home", organizationId: "one", value: JSON.stringify(before) };
  const version = { revision: 8, moduleId: "home", organizationId: "one", ...metadata };
  const changes = [];
  const promise = reconcileHomeWrite({
    key, actorId: "me", value: JSON.stringify(local), base, revision: 7, minRevision: 8, isCurrent: current,
    read: async () => ({ ok: true, payload: { entries: { [key]: JSON.stringify(latest) },
      metadata: { [key]: version }, ...flags } }),
    write: async change => {
      changes.push(change);
      return receipt || { ok: true, payload: { key, ok: true, value: change.value, revision: 9,
        metadata: { ...version, revision: 9 } } };
    },
  });
  return { changes, promise };
}

for (const [key, desired] of [[news, "new"], [tutorial, { showOnLogin: false, seenAt: "2027-01-01T11:00:00.000Z" }]]) {
  test("the actor's preference can advance without losing newer peer preferences · " + key, async () => {
    const before = {}, local = { me: desired }, latest = { peer: desired };
    const { changes, promise } = exercise({ key, before, local, latest });
    expect((await promise)?.ok).toBe(true);
    expect(changes).toHaveLength(1);
    expect(changes[0].baseRevision).toBe(8);
    expect(JSON.parse(changes[0].value)).toEqual({ ...latest, ...local });
    const existing = exercise({ key, before, local, latest: { ...latest, ...local } });
    expect((await existing.promise)?.ok).toBe(true);
    expect(existing.changes).toHaveLength(0);
  });
}

for (const [scenario, options] of Object.entries({
  "same field": { latest: { me: "third" } },
  "different actor": { local: { me: "new", peer: "forbidden" } },
  "different organization": { metadata: { organizationId: "two" } },
  "wrong module": { metadata: { moduleId: "other" } },
  "no advance": { metadata: { revision: 7 } },
  removed: { metadata: { removed: true } },
  denied: { flags: { deniedKeys: [news] } },
  absent: { flags: { absentKeys: [news] } },
  "presentation access": { key: presentation },
  "malformed preference": { key: tutorial },
  "concurrent edit": { current: (() => { let calls = 0; return () => ++calls === 1; })() },
})) {
  test("no automatic Home rebase after " + scenario, async () => {
    const { changes, promise } = exercise(options);
    expect(await promise).toBeUndefined();
    expect(changes).toHaveLength(0);
  });
}

test("a second conflict or incomplete receipt never starts another write or claims a save", async () => {
  for (const receipt of [{ ok: false, status: 409 }, { ok: true, payload: { ok: true } }]) {
    const { changes, promise } = exercise({ receipt });
    expect((await promise)?.ok).not.toBe(true);
    expect(changes).toHaveLength(1);
  }
});
