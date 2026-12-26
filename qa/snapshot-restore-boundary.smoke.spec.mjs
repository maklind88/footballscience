import { test, expect } from "@playwright/test";

async function restoreFixture(page, scenario) {
  await page.goto("/medical-merge.js");
  return page.evaluate(async (scenario) => {
    const { createDataSafetyRuntimeService } = await import("/src/core/data-safety-runtime-service.mjs");
    const databaseName = "qa-snapshot-restore-boundary";
    const keys = ["football-schedule-v1", "football-player-profiles-v1"];
    const [first, second] = keys;
    const queued = [], alerts = [];
    let scope = "actor-A/team-1", deniedKey, confirmCount = 0, reloadCount = 0, timerId = 0;
    const bridge = { getReadScope: () => scope, getStatus: () => ({}), canAutoSyncKey: (key) => key !== deniedKey };
    const win = {
      localStorage, indexedDB, crypto, document: {},
      location: { href: location.href, reload: () => reloadCount++ },
      setTimeout(callback, delay) {
        if (delay === 250) {
          if (scenario === "reload-scope") changeScope("actor-B/team-2");
          if (scenario === "reload-new-work") service.rawSetItem(first, "newer unsynced editor work");
          callback();
        }
        return ++timerId;
      },
      clearTimeout() {},
      addEventListener: window.addEventListener.bind(window),
      confirm() {
        confirmCount++;
        if (scenario === "confirmation-scope") changeScope("actor-A/team-2");
        if (scenario === "confirmation-round-trip") {
          changeScope("actor-B/team-2");
          changeScope("actor-A/team-1");
        }
        return true;
      },
      alert: (message) => alerts.push(message),
    };
    const service = createDataSafetyRuntimeService({
      canManageBackups: () => true,
      win, documentRef: {}, navigatorRef: {}, storageConstructor: Storage, databaseName,
      protectedStorageKeys: keys, getCentralStateBridge: () => bridge,
      queueCentralStateWrite: (key, value) => { queued.push({ key, value }); return true; },
    });
    function changeScope(next) {
      scope = next;
      window.dispatchEvent(new Event("platform:user-change"));
    }
    service.install();
    service.rawSetItem(first, "unsynced original");
    service.rawSetItem(second, "original second entry");
    service.mutateManifest((manifest) => {
      manifest.entries[first] = { principalScope: scope, pendingCentralSync: true, writes: 1 };
      manifest.entries[second] = { principalScope: scope, pendingCentralSync: false, writes: 2 };
    });
    if (scenario === "known-save-issue") {
      win.footballScienceDataSafety.reportSaveIssue(first, "Uncommitted editor work");
    }

    const readCurrent = () => {
      const manifest = service.readManifest();
      return { first: service.rawGetItem(first), second: service.rawGetItem(second),
        entries: manifest.entries, imported: manifest.lastImportedAt };
    };
    let expected = readCurrent();

    const restored = { [first]: "restored first entry", [second]: "restored second entry" };
    const backup = scenario === "legacy-restore"
      ? { keys: restored }
      : { schema: "football-science-backup-v1", storage: restored };
    if (scenario !== "legacy-restore" && scenario !== "identical-autosave") {
      backup.saveContext = { scope, entries: { [first]: { principalScope: scope }, [second]: { principalScope: scope } } };
    }
    if (scenario === "missing-scope") scope = "";
    if (scenario === "foreign-file") backup.saveContext.scope = "actor-B/team-2";
    if (scenario === "foreign-entry") backup.saveContext.entries[second].principalScope = "actor-B/team-2";
    if (scenario === "denied-key") deniedKey = second;

    if (scenario === "identical-autosave" && !await service.saveSnapshot("autosave")) {
      throw new Error("Could not seed the exact auto snapshot required for this test.");
    }
    const fault = {
      "snapshot-scope": () => changeScope("actor-B/team-2"),
      "snapshot-native": () => service.rawSetItem(first, "newer unsynced editor work"),
      "snapshot-generation": () => service.mutateManifest((manifest) => { manifest.entries[first].writes++; }),
      "snapshot-permission": () => { deniedKey = second; },
    }[scenario];
    let injected = false;
    const createTransaction = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function(stores, mode, ...rest) {
      if (this.name === databaseName && mode === "readwrite" && fault && !injected) {
        injected = true;
        fault();
        expected = readCurrent();
      }
      return createTransaction.call(this, stores, mode, ...rest);
    };
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(row, ...rest) {
      if (scenario === "after-restore-new-work" && this.name === "snapshots" && row.reason === "after-restore") {
        service.rawSetItem(first, "newer unsynced editor work");
      }
      return put.call(this, row, ...rest);
    };
    try {
      await service.importBackupFile({
        text: async () => {
          if (scenario === "file-read-scope") changeScope("actor-A/team-2");
          return JSON.stringify(backup);
        },
      });
    } finally {
      IDBDatabase.prototype.transaction = createTransaction;
      IDBObjectStore.prototype.put = put;
    }
    const database = await service.openDatabase();
    const snapshots = await new Promise((resolve, reject) => {
      const request = database.transaction("snapshots").objectStore("snapshots").getAll();
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    database.close();
    return { actual: readCurrent(), expected, queued, alerts, confirmCount, reloadCount, injected,
      snapshots: snapshots.map((row) => ({ reason: row.reason, first: row.storage[first],
        pending: row.saveContext.entries[first]?.pendingCentralSync })) };
  }, scenario);
}

for (const scenario of [
  "file-read-scope", "confirmation-scope", "confirmation-round-trip", "missing-scope", "foreign-file", "foreign-entry",
  "denied-key", "snapshot-scope", "snapshot-native", "snapshot-generation", "snapshot-permission", "known-save-issue",
]) {
  test(`restore keeps current work and queues no writes after ${scenario}`, async ({ page }) => {
    const result = await restoreFixture(page, scenario);
    if (scenario.startsWith("snapshot-")) expect(result.injected).toBe(true);
    expect(result.actual).toEqual(result.expected);
    expect(result.queued).toEqual([]);
    expect(result.reloadCount).toBe(0);
    expect(result.alerts.join(" ")).toContain("Backup not restored");
  });
}

for (const scenario of ["legacy-restore", "identical-autosave"]) {
  test(`authorized ${scenario} retains a durable before-restore checkpoint`, async ({ page }) => {
    const result = await restoreFixture(page, scenario);
    expect(result.actual.first).toBe("restored first entry");
    expect(result.actual.second).toBe("restored second entry");
    expect(result.actual.imported).toBeTruthy();
    expect(result.confirmCount).toBe(1);
    expect(result.reloadCount).toBe(1);
    expect(result.queued).toHaveLength(2);
    expect(result.snapshots).toContainEqual({ reason: "before-restore", first: "unsynced original", pending: true });
    expect(result.snapshots.some((row) => row.first === "restored first entry")).toBe(true);
  });
}


for (const scenario of ["after-restore-new-work", "reload-scope", "reload-new-work"]) {
  test(`an applied restore keeps the page open after ${scenario}`, async ({ page }) => {
    const result = await restoreFixture(page, scenario);
    const expected = scenario === "reload-scope" ? "restored first entry" : "newer unsynced editor work";
    expect(result.actual.first).toBe(expected);
    expect(result.actual.imported).toBeTruthy();
    expect(result.queued).toHaveLength(2);
    expect(result.snapshots).toContainEqual({ reason: "before-restore", first: "unsynced original", pending: true });
    expect(result.reloadCount).toBe(0);
    expect(result.alerts.join(" ")).toContain("This page was kept open");
  });
}
