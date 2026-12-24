import { expect, test } from "@playwright/test";
import { dataSafetyRegistry } from "../src/core/data-safety-contracts.mjs";
import { centralReadLimit, needsMemoryRead } from "../src/core/central-read-policy.mjs";
import { homeMedicalDay, isFullMedicalResponse, parseHomeMedical } from "../src/core/home-medical-read.mjs";
import { createDashboardHomeContextSelectors } from "../src/modules/home/dashboard-context-selectors.mjs";
import { createWorkspaceShellController } from "../src/core/workspace-shell-controller.mjs";

const medical = "football-medical-team-v1";
const date = "2026-12-24";
test("every current central key has a bounded reader or its separate journal", () => {
  const independent = ["football-dashboard-chat-v1", // retired
    "football-set-pieces-room-v1", "football-session-exercise-library-v1",
    "football-session-exercise-library-backup-v1", "football-session-exercise-library-folders-v1",
    "football-session-exercise-library-folders-backup-v1"];
  expect(dataSafetyRegistry.keys().filter(key => !centralReadLimit(key)).sort()).toEqual(independent.sort());
  for (const key of dataSafetyRegistry.keys().filter(key => !independent.includes(key))) {
    const limit = centralReadLimit(key);
    expect(limit).toBeGreaterThanOrEqual(32 * 1024);
    expect(limit).toBeLessThanOrEqual(256 * 1024);
    expect(needsMemoryRead(key, "x".repeat(limit / 2), { length: 0 })).toBe(true);
    expect(needsMemoryRead(key, "{}", { length: 0 })).toBe(false);
    expect(needsMemoryRead(key, "x".repeat(8200), { length: 1, key: () => "other" },
      () => ({ length: 3 * 1024 * 1024 }))).toBe(true);
  }
});

test("Home availability never creates a Medical edit baseline or calls the clinical reader", () => {
  const summary = { schema: "availability-v1", date, logged: 3, limited: 1 };
  const payload = { ok: true, homeMedical: summary, entries: {}, metadata: {}, readKeys: [] };
  const invalid = [{ limited: -1 }, { logged: 0 }, { date: "2025-02-01" }, { limited: 1.5 }, { schema: "unknown" }];
  for (const fields of invalid) expect(parseHomeMedical({ ...payload, homeMedical: { ...summary, ...fields } }, date)).toBeNull();
  expect(isFullMedicalResponse(payload)).toBe(false);
  const full = { ...payload, readKeys: [medical], entries: { [medical]: '{"records":[]}' }, metadata: { [medical]: { revision: 4 } } };
  expect(parseHomeMedical(full, date)).toBeNull();
  expect(isFullMedicalResponse({ ...full, homeMedical: undefined })).toBe(true);
  expect(isFullMedicalResponse({ ...full, deniedKeys: [medical] })).toBe(false);
  expect(isFullMedicalResponse({ ...full, entries: { [medical]: "{}" } })).toBe(false);
  const selectors = createDashboardHomeContextSelectors({
    getHomeMedical: () => parseHomeMedical(payload, date),
    ensureMedicalState() { throw new Error("unnecessary clinical read"); },
  });
  expect(selectors.getMedicalAlert(date).detail).toBe("1 player limited today");
  expect(selectors.getMedicalAlert("2026-12-25").detail).toBe("Unavailable");
});

test("Medical always reconciles recovery, uncertain local state and late owner changes", async () => {
  const win = { location: { href: "https://example.test/?workspace=home" },
    document: { body: { dataset: {} } }, indexedDB: { databases: async () => [] } };
  for (const entry of [[], null, { localWritePrepared: true }, { pendingCentralSync: true }, { principalScope: "new" }, { deletedAt: "today" }]) {
    const read = key => key === "football-data-safety-v1" ? JSON.stringify({ entries: { [medical]: entry } }) : null;
    expect(await homeMedicalDay(win, read, "mine", () => true)).toBe("");
  }
  win.indexedDB.databases = async () => [{ name: "football-science-medical-drafts-v1" }];
  expect(await homeMedicalDay(win, () => null, "mine", () => true)).toBe("");
  let owner = true;
  win.indexedDB.databases = async () => { owner = false; return []; };
  expect(await homeMedicalDay(win, () => null, "mine", () => owner)).toBe("");
});

test("a late Medical response cannot open a workspace for the next account", async () => {
  let scope = "first", resolve, reads = 0;
  const bridge = { getReadScope: () => scope, isReadDeferred: () => true,
    hydrate: () => { reads++; return new Promise(done => { resolve = done; }); } };
  const hub = { activeWorkspaceId: "home" };
  const shell = createWorkspaceShellController({ win: { footballScienceCentralState: bridge },
    getWorkspaceById: id => ({ id }), getHubState: () => hub });
  expect(shell.setActiveWorkspace("medical-team")).toBe(false);
  expect(shell.setActiveWorkspace("player-profiles")).toBe(false);
  expect(reads).toBe(1);
  scope = "second";
  resolve(true);
  await new Promise(done => setTimeout(done, 0));
  expect(hub.activeWorkspaceId).toBe("home");
});
