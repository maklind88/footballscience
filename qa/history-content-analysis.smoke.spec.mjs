import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/medical-merge.js');
  await page.evaluate(async () => {
    const { createHistoryAnalysis } = await import('/src/core/history-content-analysis.mjs');
    const { historyRow } = await import('/qa/helpers/compact-history-fixture.mjs');
    const scope = 'private-account-team', allowedKeys = ['private-a', 'private-b'];
    const row = (id, storage) => {
      const [[key, value]] = Object.entries(storage);
      const copy = historyRow('private-id-' + id, scope, key, value);
      copy.storage = storage;
      for (const name of Object.keys(storage)) copy.saveContext.entries[name] = {
        principalScope: scope, pendingCentralSync: id % 2 === 0, writes: id + 1, serverRevision: id,
      };
      return copy;
    };
    const compare = async rows => {
      const before = JSON.stringify(rows);
      const analysis = createHistoryAnalysis({ scope, allowedKeys });
      for (const copy of rows) await analysis.inspect(copy);
      const counts = analysis.summarize();
      if (JSON.stringify(rows) !== before) throw new Error('Inspection changed an input copy');
      return counts;
    };
    window.historyCases = { row, compare };
  });
});

test('module overlap is independent of review order, pending flags and whole-snapshot identity', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { row, compare } = window.historyCases;
    const rows = [
      row(0, { 'private-a': 'shared A', 'private-b': 'shared B' }),
      row(1, { 'private-a': 'shared A', 'private-b': 'unique B' }),
      row(3, { 'private-b': 'shared B', 'private-a': 'unique A' }),
      row(4, { 'private-a': 'private content', 'private-b': 'more private content' }),
    ];
    return [await compare(rows), await compare([...rows].reverse())];
  });
  const expected = { unique: 1, partial: 2, repeated: 1, uncompared: 0 };
  expect(result).toEqual([expected, expected]);
});

test('the module key and the exact stored string must both match', async ({ page }) => {
  const counts = await page.evaluate(async () => {
    const { row, compare } = window.historyCases;
    return compare([
      row(0, { 'private-a': 'same text' }), row(1, { 'private-b': 'same text' }),
      row(2, { 'private-a': '{"x": 1}' }), row(3, { 'private-a': '{"x" :1}' }),
      row(4, { 'private-a': '\ud800' }), row(5, { 'private-a': '\ufffd' }),
    ]);
  });
  expect(counts).toEqual({ unique: 6, partial: 0, repeated: 0, uncompared: 0 });
});

test('unreviewable copies contribute no content to matching and disclose only their count', async ({ page }) => {
  const counts = await page.evaluate(async () => {
    const { row, compare } = window.historyCases;
    const rows = Array.from({ length: 11 }, (_, i) => row(i, { 'private-a': 'private content', 'private-b': 'retained' }));
    rows[1].saveContext.scope = 'another team';
    rows[2].saveContext.entries['private-b'].principalScope = 'another account';
    rows[3].recoveryCopies = { retained: 'private draft' };
    rows[4].recoveryState = { pending: true };
    rows[5].recoverySeparations = ['private-a'];
    rows[6].archiveFormat = 'history-v1';
    rows[7].futureField = true;
    rows[8].saveContext.futureField = true;
    rows[9] = row(9, { 'private-a': 'private content', forbidden: 'retained' });
    rows[10].storage['private-b'] = { content: 'private draft' };
    return compare(rows);
  });
  expect(counts).toEqual({ unique: 1, partial: 0, repeated: 0, uncompared: 10 });
});

