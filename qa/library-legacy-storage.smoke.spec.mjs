import { test, expect } from "@playwright/test";

async function exerciseRelocation(page, scenario) {
  // Use an isolated same-origin page so neither app startup nor a cache shim
  // can mask the actual localStorage and IndexedDB contents.
  await page.route("**/qa-legacy-library", route => route.fulfill({
    contentType: "text/html", body: "<!doctype html><title>Library storage test</title>",
  }));
  await page.goto("/qa-legacy-library");
  return page.evaluate(async scenario => {
    const { createLibrarySaveStore } = await import("/src/modules/exercise-library/library-save-store.mjs");
    const { createLibrarySaveClient } = await import("/src/modules/exercise-library/library-save-client.mjs");
    const { relocateLegacyLibrary } = await import("/src/modules/exercise-library/library-legacy-storage.mjs");
    const key = "football-session-exercise-library-v1", backupKey = "football-session-exercise-library-backup-v1";
    const manifestKey = "football-data-safety-v1", scope = "qa-library-owner";
    const exercises = [{ id: "qa-one", title: "Synthetic drill", notes: "a".repeat(300 * 1024) }];
    const raw = JSON.stringify(exercises);
    const envelope = { schema: backupKey, count: 1, savedAt: "2026-12-24T12:00:00.000Z", exercises };
    const backup = JSON.stringify(envelope);
    const entries = { [key]: { principalScope: scope, serverRevision: 7 }, [backupKey]: { principalScope: scope } };
    if (scenario === "pending") entries[key].pendingCentralSync = true;
    if (scenario === "prepared backup") entries[backupKey].localWritePrepared = true;
    if (scenario === "foreign") entries[key].principalScope = "other-owner";
    let expectedBackup = scenario === "different exercises"
      ? JSON.stringify({ ...envelope, exercises: [{ ...exercises[0], title: "Unsent edit" }] }) : backup;
    localStorage.setItem(key, raw);
    localStorage.setItem(backupKey, expectedBackup);
    localStorage.setItem(manifestKey, JSON.stringify({ entries }));
    const databaseName = "qa-legacy-" + crypto.randomUUID();
    const unavailable = scenario === "unavailable IndexedDB";
    const store = createLibrarySaveStore({ databaseName, indexedDB: unavailable ? null : indexedDB });
    let requests = 0, removals = 0, current = true;
    const makeClient = store => createLibrarySaveClient({ store, getScope: () => scope,
      canWrite: () => true, send: async () => { requests++; return { ok: false }; } });
    const client = makeClient(store);
    const central = scenario === "unconfirmed edits" ? JSON.stringify([{ ...exercises[0], title: "Central" }]) : raw;
    await client.observe(key, central, 7);
    if (scenario === "journal pending") {
      await store.putPending({ scope, key, change: { schema: 1, id: "unsent", key, records: [] }, createdAt: 1 });
    }
    if (scenario === "aborted archive") {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        const request = add.apply(this, args);
        if (this.name === "recovery") this.transaction.abort();
        return request;
      };
    }
    const result = await relocateLegacyLibrary({
      win: window, client, scope, isCurrent: () => current, canWrite: () => scenario !== "denied",
      readNative: name => localStorage.getItem(name),
      removeNative: name => { removals++; localStorage.removeItem(name); },
      revision: 7, serverValue: central, serverBackup: scenario === "unconfirmed edits" ? undefined : backup,
      exclusive: async () => {
        if (scenario === "changed backup") {
          expectedBackup = JSON.stringify({ ...envelope, savedAt: "2026-12-24T12:01:00.000Z" });
          localStorage.setItem(backupKey, expectedBackup);
        }
        if (scenario === "scope changed") current = false;
        return scenario !== "another tab";
      },
    });
    const status = result?.status;
    const retained = localStorage.getItem(key) === raw && localStorage.getItem(backupKey) === expectedBackup;
    const removed = localStorage.getItem(key) === null && localStorage.getItem(backupKey) === null;
    await store.close();
    if (scenario !== "success" && scenario !== "journal pending") return { status, retained, removals, requests };
    const reopened = createLibrarySaveStore({ databaseName });
    try {
      const offlineClient = makeClient(reopened);
      const exported = await offlineClient.exportRecovery();
      if (scenario === "journal pending") return { status, retained, removals, requests,
        pending: exported.pending.map(row => row.change.id) };
      const baseline = await reopened.baseline(scope, key);
      const offline = await offlineClient.loadOffline(key);
      const { importLibraryRecovery } = await import("/src/modules/exercise-library/library-recovery-import.mjs");
      const review = await importLibraryRecovery({ payload: { libraryRecovery: exported }, client: offlineClient, getScope: () => scope });
      const foreign = await reopened.exportScope("other-owner");
      return {
        status, removed, requests, reclaimed: result?.bytes > 0, importReviewCount: review.reviewCount,
        original: exported.recovery.some(row => row.scope === scope && row.key === key &&
          row.value === raw && row.metadata?.backupValue === backup),
        foreignCount: foreign.recovery.length,
        baseline: baseline?.value === raw && baseline.revision === 7,
        offline: offline?.value === raw && offline.revision === 7 && !offline.pending,
      };
    } finally { await reopened.close(); }
  }, scenario);
}

test("Library relocation preserves both original payloads and the scoped offline baseline through reopen", async ({ page }) => {
  expect(await exerciseRelocation(page, "success")).toEqual({
    status: "moved", removed: true, requests: 0, reclaimed: true, original: true, importReviewCount: 0,
    foreignCount: 0, baseline: true, offline: true,
  });
});

for (const scenario of ["pending", "prepared backup", "foreign", "different exercises", "changed backup", "unconfirmed edits",
  "scope changed", "denied", "another tab", "unavailable IndexedDB", "aborted archive", "journal pending"]) {
  test(`Library relocation leaves original native bytes intact for ${scenario}`, async ({ page }) => {
    const result = await exerciseRelocation(page, scenario);
    expect(result.status).not.toBe("moved");
    expect(result).toMatchObject({ retained: true, removals: 0, requests: 0 });
    if (scenario === "journal pending") expect(result.pending).toEqual(["unsent"]);
  });
}
