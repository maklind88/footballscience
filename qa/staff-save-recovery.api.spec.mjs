import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { pendingReadback } from "../src/core/staff-save-recovery.mjs";
import { hashString } from "../src/core/data-safety-hash.mjs";
import contracts from "../src/core/data-safety-contracts.cjs";
import { diagnoseSaveWarning } from "../src/core/storage-access-ui.mjs";

const source = readFileSync(new URL("../platform-auth-boot.js", import.meta.url), "utf8");
const batch = source.slice(source.indexOf("  async function readCentralStateBatches("),
  source.indexOf("  function readCentralSyncManifestEntries("))
  .replace('await import("./src/modules/session-planner/session-state-transport.mjs")', "transport");
const key = "football-schedule-v1";

function receiptFixture(key = "football-schedule-v1") {
  const original = { pendingCentralSync: true, writes: 3, hash: hashString("abc"), size: 3, updatedAt: "12:00",
    principalScope: "own", pendingBaseRevision: 9, serverRevision: 9 };
  const write = { key, principalScope: "own", pendingEntry: original, baseRevision: 9, value: "abc" };
  const baseline = { revision: 9, organizationId: "org", moduleId: contracts.dataSafetyRegistry.requireByKey(key).moduleId };
  const meta = { ...baseline, revision: 10, updatedBy: "me" };
  const response = { ok: true, status: 200, payload: { ok: true, entries: { [key]: "abc" }, metadata: { [key]: meta } } };
  const stored = { ...original };
  const options = { actor: "me", baseline, write, current: () => true, canRead: () => true,
    entry: () => stored, nativeValue: () => "abc", commit: mutate => mutate({ entries: { [key]: stored } }) };
  return { options, stored, write, response, meta };
}

for (const key of ["football-schedule-v1", "football-periodization-v2", "football-scouting-v1",
  "football-transfer-room-v1", "football-gameplan-v1"]) {
  test("verified readback is bound to the registered module and local version · " + key, async () => {
    const h = receiptFixture(key);
    const mismatch = receiptFixture(key);
    mismatch.options.baseline.moduleId = mismatch.meta.moduleId = "different";
    expect(pendingReadback(mismatch.options)).toBeUndefined();
    const corrupt = receiptFixture(key);
    corrupt.write.pendingEntry.hash = corrupt.stored.hash = "bogus";
    let reads = 0;
    const read = async () => { reads++; return h.response; };
    expect(await pendingReadback(corrupt.options)(read)).toBeUndefined();
    expect(reads).toBe(0);
    const receipt = await pendingReadback(h.options)(read);
    expect(receipt.accept()).toBe(true);
    expect(receipt.accept()).toBe(false);
    expect(h.stored).toMatchObject({ serverRevision: 10, pendingCentralSync: false, writes: 3 });
  });
}

for (const [issue, change] of Object.entries({
  actor: h => h.meta.updatedBy = "peer", tenant: h => h.meta.organizationId = "elsewhere",
  module: h => h.meta.moduleId = "other", stale: h => h.meta.revision--, later: h => h.meta.revision++,
  deleted: h => h.meta.removed = true, denied: h => h.response.payload.deniedKeys = [key],
  missing: h => h.response.payload.absentKeys = [key], malformed: h => h.response.payload.absentKeys = {},
  different: h => h.response.payload.entries[key] = "peer", failure: h => h.response.ok = false,
  invalid: h => h.response.payload.ok = false, partial: h => h.response.status = 206,
  prepared: h => h.stored.localWritePrepared = true, successor: h => h.stored.writes++,
})) {
  test("a readback refuses an ambiguous receipt · " + issue, async () => {
    const h = receiptFixture(), verify = pendingReadback(h.options);
    expect(await verify(async () => { change(h); return h.response; })).toBeUndefined();
    expect(h.stored.pendingCentralSync).toBe(true);
  });
}

for (const flag of ["automatic", "removed", "retainedGeneration", "followsActiveWrite", "retryAfterFailure", "retryCount"]) {
  test("no speculative receipt probe for " + flag, () => {
    const h = receiptFixture();
    h.write[flag] = true;
    expect(pendingReadback(h.options)).toBeUndefined();
  });
}