async function openComparison(page, { admin = true, large = false, archive } = {}) {
  await page.evaluate(async ({ admin, large, archive }) => {
    const { openStorageHealth } = await import('/src/core/storage-health-dialog.mjs');
    const { row } = window.historyCases, scope = 'private-account-team';
    window.reviewAuthorized = admin;
    const copies = [
      row(1, { 'private-a': 'a' }), row(2, { 'private-a': 'a' }),
      row(3, { 'private-a': 'a', 'private-b': 'b' }),
      row(4, { 'private-a': 'private secret' }),
      row(5, { 'private-a': 'private secret' }),
    ];
    copies[4].saveContext.scope = 'another team';
    let encode;
    if (archive) {
      const { createArchiveEncoder } = await import('/src/core/browser-archive-codec.mjs');
      encode = createArchiveEncoder(scope);
      const image = 'data:image/png;base64,' + 'ABCD'.repeat(24);
      copies[0] = { ...row(1, { 'private-a': image }), id: '1790000000000-a', reason: 'autosave' };
      copies[1].storage['private-a'] = image;
      // Foreign blocks are deliberately absent. This manifest must never be resolved.
      copies[4].saveContext.entries['private-a'].principalScope = 'another team';
      copies[4] = (await createArchiveEncoder('another team')(copies[4])).manifest;
      copies.push({ ...copies[0], id: '1790000000001-a', recoveryState: { 'private-a': { value: 'retained' } } });
    }
    if (large) {
      for (let i = 0; i < 1501; i++) copies.push({ id: 'legacy-' + i });
    }
    const db = await new Promise(resolve => {
      const open = indexedDB.open('football-science-data-safety-v1');
      open.onupgradeneeded = () => {
        open.result.createObjectStore('snapshots', { keyPath: 'id' });
        open.result.createObjectStore('latest', { keyPath: 'id' });
      };
      open.onsuccess = () => resolve(open.result);
    });
    const tx = db.transaction(['snapshots', 'latest'], 'readwrite');
    copies.forEach(copy => tx.objectStore('snapshots').add(copy));
    if (archive) tx.objectStore('latest').add({ ...copies[3], id: 'latest', sourceSnapshotId: copies[3].id });
    await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject; });
    if (archive) {
      const { replaceHistory } = await import('/src/core/browser-archive-store.mjs');
      for (const original of [copies[0], copies[5]]) {
        const packet = await encode(original);
        const saved = await replaceHistory(db, packet, () => true, () => true);
        if (!saved.written) throw new Error('Synthetic migration did not complete');
        if (original !== copies[5] || archive !== 'corrupt') continue;
        const draft = [...packet.blocks.values()].find(block => block.id.includes(':draft:'));
        new Uint8Array(draft.bytes)[0] ^= 1;
        const tamper = db.transaction('snapshots', 'readwrite');
        tamper.objectStore('snapshots').put(draft);
        await new Promise((resolve, reject) => { tamper.oncomplete = resolve; tamper.onabort = reject; });
      }
    }
    const dump = () => new Promise(resolve => {
      const read = db.transaction('snapshots').objectStore('snapshots').getAll();
      read.onsuccess = () => resolve(JSON.stringify(read.result, (_, value) =>
        value instanceof ArrayBuffer ? [...new Uint8Array(value)] : value));
    });
    const before = await dump();
    window.unchanged = async () => before === await dump();
    window.platformAuthStore = { getStorageHealthScope: () => scope };
    await openStorageHealth({ documentRef: document, storage: localStorage, indexedDB,
      getSnapshotScope: () => window.reviewAuthorized ? scope : '',
      getSnapshotActor: () => 'private-actor', protectedStorageKeys: ['private-a', 'private-b'] });
  }, { admin, large, archive });
  return page.getByRole('dialog', { name: 'Storage health' });
}

test('compare verified archives with plain versions while measuring each physical block once', async ({ page }) => {
  const dialog = await openComparison(page, { archive: 'valid' });
  await dialog.getByRole('button', { name: 'Compare saved history' }).click();
  const panel = dialog.getByRole('region', { name: 'Saved content comparison' });
  await expect(panel).toContainText('4 of 6 versions compared');
  await expect(panel).toContainText('2 outside this review');
  await expect(panel).toContainText('Archived versions verified for this account and team · 2');
  await expect(panel).toContainText('Archive blocks counted separately · 3');
  await expect(panel).toContainText('All module contents also found elsewhere · 2');
  await expect(dialog).toContainText('Safety snapshots and recovery · 9 of 9 rows inspected');
  await expect(dialog).toContainText('Archived safety versions: 3 rows');
  await expect(dialog).toContainText('Archived image blocks: 1 rows');
  await expect(dialog).toContainText('Archived draft blocks: 2 rows');
  await expect(dialog).not.toContainText(/private-|private secret|another team|base64/);
  expect(await page.evaluate(() => window.unchanged())).toBe(true);
});

test('a damaged archive with recovery metadata withholds the entire comparison', async ({ page }) => {
  const dialog = await openComparison(page, { archive: 'corrupt' });
  await dialog.getByRole('button', { name: 'Compare saved history' }).click();
  await expect(dialog.getByRole('status')).toContainText('Storage check incomplete');
  await expect(dialog).not.toContainText(/Saved content comparison|private-|private secret|another team|base64/);
  expect(await page.evaluate(() => window.unchanged())).toBe(true);
});

test('inventory without review access measures damaged archives without opening them', async ({ page }) => {
  const dialog = await openComparison(page, { admin: false, large: true, archive: 'corrupt' });
  await dialog.getByRole('button', { name: 'Check all history' }).click();
  await expect(dialog).toContainText('1510 of 1510 rows inspected');
  await expect(dialog).not.toContainText(/Saved content comparison|Archive blocks counted separately|private secret/);
  expect(await page.evaluate(() => window.unchanged())).toBe(true);
});

