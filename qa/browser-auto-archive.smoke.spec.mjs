import { expect, test } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

for (const role of ["coach", "admin"]) test("automatic archiving is a local, persistent admin choice · " + role, async ({ page }) => {
  const { server } = await installStorageHealthAppFixture(page);
  server.actor.app_metadata.role = role;
  await page.goto("/?workspace=medical-team");
  const open = async () => {
    await waitForStorageHealthApp(page);
    await page.locator("#profileMenuButton").click();
    await page.getByRole("menuitem", { name: "Storage health", exact: true }).click();
    await expect(dialog.getByRole("status")).not.toContainText("Checking storage");
  };
  const dialog = page.getByRole("dialog", { name: "Storage health", exact: true });
  const enable = dialog.getByRole("button", { name: "Enable automatic archiving", exact: true });
  const pause = dialog.getByRole("button", { name: "Pause automatic archiving", exact: true });
  await open();
  if (role === "coach") {
    await expect(enable).toHaveCount(0);
    await expect(pause).toHaveCount(0);
    return;
  }
  const writes = server.writes.length;
  await enable.click();
  await expect(pause).toBeVisible();
  await page.reload();
  await open();
  await pause.click();
  await expect(enable).toBeVisible();
  await page.reload();
  await open();
  await expect(enable).toBeVisible();
  expect(server.writes).toHaveLength(writes);
});

const day = 86400000;
const start = Date.parse("2027-04-01T00:00:00Z");

