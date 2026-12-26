import { test, expect } from '@playwright/test';

test('snapshot explanations share the real retention predicate and preserve every byte', async ({ page }) => {
  await page.goto('/medical-merge.js');
  const result = await page.evaluate(async () => {
    const { retentionHarness } = await import('/qa/helpers/snapshot-preservation-harness.mjs');
    const { collectIndexedDbStorageHealth } = await import('/src/core/indexeddb-storage-health.mjs');
    const h = await retentionHarness({ name: 'football-science-data-safety-v1' });
    const rows = ['ack', 'pending', 'prepared', 'manual', 'recovery', 'unknown', 'pinned', 'deletion'].map(id => h.row(id));
    rows[1].saveContext.entries.key.pendingCentralSync = true;
    rows[2].saveContext.entries.key.localWritePrepared = true;
    rows[3].reason = 'before-restore'; rows[4].recoveryCopies.private = 'secret';
    rows[5].future = 'unknown'; rows[7].saveContext.entries.key.deletedAt = '2026-11-11T12:00:00Z';
    await h.putMany('snapshots', rows);
    await h.putMany('latest', [{ id: 'latest', sourceSnapshotId: 'pinned' }]);
    const before = JSON.stringify(await h.all('snapshots'));
    const modes = [], original = IDBDatabase.prototype.transaction;
    IDBDatabase.prototype.transaction = function(names, mode, ...args) { modes.push(mode); return original.call(this, names, mode, ...args); };
    let report;
    try { report = await collectIndexedDbStorageHealth({ indexedDB, snapshotPolicy: { schema: 'football-science-backup-v1', hashString: h.hashString } }); }
    finally { IDBDatabase.prototype.transaction = original; }
    const unchanged = before === JSON.stringify(await h.all('snapshots')); h.db.close();
    return { report, modes, unchanged };
  });
  expect(result.unchanged).toBe(true); expect(result.modes).toEqual(['readonly']);
  expect(result.report.databases[0].protection.map(r => [r.label, r.records])).toEqual(expect.arrayContaining([
    ['Acknowledged automatic history', 1], ['Pending or prepared work retained', 2], ['Manual or restore copy retained', 1],
    ['Recovery contents retained', 1], ['Unverified or unsupported history retained', 1], ['Referenced by latest copies', 1], ['Deletion metadata retained', 1],
  ]));
  expect(JSON.stringify(result.report)).not.toContain('secret');
  expect(JSON.stringify(result.report)).not.toContain('actor-A');
});

test('compact inventory counts binary bytes without decoding, writing or claiming recoverability', async ({ page }) => {
  await page.goto('/medical-merge.js');
  const result = await page.evaluate(async () => {
    const { seedCompactHistory, historyRow } = await import('/qa/helpers/compact-history-fixture.mjs');
    const { collectIndexedDbStorageHealth } = await import('/src/core/indexeddb-storage-health.mjs');
    await seedCompactHistory([historyRow('private-id', 'private-scope', 'key', 'private payload'.repeat(1000))]);
    const original = globalThis.DecompressionStream;
    globalThis.DecompressionStream = class { constructor() { throw new Error('Diagnostic may not decode'); } };
    try { return await collectIndexedDbStorageHealth({ indexedDB }); }
    finally { globalThis.DecompressionStream = original; }
  });
  const compact = result.databases.find(db => db.label === 'Additional saved copies');
  expect(compact.status).toBe('complete'); expect(compact.records).toBe(1);
  expect(compact.binaryBytes).toBeGreaterThan(0);
  expect(compact.approximateJsonUtf16Bytes).toBeLessThan(3000);
  expect(compact.groups[0].label).toContain('integrity not checked');
  expect(JSON.stringify(result)).not.toContain('private');
});

test('a rotation limit remains visible without turning a successful snapshot into a failed save', async ({ page }) => {
  await page.goto('/medical-merge.js');
  const result = await page.evaluate(async () => {
    const { preservationHarness } = await import('/qa/helpers/snapshot-preservation-harness.mjs');
    const h = await preservationHarness();
    await h.capture('actor-A', 1, true);
    const original = (await h.all('snapshots'))[0];
    const tx = h.db.transaction('snapshots', 'readwrite');
    for (let i = 0; i < 3001; i++) tx.objectStore('snapshots').put({ ...original, id: 'kept-' + i });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = () => reject(tx.error); });
    const countBefore = (await h.all('snapshots')).length;
    await h.capture('actor-A', 2, true);
    const countAfter = (await h.all('snapshots')).length;
    const state = { ...h.service.status }; h.db.close();
    const { openStorageHealth } = await import('/src/core/storage-health-dialog.mjs');
    window.platformAuthStore = { getStorageHealthScope: () => 'actor-A' };
    await openStorageHealth({ documentRef: document, storage: localStorage, indexedDB,
      getSnapshotRotation: () => state.lastSnapshotRotation });
    return { state, countBefore, countAfter };
  });
  expect(result.state.lastSnapshotRotation).toBe('limited');
  expect(result.state.lastSnapshotError).toBe('');
  expect(result.countAfter).toBe(result.countBefore + 1);
  await expect(page.getByRole('dialog')).toContainText('No copies were removed by that attempt');
});

