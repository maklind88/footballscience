import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/medical-merge.js');
  await page.evaluate(async () => {
    const { retentionHarness } = await import('/qa/helpers/snapshot-preservation-harness.mjs');
    const { collectIndexedDbStorageHealth } = await import('/src/core/indexeddb-storage-health.mjs');
    const { inspectSafetyHistory } = await import('/src/core/storage-history-inspection.mjs');
    const name = 'football-science-data-safety-v1', stores = ['snapshots', 'latest', 'offline-operations-v1'];
    await new Promise((resolve, reject) => {
      const open = indexedDB.open(name);
      open.onupgradeneeded = () => stores.forEach(store => open.result.createObjectStore(store, { keyPath: 'id' }));
      open.onsuccess = () => { open.result.close(); resolve(); };
      open.onerror = reject;
    });
    const h = await retentionHarness({ name });
    const rows = Array.from({ length: 140 }, (_, i) => h.row('private-' + String(i).padStart(3, '0')));
    rows[0] = { id: rows[0].id, archiveFormat: 'block-v1', bytes: new Uint8Array(8192).fill(91) };
    rows[70].saveContext.entries.key.pendingCentralSync = true;
    const latest = { id: 'latest', sourceSnapshotId: rows[138].id, recentSnapshotRefs: [{ id: rows[139].id }] };
    await h.putMany('snapshots', rows);
    await h.putMany('latest', [latest, { id: 'session-save:private-edit', status: 'review' }]);
    await h.putMany('offline-operations-v1', [{ id: 'private-operation', status: 'pending' }]);
    const snapshotPolicy = { schema: rows[1].schema, hashString: h.hashString };
    const quick = async limits => (await collectIndexedDbStorageHealth({ indexedDB, snapshotPolicy, ...limits })).databases[0];
    window.historyFixture = {
      h, latest, quick, dump: async () => JSON.stringify(await Promise.all(stores.map(h.all))),
      inspect: (expected, onProgress) => inspectSafetyHistory({ indexedDB, expected, snapshotPolicy, onProgress }),
    };
  });
});

for (const [reason, limits] of [['bytes', { maxBytes: 12288 }], ['records', { maxRecords: 30 }]]) {
  test('history inspection preserves every row and matches an unrestricted inventory after hitting ' + reason, async ({ page }) => {
    const result = await page.evaluate(async limits => {
      const { h, quick, dump, inspect } = window.historyFixture;
      const before = await dump(), expected = await quick(limits), reference = await quick();
      const modes = new Set(), progress = [], original = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (stores, mode, ...args) {
        modes.add(mode ?? 'readonly');
        return original.call(this, stores, mode, ...args);
      };
      let full;
      try { full = await inspect(expected, update => progress.push(update)); }
      finally { IDBDatabase.prototype.transaction = original; }
      const unchanged = before === await dump();
      h.db.close();
      for (const db of [reference, full]) for (const key of ['stores', 'groups', 'protection'])
        db[key].sort((a, b) => a.label.localeCompare(b.label));
      return { limited: expected.stoppedBecause, modes: [...modes], unchanged, progress, full, reference };
    }, limits);
    expect(result.limited).toBe(reason);
    expect(result.modes).toEqual(['readonly']);
    expect(result.unchanged).toBe(true);
    expect(result.full).toMatchObject({ status: 'complete', records: 143, totalRecords: 143, binaryBytes: 8192 });
    expect(result.full).toEqual(result.reference);
    expect(result.full.protection).toContainEqual(expect.objectContaining({ label: 'Referenced by latest copies', records: 2 }));
    expect(result.progress.some(step => step.records > 0 && step.records < step.totalRecords)).toBe(true);
    expect(JSON.stringify(result)).not.toMatch(/private-|actor-A|Saved content/);
  });
}

for (const change of ['snapshot key', 'recent reference']) {
  test('history inspection rejects a concurrent change to a ' + change + ' even when counts stay equal', async ({ page }) => {
    const result = await page.evaluate(async change => {
      const { h, latest, quick, inspect } = window.historyFixture;
      const expected = await quick({ maxRecords: 30 });
      let write, rejected = false;
      try {
        await inspect(expected, ({ records, totalRecords }) => {
          if (write || records < 10 || records >= totalRecords) return;
          if (change === 'recent reference') {
            write = h.putMany('latest', [{ ...latest, recentSnapshotRefs: [{ id: 'private-075' }] }]);
          } else {
            write = new Promise((resolve, reject) => {
              const tx = h.db.transaction('snapshots', 'readwrite'), store = tx.objectStore('snapshots');
              store.delete('private-001');
              store.put(h.row('private-001-new'));
              tx.oncomplete = resolve;
              tx.onabort = reject;
            });
          }
        });
      } catch { rejected = true; }
      await write;
      const count = (await quick()).totalRecords;
      h.db.close();
      return { wrote: Boolean(write), rejected, count };
    }, change);
    expect(result).toEqual({ wrote: true, rejected: true, count: 143 });
  });
}