test("only exact verified pending work can retire, including during the last storage write", async () => {
  for (const scenario of ["valid", "owner", "permissions", "new-generation", "disk", "quota", "false-write"]) {
    const h = receiptFixture();
    let live = true;
    h.options.current = () => scenario !== "owner" || live;
    h.options.canRead = () => scenario !== "permissions" || live;
    h.options.nativeValue = () => scenario === "disk" && !live ? "new" : "abc";
    h.options.commit = mutate => {
      if (scenario === "quota") throw new Error();
      if (scenario === "false-write") return true;
      if (scenario === "new-generation") h.stored.writes++;
      return mutate({ entries: { [key]: h.stored } });
    };
    const proof = await pendingReadback(h.options)(async () => h.response);
    live = false;
    expect(proof.accept()).toBe(scenario === "valid");
    expect(h.stored.pendingCentralSync).toBe(scenario !== "valid");
    expect(h.stored.serverRevision).toBe(scenario === "valid" ? 10 : 9);
  }
});

test("the standalone journals, medical receipts and unknown modules retain their own recovery contracts", () => {
  for (const key of ["football-session-planner-v3", "football-set-pieces-room-v1", "football-medical-team-v1",
    "football-session-exercise-library-v1", "unreviewed"]) {
    const h = receiptFixture();
    h.write.key = key;
    expect(pendingReadback(h.options)).toBeUndefined();
  }
});

for (const scenario of ["busy", "network", "rate", "denied", "server-delay", "unverified",
  "session", "offline", "hidden", "changed", "parallel", "review", "conflict", "multi"]) {
  test("only a transient read gets one extra GET in the original scope · " + scenario, async () => {
    const calls = [];
    const win = { document: { hidden: scenario === "hidden" }, navigator: { onLine: scenario !== "offline" },
      setTimeout: fn => { if (scenario === "changed") current = false; fn(); } };
    let current = true;
    const read = runInNewContext(batch + "\nreadCentralStateBatches", {
      TRANSFER_ROOM_STATE_KEY: "football-transfer-room-v1",
      window: win, SESSION_PLANNER_STATE_KEY: "sessions", transport: { decodeSessionResponse: async () => {} },
      buildCentralStateReadBatches: () => [["one"], ["two"]], buildCentralStateReadPath: keys => keys[0],
      apiRequest: async (id, options) => {
        calls.push({ id, method: options.method });
        if (id === "two" && scenario === "multi") return { ok: false, diagnosis: "denied", status: 403 };
        if (id === "two" && scenario !== "parallel") return { ok: true, payload: { entries: {} } };
        return { ok: false, status: scenario === "rate" ? 429 : 503, waitForServer: scenario === "server-delay",
          diagnosis: ["network", "denied", "session", "conflict"].includes(scenario) ? scenario
            : ["unverified", "multi"].includes(scenario) ? "unverified" : "busy" };
      },
    });
    const result = await read({ initialHome: true, isCurrent: () => current, verifyOnly: scenario === "review" });
    const retry = ["network", "busy"].includes(scenario);
    expect(calls.map(row => row.id)).toEqual(retry ? ["one", "two", "one"] : ["one", "two"]);
    expect(calls.every(row => row.method === "GET")).toBe(true);
    expect(result.ok).toBe(false);
    if (scenario === "multi") expect(result).toMatchObject({ diagnosis: "denied", waitForServer: true });
  });
}

test("diagnosis never uses free text or another principal's failure", () => {
  const centralStatus = { lastWriteError: "private", writeDiagnosis: "network", writeDiagnosisScope: "a" };
  const input = { centralStatus, syncError: "private", owner: "b" };
  expect(diagnoseSaveWarning(input)).toBe("");
  expect(diagnoseSaveWarning({ ...input, owner: "a" })).toBe("network");
  centralStatus.writeDiagnosis = "private";
  expect(diagnoseSaveWarning({ ...input, owner: "a" })).toBe("");
  expect(diagnoseSaveWarning({ ...input, localIssues: [{ quota: true }] })).toBe("quota");
  expect(diagnoseSaveWarning({ ...input, review: true })).toBe("conflict");
});