for (const large of [false, true]) test('admin sees dated matches only for their own reviewable copies · large ' + large, async ({ page }) => {
  const dialog = await openComparison(page, { large });
  await dialog.getByRole('button', { name: large ? 'Check all history' : 'Compare saved history' }).click();
  const panel = dialog.getByRole('region', { name: 'Saved content comparison' });
  await expect(panel).toContainText('4 of ' + (large ? 1506 : 5) + ' rows compared');
  await expect(panel).toContainText('Only unique module contents · 1');
  await expect(panel).toContainText('Mix of unique and shared contents · 1');
  await panel.getByText('All module contents also found elsewhere · 2').click();
  await expect(panel.getByText('0 unique · 1 shared · Set 1')).toHaveCount(2);
  await expect(panel.locator('time')).toHaveCount(2);
  await expect(dialog).not.toContainText(/private-|private secret|another team/);
  expect(await page.evaluate(() => window.unchanged())).toBe(true);
  await page.evaluate(() => { window.reviewAuthorized = false; });
  await expect(dialog.getByRole('status')).toContainText('Account or team changed');
  await expect(panel).toHaveCount(0);
});

test('an inventory without admin review access never exposes comparison data', async ({ page }) => {
  const dialog = await openComparison(page, { admin: false, large: true });
  await dialog.getByRole('button', { name: 'Check all history' }).click();
  await expect(dialog).toContainText('1506 of 1506 rows inspected');
  await expect(dialog).not.toContainText(/Saved content comparison|Compare saved history|private secret/);
  expect(await page.evaluate(() => window.unchanged())).toBe(true);
});

test('a hidden personal Home task cannot influence the visible comparison', async ({ page }) => {
  const counts = await page.evaluate(async () => {
    const { createHistoryAnalysis } = await import('/src/core/history-content-analysis.mjs');
    const { homeTasksStorageKey: key } = await import('/src/modules/home/tasks.mjs');
    const { row } = window.historyCases;
    const analysis = createHistoryAnalysis({ scope: 'private-account-team', allowedKeys: [key], actorId: 'actor' });
    await analysis.inspect(row(1, { [key]: '[]' }));
    await analysis.inspect(row(2, { [key]: JSON.stringify([{ id: 'hidden', scope: 'personal',
      title: 'Hidden', createdBy: 'other', assignedTo: 'other' }]) }));
    await analysis.inspect(row(3, { [key]: 'corrupt' }));
    return analysis.summarize();
  });
  expect(counts).toEqual({ unique: 0, partial: 0, repeated: 2, uncompared: 1 });
});

test('a legacy comparison uses only modules with matching owner and two matching receipts', async ({ page }) => {
  const result = await page.evaluate(async () => {
    const { createHistoryAnalysis } = await import('/src/core/history-content-analysis.mjs');
    const { hashString } = await import('/src/core/data-safety-hash.mjs');
    const { isReviewableSnapshot } = await import('/src/core/snapshot-history-format.mjs');
    const { row } = window.historyCases;
    const scope = 'private-account-team', allowedKeys = ['private-a', 'private-b'];
    const analysis = createHistoryAnalysis({ scope, allowedKeys });
    const rows = Array.from({ length: 14 }, (_, i) => {
      const copy = row(i, { 'private-a': 'allowed payload', 'private-b': 'different secret ' + i });
      copy.summary = { entries: Object.entries(copy.storage).map(([key, value]) => {
        copy.saveContext.entries[key].hash = hashString(value);
        return { key, size: value.length, hash: hashString(value) };
      }) };
      copy.saveContext.entries['private-b'].principalScope = 'private-other';
      return copy;
    });
    rows[2].saveContext.scope = 'another team';
    rows[3].saveContext.entries['private-a'].principalScope = 'another account';
    rows[4].summary.entries[0].size++;
    rows[5].summary.entries[0].hash = 'bad';
    rows[6].saveContext.entries['private-a'].hash = 'bad';
    rows[7].storage['private-a'] = 'changed payload';
    rows[8].recoveryState = { unresolved: true };
    rows[9].saveContext.entries['private-a'].localWritePrepared = true;
    rows[10].saveContext.entries['private-a'].deletedAt = '2026-12-01';
    rows[11].future = true;
    rows[12].summary.entries.push({ ...rows[12].summary.entries[0] });
    delete rows[13].saveContext.entries['private-a'].principalScope;
    const before = JSON.stringify(rows);
    for (const copy of rows) await analysis.inspect(copy);
    return { counts: analysis.summarize(), details: analysis.details(), unchanged: before === JSON.stringify(rows),
      reviewable: rows.some(copy => isReviewableSnapshot(copy, scope, new Set(allowedKeys))) };
  });
  expect(result.counts).toEqual({ unique: 0, partial: 0, repeated: 2, uncompared: 12 });
  expect(result.details).toHaveLength(2);
  expect(result.details.every(row => row.subset && row.unique === 0 && row.shared === 1)).toBe(true);
  expect(result.unchanged).toBe(true);
  expect(result.reviewable).toBe(false);
  expect(JSON.stringify(result)).not.toMatch(/private|secret|payload/);
});