for (const timing of ['during', 'after']) test(`account A to B to A invalidates storage health ${timing} inspection`, async ({ page }) => {
  await page.goto('/medical-merge.js');
  await page.evaluate(async timing => {
    const { openStorageHealth } = await import('/src/core/storage-health-dialog.mjs');
    localStorage.setItem('private-key', 'private-content');
    let release;
    const gate = new Promise(resolve => { release = resolve; });
    window.platformAuthStore = { getStorageHealthScope: () => 'actor-A' };
    const opening = openStorageHealth({ documentRef: document, storage: localStorage,
      navigatorRef: { storage: { estimate: () => gate } }, indexedDB });
    if (timing === 'after') { release({ usage: 100 }); await opening; }
    dispatchEvent(new CustomEvent('platform:user-change'));
    dispatchEvent(new CustomEvent('platform:user-change'));
    release({ usage: 100 }); await opening;
  }, timing);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('status')).toHaveText('Account or team changed. Reopen this check.');
  await expect(dialog).not.toContainText('Local browser storage:');
  expect(await page.evaluate(() => localStorage.getItem('private-key'))).toBe('private-content');
  await dialog.getByRole('button').click();
});

test('unknown collections and unread binary rows remain explicitly unclassified', async ({ page }) => {
  await page.goto('/medical-merge.js');
  const result = await page.evaluate(async () => {
    const { collectIndexedDbStorageHealth } = await import('/src/core/indexeddb-storage-health.mjs');
    const r = indexedDB.open('football-science-snapshots-compact-v1', 1);
    r.onupgradeneeded = () => {
      for (const name of ['versions', 'blocks', 'private-future-store']) r.result.createObjectStore(name, { keyPath: 'key' });
    };
    const db = await new Promise(resolve => { r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction(['versions', 'private-future-store'], 'readwrite');
    for (let i = 0; i < 2; i++) tx.objectStore('versions').put({ key: 'private-' + i, packet: { bytes: new Uint8Array(1024) } });
    tx.objectStore('private-future-store').put({ key: 'private', work: 'untouched' });
    await new Promise(resolve => { tx.oncomplete = resolve; });
    const limited = await collectIndexedDbStorageHealth({ indexedDB, maxBytes: 100 });
    const completeKnown = await collectIndexedDbStorageHealth({ indexedDB });
    const retained = await new Promise(resolve => {
      const read = db.transaction('private-future-store').objectStore('private-future-store').get('private');
      read.onsuccess = () => resolve(read.result.work);
    }); db.close();
    return { limited: limited.databases.find(db => db.label === 'Additional saved copies'),
      known: completeKnown.databases.find(db => db.label === 'Additional saved copies'), retained };
  });
  expect(result.limited).toMatchObject({ status: 'partial', stoppedBecause: 'bytes', records: 1, binaryBytes: 1024, totalRecords: null });
  expect(result.known).toMatchObject({ status: 'partial', stoppedBecause: 'unknown-stores', records: 2, unknownStores: 1, totalRecords: null });
  expect(result.retained).toBe('untouched');
  expect(JSON.stringify(result.limited)).not.toContain('private');
  expect(JSON.stringify(result.known)).not.toContain('private');
});

async function captureSession({ name, start, end, seedCount = 0, retained = [] }) {
  const { preservationHarness, retentionHarness } = await import('/qa/helpers/snapshot-preservation-harness.mjs');
  const h = await preservationHarness({ name });
  const expected = new Map(retained);
  if (seedCount) {
    const seed = await retentionHarness({ name: h.db.name });
    const originals = Array.from({ length: seedCount }, (_, i) => seed.row('000-' + i));
    await seed.putMany('snapshots', originals);
    seed.db.close();
    for (const row of originals) expected.set(row.id, JSON.stringify(row));
  }
  for (let generation = start; generation <= end; generation++) {
    const value = await h.capture('actor-A', generation);
    const row = (await h.all('snapshots')).find(item => item.storage[h.key] === value);
    const entry = row?.saveContext.entries[h.key];
    if (entry?.pendingCentralSync !== false || entry.serverRevision !== generation || expected.has(row.id))
      throw new Error('Missing distinct confirmed generation ' + generation);
    expected.set(row.id, JSON.stringify(row));
  }
  const rows = await h.all('snapshots');
  h.db.close();
  const unchanged = rows.length === expected.size && rows.every(row => expected.get(row.id) === JSON.stringify(row));
  return { name: h.db.name, retained: [...expected], unchanged, total: rows.length, state: h.service.status.lastSnapshotRotation };
}

test('automatic saves preserve all 45 existing and 40 newly confirmed versions byte for byte', async ({ page }) => {
  await page.goto('/medical-merge.js');
  const result = await page.evaluate(captureSession, { start: 1, end: 40, seedCount: 45 });
  expect(result).toMatchObject({ unchanged: true, total: 85, state: 'preserved' });
  await page.evaluate(async () => {
    const { openStorageHealth } = await import('/src/core/storage-health-dialog.mjs');
    window.platformAuthStore = { getStorageHealthScope: () => 'actor-A' };
    await openStorageHealth({ documentRef: document, storage: localStorage, indexedDB, getSnapshotRotation: () => 'preserved' });
  });
  await expect(page.getByRole('dialog')).toContainText('Automatic checks are read-only');
});

for (const reason of ['records', 'bytes']) {
  test('automatic limit pauses repeat scans on this connection and never prevents new saves · ' + reason, async ({ page }) => {
    await page.goto('/medical-merge.js');
    const result = await page.evaluate(async reason => {
      const { preservationHarness } = await import('/qa/helpers/snapshot-preservation-harness.mjs');
      const h = await preservationHarness();
      const tx = h.db.transaction('snapshots', 'readwrite');
      if (reason === 'records') {
        for (let i = 0; i < 3001; i++) tx.objectStore('snapshots').add({ id: 'old-' + i, payload: 'retained' });
      } else {
        tx.objectStore('snapshots').add({ id: 'old-archive', archiveFormat: 'history-v1', rawBytes: 51 * 1024 * 1024 });
      }
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject; });
      const dump = async () => JSON.stringify((await h.all('snapshots')).filter(row => row.id.startsWith('old-')));
      const before = await dump();
      let cursors = 0, counts = 0;
      const proto = IDBObjectStore.prototype, cursor = proto.openCursor, count = proto.count;
      proto.openCursor = function(...args) {
        if (this.name === 'snapshots') cursors++;
        return cursor.apply(this, args);
      };
      proto.count = function(...args) {
        if (this.name === 'snapshots') counts++;
        return count.apply(this, args);
      };
      try {
        for (let i = 1; i <= 4; i++) await h.capture('actor-A', i, true);
      } finally { proto.count = count; proto.openCursor = cursor; }
      const state = h.service.status.lastSnapshotRotation;
      const unchanged = before === await dump();
      const added = (await h.all('snapshots')).filter(row => !row.id.startsWith('old-')).length;
      h.db.close();
      return { cursors, counts, state, unchanged, added };
    }, reason);
    expect(result).toEqual({ cursors: reason === 'records' ? 0 : 1, counts: 1, state: 'limited', unchanged: true, added: 4 });
  });
}