async function prepare(page, count) {
  await page.clock.setFixedTime(new Date(start));
  await page.goto("/medical-merge.js");
  await page.evaluate(async ({ count, day }) => {
    const { setAutoArchive, readAutoArchive, runAutoArchive } = await import("/src/core/browser-auto-archive.mjs");
    const { decodeArchived, isArchived } = await import("/src/core/browser-archive-codec.mjs");
    const { migrateHistory } = await import("/src/core/browser-archive-migration.mjs");
    const { openArchiveDatabase, readStore } = await import("/src/core/browser-archive-read.mjs");
    const { digest } = await import("/src/core/snapshot-compact-codec.mjs");
    const databaseName = "football-science-data-safety-v1";
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName);
      request.onupgradeneeded = () => {
        for (const name of ["latest", "snapshots"]) request.result.createObjectStore(name, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const stamp = Date.now(), scope = JSON.stringify(["admin", "org", "club", "team", "admin"]);
    const options = { win: window, scope, current: () => true };
    const key = "football-session-planner-v3";
    const image = "data:image/webp;base64," + "AQAB".repeat(500);
    const iso = offset => new Date(stamp + offset).toISOString();
    const copy = (offset, overrides = {}) => ({
      id: String(stamp + offset) + "-a", createdAt: iso(offset), reason: "autosave",
      schema: "football-science-backup-v1", app: "Football Science",
      storage: { [key]: JSON.stringify({ note: "Mål ⚽ " + offset, image, same: image, text: "x".repeat(25000) }) },
      recoveryCopies: {}, recoverySeparations: [], recoveryState: {},
      saveContext: { scope, entries: { [key]: { principalScope: scope, pendingCentralSync: false } } }, ...overrides,
    });
    const previous = copy(-day), latestCopy = copy(9 * day), pinned = copy(2 * day);
    const latest = { ...latestCopy, id: "latest", sourceSnapshotId: latestCopy.id, recentSnapshotRefs: [{ scope, id: pinned.id }] };
    const journal = { id: "session-save:unrelated", status: "pending", data: "unaltered" };
    const candidates = Array.from({ length: count }, (_, i) => copy(day + i));
    const rows = [previous, copy(0), ...candidates, pinned, latestCopy, copy(8 * day), copy(3 * day),
      copy(day + 10, { createdAt: iso(-day) }), copy(day + 11, { createdAt: iso(8 * day) }),
      copy(day + 12, { reason: "before-restore" }), copy(day + 13, { saveContext: { scope: "other", entries: {} } }),
      copy(day + 14, { saveContext: { scope, entries: { [key]: { principalScope: "other" } } } })];
    const insert = items => new Promise((resolve, reject) => {
      const tx = db.transaction(["snapshots", "latest"], "readwrite");
      for (const row of items) tx.objectStore(row === latest || row === journal ? "latest" : "snapshots").add(row);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    await insert([previous]);
    await setAutoArchive({ ...options, enabled: true });
    await insert([...rows.slice(1), latest, journal]);
    db.close();
    const sha = value => digest(new TextEncoder().encode(JSON.stringify(value)));
    const original = await sha(rows);
    const inspect = async () => {
      const fresh = await openArchiveDatabase(indexedDB, databaseName);
      try {
        const read = (id, name = "snapshots") => readStore(fresh, name, store => store.get(id));
        const restored = [], archived = [];
        for (const row of rows) {
          const saved = await read(row.id);
          if (isArchived(saved)) archived.push(candidates.findIndex(item => item.id === saved.id));
          restored.push(isArchived(saved) ? await decodeArchived(fresh, saved) : saved);
        }
        return { archived, exact: JSON.stringify(rows) === JSON.stringify(restored) && original === await sha(restored),
          latest: JSON.stringify(await read("latest", "latest")) === JSON.stringify(latest),
          journal: JSON.stringify(await read(journal.id, "latest")) === JSON.stringify(journal) };
      } finally { fresh.close(); }
    };
    window.auto = { inspect, scope, run: (params = {}) => runAutoArchive({ ...options, ...params }),
      read: () => readAutoArchive(window, scope),
      setting: async (owner = scope) => Boolean((await readAutoArchive(window, owner))?.enabled),
      expand: () => migrateHistory({ ...options, expand: true }) };
  }, { count, day });
  await page.clock.setFixedTime(new Date(start + 10 * day));
}

test("archive only cold eligible copies and preserve their complete JSON across reopening and expansion", async ({ page }) => {
  await prepare(page, 2);
  const results = await page.evaluate(async () => {
    const { run, inspect, setting, expand } = window.auto;
    const enabled = await setting(), foreign = await setting("other");
    const applied = await run();
    const first = await inspect();
    const repeated = await run();
    const second = await inspect();
    const expansion = await expand();
    const paused = !await setting();
    const disabled = await run();
    return { enabled, foreign, first, second, expansion: expansion.status, paused, final: await inspect(),
      converted: [applied.converted, repeated.converted, disabled.converted], scannedWhileDisabled: disabled.scanned };
  });
  const exact = { exact: true, latest: true, journal: true, archived: [0, 1] };
  expect(results).toEqual({ enabled: true, foreign: false, first: exact, second: exact,
    expansion: "complete", paused: true, final: { ...exact, archived: [] }, converted: [2, 0, 0], scannedWhileDisabled: 0 });
});

test("one automatic pass bounds the work and leaves all six versions recoverable", async ({ page }) => {
  await prepare(page, 6);
  const result = await page.evaluate(async () => {
    const first = await window.auto.run();
    const partial = await window.auto.inspect();
    const second = await window.auto.run();
    return { partial, complete: await window.auto.inspect(), more: first.more, converted: second.converted };
  });
  const exact = { exact: true, latest: true, journal: true };
  expect(result).toEqual({ partial: { ...exact, archived: [0, 1, 2, 3] },
    complete: { ...exact, archived: [0, 1, 2, 3, 4, 5] }, more: true, converted: 2 });
});

test("idle scheduling checks the current scope and avoids competing work", async ({ page }) => {
  await prepare(page, 2);
  const before = await page.evaluate(async () => {
    const { run, scope, inspect } = window.auto;
    const busy = await navigator.locks.request("footballscience-read-maintenance", () => run());
    const saving = await navigator.locks.request("footballscience-history-write-v1", () => run());
    const switched = await run({ current: () => false });
    const editing = await run({ idle: () => false });
    const before = await inspect();
    const { scheduleAutoArchive } = await import("/src/core/browser-auto-archive-schedule.mjs");
    scheduleAutoArchive({ win: window, getScope: () => scope, epoch: () => 1, quiet: () => true });
    return [busy.status, saving.status, switched.scanned, editing.scanned, before.archived];
  });
  expect(before).toEqual(["deferred", "deferred", 0, 0, []]);
  await expect.poll(() => page.evaluate(async () => (await window.auto.read()).converted)).toBe(2);
  expect(await page.evaluate(() => window.auto.inspect())).toEqual({
    exact: true, latest: true, journal: true, archived: [0, 1],
  });
});

test("a second tab defers a small store and a large store makes bounded progress past unfamiliar keys", async ({ page }) => {
  await prepare(page, 2);
  const second = await page.context().newPage();
  await second.goto("/medical-merge.js");
  const values = await page.evaluate(async () => {
    const { inspect, run, read } = window.auto;
    const small = await run();
    const { since } = await read();
    const { openArchiveDatabase } = await import("/src/core/browser-archive-read.mjs");
    const db = await openArchiveDatabase(indexedDB, "football-science-data-safety-v1");
    await new Promise((resolve, reject) => {
      const tx = db.transaction("snapshots", "readwrite"), store = tx.objectStore("snapshots");
      for (let i = 0; i < 3001; i++) store.add({ id: "!fs-block-v1:test-" + i });
      for (let i = 0; i < 17; i++) store.add({ id: (since + 10) + "-unknown-" + i });
      tx.oncomplete = resolve;
      tx.onabort = reject;
    });
    db.close();
    const first = await run(), next = await run();
    return [small.status, small.converted, first.more, first.scanned, next.converted, await inspect()];
  });
  expect(values).toEqual(["deferred", 0, true, 16, 2,
    { exact: true, latest: true, journal: true, archived: [0, 1] }]);
});

test("a failed archive transaction pauses the preference and keeps the exact source", async ({ page }) => {
  await prepare(page, 2);
  const values = await page.evaluate(async () => {
    const { inspect, run, read } = window.auto;
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value) {
      const request = put.call(this, value);
      if (value.archiveFormat === "history-v1") this.transaction.abort();
      return request;
    };
    let result;
    try { result = await run(); } finally { IDBObjectStore.prototype.put = put; }
    const setting = await read();
    return [result.status, setting.enabled, setting.failed, (await run()).scanned, await inspect()];
  });
  expect(values).toEqual(["paused", false, true, 0,
    { exact: true, latest: true, journal: true, archived: [] }]);
});
