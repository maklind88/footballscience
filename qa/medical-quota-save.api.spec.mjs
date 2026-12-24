import { test, expect } from "@playwright/test";
import { createAcknowledgedCacheHarness } from "./helpers/acknowledged-cache-pressure-harness.mjs";
import { createMedicalDraftRecovery } from "../src/modules/medical/medical-draft-recovery.mjs";

const key = "football-medical-team-v1", scope = "qa-owner";
const value = n => JSON.stringify({ records: [{ id: "qa-record", participation: n }] });
const original = value(50), first = value(25), second = value(75);

function fixture() {
  let revision = 7, baseline = { scope, revision, value: original };
  const requests = [];
  const h = createAcknowledgedCacheHarness(key, { send: () => new Promise(resolve => requests.push(resolve)) });
  h.bridge.getStatus = () => ({ metadata: { [key]: { revision } } });
  h.bridge.isKeyHydrated = () => true;
  h.bridge.setCachedValue(key, original, { serverBacked: true, durable: false, source: "central-hydration", readScope: scope });
  h.fail();
  const recovery = createMedicalDraftRecovery({ win: h.win, canEdit: () => true,
    store: { retain: async () => { throw new Error("Storage unavailable"); } } });
  const queue = async payload => {
    recovery.beginWrite();
    const medicalQuota = { baseline, previousValue: h.safety.rawGetItem(key),
      advance: revision => { baseline = { value: payload, scope, revision }; } };
    await recovery.retainForRetry(payload, original, scope, baseline, medicalQuota);
    return h.sync.queueCentralStateWrite(key, payload, { medicalQuota, principalScope: scope, baseRevision: baseline.revision });
  };
  const send = async () => {
    const done = h.sync.flushCentralStateWrites();
    await Promise.resolve();
    const respond = requests.shift();
    expect(respond).toBeDefined();
    return async (payload, override = {}) => {
      const result = { ok: true, key, value: payload, metadata: { revision: revision + 1 },
        medicalRetry: { id: h.calls.at(-1).options.medicalQuotaId, protocol: "medical-recovery-retry-v1" }, ...override };
      if (result.ok && result.metadata) revision = result.metadata.revision;
      respond(result);
      await done;
    };
  };
  const reports = () => h.safety.readManifest().localSaveIssues?.filter(issue => issue.key === key);
  return { ...h, queue, send, reports };
}

for (const [scenario, override] of Object.entries({
  conflict: { ok: false, status: 409 }, denied: { ok: false, status: 403 }, unavailable: { ok: false, status: 503 },
  stale: { metadata: { revision: 7 } }, missing: { metadata: null }, different: { value: original },
  skipped: { metadata: { revision: 9 } }, merged: { merged: true }, unrelated: { medicalRetry: { id: "other" } },
  wrongKey: { key: "other" }, removed: { metadata: { revision: 8, removed: true } },
})) {
  test(`Medical quota: ${scenario} receipt cannot clear a draft or replay old cache bytes`, async () => {
    const h = fixture();
    expect(await h.queue(first)).toBe(true);
    await (await h.send())(first, override);
    expect(h.reports()).toHaveLength(1);
    expect(h.safety.readManifest().entries[key]?.pendingCentralSync).toBeFalsy();
    expect(h.safety.rawGetItem(key)).toBe(original);
    await h.sync.retryCentral(h.safety.readManifest);
    await h.sync.flushCentralStateWrites();
    expect(h.calls.map(c => c.value)).toEqual([first]);
    expect(h.statuses.some(s => s.state === "saved")).toBe(false);
  });
}

test("a late receipt advances a same-editor successor but does not clear its draft", async () => {
  const h = fixture();
  expect(await h.queue(first)).toBe(true);
  const finish = await h.send();
  expect(await h.queue(second)).toBe(true);
  const latest = h.reports();
  await finish(first);
  expect(h.reports()).toEqual(latest);
  expect(h.statuses.some(s => s.state === "saved")).toBe(false);
  await (await h.send())(second);
  expect(h.calls.map(c => [c.value, c.options.baseRevision])).toEqual([[first, 7], [second, 8]]);
  expect(h.reports()).toEqual([]);
  expect(h.safety.rawGetItem(key)).toBe(second);
  expect(h.statuses.at(-1).state).toBe("saved");
});

for (const scenario of ["permission", "scope", "another draft", "pending"]) {
  test(`Medical quota: ${scenario} change while waiting protects the newer work`, async () => {
    const h = fixture();
    expect(await h.queue(first)).toBe(true);
    const finish = await h.send();
    if (scenario === "permission") h.bridge.canAutoSyncKey = () => false;
    if (scenario === "scope") h.setScope("other");
    if (scenario === "another draft") h.win.footballScienceDataSafety.reportSaveIssue(key, "Another draft");
    if (scenario === "pending") h.safety.mutateManifest(m => { m.entries[key] = { pendingCentralSync: true, principalScope: scope }; });
    const latest = h.reports();
    await finish(first);
    expect(h.reports()).toEqual(latest);
    if (scenario !== "another draft") {
      expect(h.safety.rawGetItem(key)).toBe(original);
      expect(h.statuses.some(s => s.state === "saved")).toBe(false);
    }
  });
}