async function openLimitedDialog(page, { large = false, otherFailure = false } = {}) {
  await page.evaluate(async ({ large, otherFailure }) => {
    const { openStorageHealth } = await import('/src/core/storage-health-dialog.mjs');
    const { h } = window.historyFixture;
    if (large) {
      const payload = 'private-payload!'.repeat(65536);
      await h.putMany('snapshots', Array.from({ length: 18 }, (_, i) => ({ id: 'large-' + i, payload })));
    } else {
      await h.putMany('snapshots', Array.from({ length: 861 }, (_, i) => ({ id: 'extra-' + i })));
    }
    if (otherFailure) {
      await new Promise(resolve => {
        const open = indexedDB.open('football-science-library-v1');
        open.onupgradeneeded = () => {
          open.result.createObjectStore('pending');
          open.result.createObjectStore('unknown');
        };
        open.onsuccess = () => { open.result.close(); resolve(); };
      });
    }
    window.platformAuthStore = { getStorageHealthScope: () => 'actor-A' };
    await openStorageHealth({ documentRef: document, storage: localStorage, indexedDB,
      snapshotPolicy: { schema: 'football-science-backup-v1', hashString: h.hashString } });
  }, { large, otherFailure });
  return page.getByRole('dialog', { name: 'Storage health' });
}

test('size-limited quick results can be completed in a worker without losing pinned or pending rows', async ({ page }) => {
  const dialog = await openLimitedDialog(page, { large: true });
  await expect(dialog).toContainText('Inspection stopped at size limit');
  await dialog.getByRole('button', { name: 'Check all history' }).click();
  await expect(dialog.getByRole('status')).toHaveText('Available storage information read. No data was changed.');
  await expect(dialog).toContainText('Safety snapshots and recovery · 158 of 158 rows inspected');
  await expect(dialog).toContainText('Safety and Sessions: 161 rows inspected of 161 stored rows');
  for (const text of ['Shared pending operations: 1', 'Sessions review edits: 1', 'Referenced by latest copies: 2',
    'Acknowledged automatic history: 136', 'Pending or prepared work retained: 1']) await expect(dialog).toContainText(text);
  await expect(dialog).not.toContainText(/private-|incomplete scan|Inspection stopped|inventory is incomplete/);
  expect(await page.evaluate(async () => {
    const { h } = window.historyFixture;
    const rows = await h.all('snapshots');
    const intact = rows.filter(row => row.id.startsWith('large-') && row.payload === 'private-payload!'.repeat(65536)).length;
    return [rows.length, intact, (await h.all('latest')).length, (await h.all('offline-operations-v1')).length];
  })).toEqual([158, 18, 2, 1]);
});

test('history completion keeps a separate storage failure visible', async ({ page }) => {
  const dialog = await openLimitedDialog(page, { otherFailure: true });
  await dialog.getByRole('button', { name: 'Check all history' }).click();
  await expect(dialog).toContainText('Safety snapshots and recovery · 1001 of 1001 rows inspected');
  await expect(dialog.getByRole('status')).toContainText('Storage check incomplete');
  await expect(dialog).toContainText('unsupported collections were not inspected');
});

test('stopping, switching account or closing terminates the reader and ignores late replies', async ({ page }) => {
  const dialog = await openLimitedDialog(page);
  await page.evaluate(() => {
    window.stopped = 0;
    window.Worker = class {
      postMessage() { window.reply = () => this.onmessage({ data: { progress: { records: 12 } } }); }
      terminate() { window.stopped++; }
    };
  });
  const start = dialog.getByRole('button', { name: 'Check all history' });
  await start.click();
  await dialog.getByRole('button', { name: 'Stop check' }).click();
  await expect(dialog).toContainText('Full check stopped');
  await start.click();
  await page.evaluate(() => { dispatchEvent(new CustomEvent('platform:user-change')); window.reply(); });
  await expect(dialog.getByRole('status')).toHaveText('Account or team changed. Reopen this check.');
  await expect(dialog).not.toContainText('Safety and Sessions');
  await dialog.getByRole('button', { name: 'Close storage health' }).click();
  // The close event runs after the dialog leaves the accessibility tree.
  await expect(page.locator('dialog[data-storage-health]')).toHaveCount(0);
  await openLimitedDialog(page);
  await start.click();
  await dialog.getByRole('button', { name: 'Close storage health' }).click();
  await expect(page.locator('dialog[data-storage-health]')).toHaveCount(0);
  expect(await page.evaluate(() => window.stopped)).toBe(3);
});

test('a failed worker leaves the limited results intact', async ({ page }) => {
  const dialog = await openLimitedDialog(page);
  await expect(dialog.getByRole('status')).toContainText('1,000 of 1,001 history records');
  await page.evaluate(() => { window.Worker = class { constructor() { throw new Error('private-details'); } }; });
  await dialog.getByRole('button', { name: 'Check all history' }).click();
  await expect(dialog.getByRole('status')).toContainText('Storage check incomplete');
  await expect(dialog).toContainText('Inspection stopped at row limit');
  await expect(dialog).not.toContainText('private-details');
});
