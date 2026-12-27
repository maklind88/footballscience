import { test, expect } from "@playwright/test";
import { writeFile } from "node:fs/promises";

// Exercise import in a new document. The source history is opened read-only.
// All restore writes and checkpoints go to separate synthetic storage.
async function restoreVersions(page, databaseName) {
  await page.reload();
  return page.evaluate(async name => {
    const { createDataSafetyRuntimeService } = await import("/src/core/data-safety-runtime-service.mjs");
    const { readModuleSnapshots } = await import("/src/core/browser-archive-module-reader.mjs");
    const keys = ["football-session-exercise-library-v1", "football-schedule-v1"];
    const scope = "synthetic-owner", currentScope = () => scope;
    const source = await new Promise((resolve, reject) => {
      const request = indexedDB.open(name);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    let timer = 0, reloads = 0, restored = 0;
    const win = {
      localStorage: sessionStorage, indexedDB, crypto, document: {},
      location: { href: location.href, reload: () => reloads++ },
      setTimeout(callback, delay) { if (delay === 250) callback(); return ++timer; },
      clearTimeout() {}, addEventListener() {}, confirm: () => true,
    };
    const service = createDataSafetyRuntimeService({
      win, documentRef: {}, navigatorRef: {}, storageConstructor: Storage, protectedStorageKeys: keys,
      databaseName: name + "-restore", canManageBackups: () => true,
      getCentralStateBridge: () => ({ getReadScope: currentScope, getStatus: () => ({}), canAutoSyncKey: () => true }),
      queueCentralStateWrite: () => true,
    });
    service.install();
    try {
      for await (const row of readModuleSnapshots(source, "snapshots", { scope, currentScope, keys })) {
        if (row.saveContext?.scope !== scope) continue;
        await service.importBackupFile({ text: async () => JSON.stringify(row) });
        if (reloads !== ++restored || keys.some(key => service.rawGetItem(key) !== row.storage[key])) {
          throw new Error("Restored module contents differ at version " + restored);
        }
      }
      return restored;
    } finally {
      source.close();
      (await service.openDatabase()).close();
    }
  }, databaseName);
}

// Serialized JSON sizes only. Both the captures and the reopened history use
// production code with synthetic Schedule and Library data in a fresh database.
for (const libraryKiB of [128, 1024]) {
  test(`snapshot growth with an unchanged ${libraryKiB} KiB library and tiny edits`, async ({ page }, testInfo) => {
    await page.goto("/medical-merge.js");
    const { databaseName, ...result } = await page.evaluate(async libraryKiB => {
      const { createDataSafetyRuntimeService } = await import("/src/core/data-safety-runtime-service.mjs");
      const { readModuleSnapshots } = await import("/src/core/browser-archive-module-reader.mjs");
      const libraryKey = "football-session-exercise-library-v1", scheduleKey = "football-schedule-v1";
      const library = JSON.stringify({ exercises: [{ id: "synthetic", diagram: "x".repeat(libraryKiB * 1024) }] });
      const schedule = n => JSON.stringify({ syntheticRevision: String(n).padStart(2, "0") });
      localStorage.setItem(libraryKey, library);
      localStorage.setItem(scheduleKey, schedule(0));
      const databaseName = `qa-snapshot-growth-${crypto.randomUUID()}`;
      const database = await new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName);
        request.onupgradeneeded = () => {
          for (const store of ["snapshots", "latest", "offline-operations-v1"]) request.result.createObjectStore(store, { keyPath: "id" });
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const protectedRows = {
        snapshots: [{ id: "football-session-planner-v3-quota-fallback-synthetic", value: "retained recovery", principalScope: "other-owner" }],
        latest: [{ id: "session-save:synthetic-review", status: "review", value: "retained conflict" }],
        "offline-operations-v1": [{ id: "synthetic-operation", status: "pending", value: "retained offline edit" }],
      };
      await new Promise((resolve, reject) => {
        const tx = database.transaction(Object.keys(protectedRows), "readwrite");
        for (const [name, rows] of Object.entries(protectedRows)) for (const row of rows) tx.objectStore(name).put(row);
        tx.oncomplete = resolve; tx.onabort = () => reject(tx.error);
      });
      let queuedWrites = 0, timer = 0;
      // Control only scheduling so automatic startup timers cannot contaminate phases.
      const win = { localStorage, indexedDB, crypto, location: { href: "https://synthetic.invalid" },
        setTimeout: () => ++timer, clearTimeout() {}, addEventListener() {} };
      const service = createDataSafetyRuntimeService({ win, documentRef: document, navigatorRef: {}, storageConstructor: Storage,
        databaseName, protectedStorageKeys: [libraryKey, scheduleKey],
        getCentralStateBridge: () => ({ getReadScope: () => "synthetic-owner", getStatus: () => ({}) }),
        queueCentralStateWrite: () => { queuedWrites++; return true; },
      });
      service.install();
      const bytes = row => new Blob([JSON.stringify(row)]).size;
      const dump = name => new Promise((resolve, reject) => {
        const request = database.transaction(name, "readonly").objectStore(name).getAll();
        request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
      });
      const measure = async phase => {
        const history = (await dump("snapshots")).filter(row => row.schema);
        const latest = (await dump("latest")).find(row => row.id === "latest");
        return { phase, historyRows: history.length, historyJsonUtf8Bytes: history.reduce((sum, row) => sum + bytes(row), 0),
          latestJsonUtf8Bytes: latest ? bytes(latest) : 0,
          libraryPayloadCopies: history.filter(row => row.storage?.[libraryKey] === library).length + Number(latest?.storage?.[libraryKey] === library) };
      };
      const measurements = [], originals = new Map();
      async function capture(reason, edit) {
        if (!await service.saveSnapshot(reason)) throw new Error("Snapshot failed at " + reason);
        const latest = (await dump("latest")).find(row => row.id === "latest");
        if (latest.storage[libraryKey] !== library || latest.storage[scheduleKey] !== schedule(edit)) {
          throw new Error("Capture does not contain the intended values");
        }
        // The latest pointer carries extra lookup metadata outside the snapshot.
        const { sourceSnapshotId, recentSnapshotRefs, ...original } = latest;
        if (!sourceSnapshotId || originals.has(sourceSnapshotId)) throw new Error("Missing distinct recovery version");
        originals.set(sourceSnapshotId, JSON.stringify({ ...original, id: sourceSnapshotId }));
      }
      await capture("baseline", 0);
      measurements.push(await measure("baseline"));
      for (let n = 0; n < 12; n++) {
        if (!await service.saveSnapshot("unchanged")) throw new Error("Unchanged save failed");
      }
      measurements.push(await measure("unchanged-12"));
      // Same payload but new recovery context is deliberately not an identical backup.
      service.recordWrite(scheduleKey, schedule(0), { requirePersisted: true });
      await capture("new-pending-generation", 0);
      measurements.push(await measure("same-payload-new-generation"));
      for (let n = 1; n <= 36; n++) {
        localStorage.setItem(scheduleKey, schedule(n));
        await capture("tiny-edit", n);
        if ([1, 10, 30, 36].includes(n)) measurements.push(await measure(`edit-${n}`));
      }
      const retained = {};
      for (const [name, rows] of Object.entries(protectedRows)) {
        const current = await dump(name);
        retained[name] = rows.every(row => JSON.stringify(current.find(candidate => candidate.id === row.id)) === JSON.stringify(row));
      }
      const latest = (await dump("latest")).find(row => row.id === "latest");
      (await service.openDatabase()).close(); database.close();
      const reopened = await new Promise((resolve, reject) => {
        const request = indexedDB.open(databaseName);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      let exactVersions = 0;
      try {
        const options = { scope: "synthetic-owner", currentScope: () => "synthetic-owner", keys: [libraryKey, scheduleKey] };
        for await (const row of readModuleSnapshots(reopened, "snapshots", options)) {
          if (row.id === protectedRows.snapshots[0].id) continue;
          if (originals.get(row.id) !== JSON.stringify(row)) throw new Error("Recovery version changed");
          originals.delete(row.id);
          exactVersions++;
        }
      } finally { reopened.close(); }
      return { databaseName, libraryKiB, libraryJsonUtf8Bytes: new Blob([library]).size, changedPayloadUtf8Bytes: new Blob([schedule(36)]).size,
        measurements, exactVersions, missingVersions: originals.size, retained, queuedWrites,
        originalLibraryUnchanged: localStorage.getItem(libraryKey) === library,
        latestEditPresent: latest.storage[scheduleKey] === schedule(36),
        pendingGenerationRetained: latest.saveContext.entries[scheduleKey]?.pendingCentralSync === true,
        metric: "Serialized JSON UTF-8 bytes; not browser physical usage or localStorage quota." };
    }, libraryKiB);
    result.restoredVersions = await restoreVersions(page, databaseName);
    const reportPath = testInfo.outputPath("snapshot-growth.json");
    await writeFile(reportPath, JSON.stringify(result, null, 2));
    await testInfo.attach("snapshot-growth.json", { path: reportPath, contentType: "application/json" });
    expect(result.missingVersions).toBe(0);
    expect(result.exactVersions).toBe(38);
    expect(result.restoredVersions).toBe(result.exactVersions);
    expect(result.originalLibraryUnchanged).toBe(true);
    expect(result.latestEditPresent).toBe(true);
    expect(result.pendingGenerationRetained).toBe(true);
    expect(Object.values(result.retained)).toEqual([true, true, true]);
    expect(result.queuedWrites).toBe(37);
    const [baseline, unchanged, newGeneration] = result.measurements;
    expect(unchanged.historyRows).toBe(baseline.historyRows);
    expect(unchanged.historyJsonUtf8Bytes).toBe(baseline.historyJsonUtf8Bytes);
    expect(unchanged.latestJsonUtf8Bytes).toBe(baseline.latestJsonUtf8Bytes);
    expect(newGeneration.historyRows).toBeGreaterThan(baseline.historyRows);
    expect(result.measurements.at(-1).historyRows).toBe(result.exactVersions);
  });
}