test('a read error in the budget check is retried and cannot turn a committed snapshot into a failed save', async ({ page }) => {
  await page.goto('/medical-merge.js');
  const result = await page.evaluate(async () => {
    const { preservationHarness } = await import('/qa/helpers/snapshot-preservation-harness.mjs');
    const h = await preservationHarness(), original = IDBObjectStore.prototype.count;
    IDBObjectStore.prototype.count = () => { throw new Error('Synthetic failure'); };
    try { await h.capture('actor-A', 1); } finally { IDBObjectStore.prototype.count = original; }
    const first = h.service.status.lastSnapshotRotation;
    await h.capture('actor-A', 2);
    const rows = (await h.all('snapshots')).length;
    h.db.close();
    return { first, second: h.service.status.lastSnapshotRotation, rows, error: h.service.status.lastSnapshotError };
  });
  expect(result).toEqual({ first: 'failed', second: 'preserved', rows: 2, error: '' });
});

test('a fresh session preserves the previous 30 and all 35 new confirmations exactly', async ({ page }) => {
  await page.goto('/medical-merge.js');
  const before = await page.evaluate(captureSession, { start: 1, end: 30 });
  expect(before).toMatchObject({ total: 30, unchanged: true });
  await page.reload();
  const final = await page.evaluate(captureSession, { name: before.name, retained: before.retained, start: 31, end: 65 });
  expect(final).toMatchObject({ total: 65, unchanged: true, state: 'preserved' });
});

test('the automatic scan stays read-only over the former rotation threshold during an account change', async ({ page }) => {
  await page.goto('/medical-merge.js');
  const result = await page.evaluate(async () => {
    const { retentionHarness } = await import('/qa/helpers/snapshot-preservation-harness.mjs');
    const { createAutomaticHistoryCheck } = await import('/src/core/snapshot-retention-store.mjs');
    const h = await retentionHarness(), first = h.row('first'), second = h.row('second');
    const check = createAutomaticHistoryCheck({ snapshotStore: 'snapshots', latestStore: 'latest',
      maxSnapshots: 1, schema: first.schema, hashString: h.hashString });
    let active = true;
    await h.putMany('snapshots', [first]);
    await check(h.db, first, 0, () => active);
    await h.putMany('snapshots', [second]);
    const original = IDBObjectStore.prototype.openCursor, modes = [];
    IDBObjectStore.prototype.openCursor = function(...args) {
      modes.push(this.transaction.mode);
      const request = original.apply(this, args);
      request.addEventListener('success', () => { active = false; }, { once: true });
      return request;
    };
    try { await check(h.db, second, 0, () => active); }
    finally { IDBObjectStore.prototype.openCursor = original; }
    const rows = await h.all('snapshots');
    h.db.close();
    return { active, modes, preserved: JSON.stringify(rows) === JSON.stringify([first, second]) };
  });
  expect(result).toEqual({ active: false, modes: ['readonly'], preserved: true });
});
