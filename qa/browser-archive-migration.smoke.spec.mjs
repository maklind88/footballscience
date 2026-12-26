import { test, expect } from "@playwright/test";

async function setup(page) {
  await page.goto("/medical-merge.js");
  await page.evaluate(async () => {
    const databaseName = "football-science-data-safety-v1";
    const scope = "test-actor-and-team", key = "football-session-planner-v3";
    const db = await new Promise(resolve => {
      const request = indexedDB.open(databaseName);
      request.onupgradeneeded = () => {
        for (const name of ["latest", "snapshots"]) request.result.createObjectStore(name, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
    });
    const { migrateHistory } = await import("/src/core/browser-archive-migration.mjs");
    const { createArchiveEncoder, decodeArchived } = await import("/src/core/browser-archive-codec.mjs");
    const { readSnapshotHistory } = await import("/src/core/snapshot-history-reader.mjs");
    const { replaceHistory } = await import("/src/core/browser-archive-store.mjs");
    const { readModuleSnapshots } = await import("/src/core/browser-archive-module-reader.mjs");
    const { readStore } = await import("/src/core/browser-archive-read.mjs");
    const image = "data:image/webp;base64," + "AQAB".repeat(1100);
    const base = {
      id: "1790000000000-a", createdAt: "2026-12-24T00:00:00Z", reason: "autosave",
      schema: "football-science-backup-v1", app: "Football Science",
      storage: { [key]: JSON.stringify({ draft: "🎄 tränare \ud800", image, duplicate: image, other: "A".repeat(36000) }) },
      recoveryCopies: {}, recoverySeparations: [], recoveryState: {},
      saveContext: { scope, entries: { [key]: { principalScope: scope, pendingCentralSync: true, writes: 5 } } },
    };
    const rows = [base, { ...base, id: "1790000000001-a", recoveryState: { [key]: { value: "retained", entry: null } } },
      { ...base, id: "1790000000002-b", saveContext: { scope: "foreign", entries: {} } },
      { ...base, id: "1790000000003-c", saveContext: {} },
      { ...base, id: "1790000000004-d", saveContext: { scope, entries: { [key]: { principalScope: "foreign" } } } },
      { ...base, id: "1790000000005-e", reason: "manual-export" }, { ...base, id: "1790000000006-f" },
      { ...base, id: "1790000000007-f" }, { ...base, id: "football-session-planner-v3-quota-fallback", reason: "session-planner-quota-fallback" }];
    const latest = { ...base, id: "latest", sourceSnapshotId: rows[6].id, recentSnapshotRefs: [{ id: rows[7].id, scope }] };
    const read = (id, name = "snapshots") => readStore(db, name, store => store.get(id));
    const write = (data, name = "snapshots") => new Promise((resolve, reject) => {
      const tx = db.transaction(name, "readwrite");
      for (const row of data) tx.objectStore(name).put(row);
      tx.oncomplete = resolve;
      tx.onabort = reject;
    });
    await write(rows);
    await write([latest, { id: "session-save:draft", status: "pending", data: "original" }], "latest");
    const run = (extra = {}) => migrateHistory({ win: window, scope, current: () => true, probe: async () => () => true, ...extra });
    const history = id => readSnapshotHistory({ indexedDB, databaseName, scope, allowedKeys: new Set([key]), id });
    Object.assign(window, { a: { scope, db, rows, run, read, write, latest, key, decodeArchived,
      readModuleSnapshots, replaceHistory, prepare: createArchiveEncoder(scope), history } });
  });
}

test("pool identical images, preserve every version and enforce existing review rules after reopen", async ({ page }) => {
  await setup(page);
  const results = await page.evaluate(async () => {
    const { db, rows, read, run, latest, history, scope, key, readModuleSnapshots } = window.a;
    const first = await run(), second = await run();
    const retained = await Promise.all(rows.slice(2).map(row => read(row.id)));
    const byId = await history(rows[0].id), all = await history();
    const copy = await read(rows[1].id);
    const recovered = [];
    for await (const row of readModuleSnapshots(db, "snapshots", { scope, currentScope: () => scope, keys: [key] })) {
      if (row.id === rows[0].id || row.id === rows[1].id) recovered.push(row);
    }
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const reversal = await run({ expand: true });
    return { first, second, retained: same(retained, rows.slice(2)), latest: same(await read("latest", "latest"), latest),
      review: same(byId.rows, [rows[0]]) && !all.rows.some(r => r.id === rows[1].id),
      state: copy.archiveFormat, exact: same(recovered, rows.slice(0, 2)),
      reversal: reversal.migrated === 2 && same(await read(rows[0].id), rows[0]) && same(await read(rows[1].id), rows[1]),
      pending: (await read("session-save:draft", "latest")).status };
  });
  expect(results).toMatchObject({
    first: { migrated: 2, verified: 2, skipped: 5, pinned: 2, images: 4, newImages: 1, status: "complete" },
    second: { migrated: 0, verified: 2 }, retained: true, latest: true, review: true, state: "history-v1",
    exact: true, pending: "pending", reversal: true,
  });
});

for (const fault of ["tamper", "quota", "race", "pin", "access", "busy", "ownership", "no-source", "invalid-refs"]) test("preserve the exact original on " + fault, async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async fault => {
    const { rows, prepare, read, write, latest, run, db, replaceHistory } = window.a;
    let expected = rows[0], current = true;
    const prepared = await prepare(expected);
    if (fault === "tamper") {
      const block = prepared.blocks.values().next().value;
      const stored = structuredClone(block);
      new Uint8Array(stored.bytes)[0] ^= 1;
      await write([stored]);
    }
    if (fault === "race") { expected = { ...expected, recoveryCopies: { extra: "newer" } }; await write([expected]); }
    if (fault === "pin") await write([{ ...latest, sourceSnapshotId: expected.id }], "latest");
    if (fault === "ownership") await write([{ ...latest, saveContext: { scope: "other-team" } }], "latest");
    if (fault === "no-source") await write([{ ...latest, sourceSnapshotId: "" }], "latest");
    if (fault === "invalid-refs") await write([{ ...latest, recentSnapshotRefs: [{}] }], "latest");
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (row) {
      const request = original.call(this, row);
      if (row.archiveFormat && fault === "quota") this.transaction.abort();
      if (row.archiveFormat && fault === "access") current = false;
      return request;
    };
    try {
      if (fault === "busy") await run({ probe: async () => () => false });
      else await replaceHistory(db, prepared, () => current, () => true);
    } catch {} finally { IDBObjectStore.prototype.put = original; }
    return JSON.stringify(await read(expected.id)) === JSON.stringify(expected);
  }, fault);
  expect(result).toBe(true);
});

test("stop on missing or corrupt content without exposing a partial draft", async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async () => {
    const { run, read, write, history, rows } = window.a;
    const first = await run();
    const manifest = await read(rows[0].id);
    await write([{ ...manifest, imageRefs: [[0, "a".repeat(64)]] }]);
    const report = await history(manifest.id);
    return { first: first.migrated, rows: report.rows.length, status: report.status, retry: (await run()).status };
  });
  expect(result).toEqual({ first: 2, rows: 0, status: "unavailable", retry: "stopped" });
});

test("a paused migration resumes after a cold reopen with the original owners and markers", async ({ page }) => {
  await setup(page);
  const before = await page.evaluate(async () => {
    let current = true;
    const result = await window.a.run({ current: () => current, progress: state => {
      if (state.verified === 1) current = false;
    } });
    window.a.db.close();
    return result;
  });
  expect(before).toMatchObject({ migrated: 1, verified: 1, status: "stopped" });
  await page.reload();
  const after = await page.evaluate(async () => {
    const { migrateHistory } = await import("/src/core/browser-archive-migration.mjs");
    const { readSnapshotHistory } = await import("/src/core/snapshot-history-reader.mjs");
    const scope = "test-actor-and-team", options = { indexedDB, databaseName: "football-science-data-safety-v1",
      allowedKeys: new Set(["football-session-planner-v3"]), id: "1790000000000-a" };
    const foreign = await readSnapshotHistory({ ...options, scope: "other" });
    const result = await migrateHistory({ win: window, scope, current: () => true, probe: () => () => true });
    const own = await readSnapshotHistory({ ...options, scope });
    return { result, foreign: foreign.rows.length, pending: own.rows[0].saveContext.entries["football-session-planner-v3"].pendingCentralSync };
  });
  expect(after).toMatchObject({ result: { migrated: 1, verified: 2, status: "complete" }, foreign: 0, pending: true });
});

test("preview has no write path and distinguishes actual archived versions from rehearsals", async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async () => {
    const { rows, read, run, write } = window.a;
    const unsupported = { ...rows[0], id: "1790000000008-c", extra: new Uint8Array([1, 2, 3]) };
    await write([unsupported]);
    const preview = async () => {
      const transaction = IDBDatabase.prototype.transaction;
      IDBDatabase.prototype.transaction = function (name, mode) {
        if (mode !== "readonly") throw new Error("Unexpected transaction");
        return transaction.call(this, name, mode);
      };
      try { return await run({ verifyOnly: true, probe: () => { throw new Error("Unexpected probe"); } }); }
      finally { IDBDatabase.prototype.transaction = transaction; }
    };
    const before = await preview();
    const unchanged = JSON.stringify(await Promise.all(rows.map(row => read(row.id)))) === JSON.stringify(rows);
    const actual = await run();
    const after = await preview();
    const kept = await read(unsupported.id);
    const invalid = await run({ verifyOnly: true, expand: true });
    return { before, unchanged, actual, after, kept: [...kept.extra], invalid: invalid.status };
  });
  expect(result).toMatchObject({
    before: { rehearsed: 2, verified: 0, migrated: 0, unsupported: 1, originals: 8, exactOriginals: 7, status: "complete" },
    unchanged: true, actual: { migrated: 2, verified: 2, unsupported: 1, originals: 0, status: "complete" },
    after: { rehearsed: 0, verified: 2, migrated: 0, unsupported: 1, originals: 8, exactOriginals: 7, status: "complete" },
    kept: [1, 2, 3], invalid: "stopped",
  });
  expect(JSON.stringify(result)).not.toMatch(/test-actor|1790000|football-session|retained|webp/);
});

test("an 8.1 MiB original can be rehearsed without changing the archive ceiling or its stored bytes", async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async () => {
    const { rows, read, run, write, key } = window.a;
    const { exactOriginalJson, maxPlainBytes } = await import("/src/core/snapshot-compact-write-codec.mjs");
    const large = { ...rows[0], id: "1790000000008-c", storage: { [key]: "x".repeat(maxPlainBytes + 100000) } };
    await write([large]);
    const preview = await run({ verifyOnly: true });
    const actual = await run();
    return { preview, actual, exact: JSON.stringify(await read(large.id)) === JSON.stringify(large),
      bad: [{ a: -0 }, { b: undefined }, { c: new Map() }, { d: NaN }, [,,1]].map(exactOriginalJson) };
  });
  expect(result).toMatchObject({
    preview: { rehearsed: 2, originals: 8, exactOriginals: 8, unsupported: 1, status: "complete" },
    actual: { migrated: 2, unsupported: 1, status: "complete" }, exact: true,
    bad: [false, false, false, false, false],
  });
});

for (const newer of [false, true]) test("failed post-commit readback " +
  (newer ? "never overwrites a concurrent edit" : "recovers the original and stops"), async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async newer => {
    const { read, rows, run, write } = window.a;
    const replacement = { ...rows[0], recoveryCopies: { retained: "later change" } };
    const original = IDBObjectStore.prototype.get;
    let injected = false, later;
    IDBObjectStore.prototype.get = function (id) {
      const request = original.call(this, id);
      if (!injected && this.name === "snapshots" && this.transaction.mode === "readonly" &&
          String(id).startsWith("!fs-block-v1:")) {
        injected = true;
        if (newer) later = write([replacement]);
        request.addEventListener("success", () => this.transaction.abort(), { once: true });
      }
      return request;
    };
    let report;
    try { report = await run(); await later; } finally { IDBObjectStore.prototype.get = original; }
    const saved = await Promise.all(rows.map(row => read(row.id)));
    const expected = newer ? [replacement, ...rows.slice(1)] : rows;
    return { report, injected, exact: JSON.stringify(saved) === JSON.stringify(expected) };
  }, newer);
  expect(result).toMatchObject({ injected: true, exact: true,
    report: { status: newer ? "stopped" : "restored", verified: 0, migrated: 0 } });
});

test("expansion checks available space and validates even the last archive before writing", async ({ page }) => {
  await setup(page);
  const result = await page.evaluate(async () => {
    const { read, write, run, rows } = window.a;
    await run();
    const first = await read(rows[0].id);
    const second = await read(rows[1].id);
    const win = { indexedDB, CompressionStream, DecompressionStream, crypto,
      navigator: { locks: navigator.locks, storage: { estimate: async () => ({ usage: 512, quota: 520 }) } } };
    const space = await run({ expand: true, win });
    await write([{ ...second, originalDigest: "a".repeat(64) }]);
    const mismatch = await run({ expand: true });
    return { space, mismatch, same: JSON.stringify(first) === JSON.stringify(await read(first.id)) };
  });
  expect(result).toMatchObject({ space: { status: "space", migrated: 0 },
    mismatch: { status: "stopped", migrated: 0 }, same: true });
});

async function setupRange(page) {
  await page.clock.setFixedTime(new Date("2027-01-02T00:00:00Z"));
  await setup(page);
  await page.evaluate(async () => {
    const { rows, write, scope, key } = window.a;
    const before = Date.parse("2027-01-01T00:00:00Z");
    const version = offset => ({
      ...rows[0], id: String(before + offset) + "-a", createdAt: new Date(before + offset).toISOString(),
      storage: { [key]: JSON.stringify({ offset }) },
    });
    const additions = [version(-10000), version(10000), version(20000)];
    const newest = additions[2];
    const latest = { ...newest, id: "latest", sourceSnapshotId: newest.id, recentSnapshotRefs: [{ id: newest.id, scope }] };
    await write(additions);
    await write([latest], "latest");
    Object.assign(window.a, { before, latest, all: [...rows, ...additions], version });
  });
}

test("archive only the reviewed range and reopen every version exactly, including the old boundary and later saves", async ({ page }) => {
  await setupRange(page);
  const result = await page.evaluate(async () => {
    const { db, all, before, latest, run, decodeArchived } = window.a;
    const { openArchiveDatabase, readStore } = await import("/src/core/browser-archive-read.mjs");
    const { plan, ...preview } = await run({ before, verifyOnly: true });
    const applied = await run({ before, plan: structuredClone(plan) });
    db.close();
    const fresh = await openArchiveDatabase(indexedDB, "football-science-data-safety-v1");
    const read = (id, name = "snapshots") => readStore(fresh, name, store => store.get(id));
    const archived = [], mismatches = [];
    try {
      for (const [index, row] of all.entries()) {
        const saved = await read(row.id);
        const compact = saved.archiveFormat === "history-v1";
        if (compact) archived.push(index);
        const source = compact ? await decodeArchived(fresh, saved) : saved;
        if (JSON.stringify(source) !== JSON.stringify(row)) mismatches.push(index);
      }
      const sameLatest = JSON.stringify(await read("latest", "latest")) === JSON.stringify(latest);
      const checked = await run({ before, verifyOnly: true });
      return { preview, applied, checked, archived, mismatches, sameLatest, hasPlan: !!plan, wrotePlan: !!applied.plan };
    } finally { fresh.close(); }
  });
  expect(result.preview.recoveryDigest).toMatch(/^[a-f0-9]{64}$/);
  expect(result.checked.recoveryDigest).toBe(result.preview.recoveryDigest);
  expect(result.checked.originalBytes).toBe(result.preview.originalBytes);
  expect(result).toMatchObject({
    preview: { status: "complete", total: 10, later: 2, rehearsed: 4, migrated: 0, exactOriginals: 6 },
    applied: { status: "complete", total: 10, later: 2, migrated: 4, verified: 4 },
    checked: { status: "complete", total: 10, later: 2, verified: 4, rehearsed: 0, originals: 6, exactOriginals: 6 },
    archived: [0, 1, 6, 7], mismatches: [], sameLatest: true, hasPlan: true, wrotePlan: false,
  });
});

for (const fault of ["missing plan", "negative cutoff", "NaN cutoff", "changed payload", "inserted ID"]) {
  test("bounded archive leaves the originals untouched with " + fault, async ({ page }) => {
    await setupRange(page);
    const result = await page.evaluate(async fault => {
      const { db, before, run, write, all, version } = window.a;
      const { readStore } = await import("/src/core/browser-archive-read.mjs");
      const records = async () => JSON.stringify(await Promise.all(["snapshots", "latest"].map(name =>
        readStore(db, name, store => store.getAll()))));
      const preview = await run({ before, verifyOnly: true });
      const options = { before, plan: preview.plan };
      if (fault === "missing plan") delete options.plan;
      if (fault === "negative cutoff") options.before = -1;
      if (fault === "NaN cutoff") options.before = NaN;
      if (fault === "changed payload") await write([{ ...all[0], recoveryCopies: { added: "after preview" } }]);
      if (fault === "inserted ID") await write([version(-30000)]);
      const original = await records();
      const { status, migrated } = await run(options);
      return { hasPlan: !!preview.plan, status, migrated, unchanged: original === await records() };
    }, fault);
    expect(result).toMatchObject({ hasPlan: true, migrated: 0, unchanged: true });
    expect(result.status).not.toBe("complete");
  });
}

test("the cutoff excludes the boundary millisecond and never permits an older ID with a later creation date", async ({ page }) => {
  await setupRange(page);
  const result = await page.evaluate(async () => {
    const { before, version, run, write, read, rows } = window.a;
    const boundary = { ...version(0), createdAt: version(-1).createdAt };
    await write([boundary]);
    const preview = await run({ before, verifyOnly: true });
    const changed = { ...rows[0], createdAt: version(0).createdAt };
    await write([changed]);
    const applied = await run({ before, plan: preview.plan });
    const intact = async row => JSON.stringify(await read(row.id)) === JSON.stringify(row);
    return { preview, applied, boundary: await intact(boundary), changed: await intact(changed) };
  });
  expect(result).toMatchObject({ preview: { status: "complete", total: 10, later: 3, rehearsed: 4 },
    applied: { migrated: 0 }, boundary: true, changed: true });
});

test("multiple tabs require a current bounded plan, retained budget and a free maintenance lock", async ({ page }) => {
  await setupRange(page);
  const results = await page.evaluate(async () => {
    const { run, before, rows, read } = window.a;
    const { plan } = await run({ verifyOnly: true, before });
    const attempted = { ...plan, allowShared: true };
    const blocked = await navigator.locks.request("footballscience-read-maintenance",
      () => run({ shared: true, before, plan: attempted }));
    const failures = [];
    for (const options of [{}, { before }, { plan: attempted }, { before, plan: attempted, expand: true },
      { before, plan: attempted, verifyOnly: true }, { before, plan }, { before, plan: attempted }]) {
      const result = await run({ ...options, shared: true });
      if (result.migrated || result.status !== "stopped") failures.push(result.status);
    }
    return { blocked: blocked.status, failures, unchanged: JSON.stringify(rows) === JSON.stringify(await Promise.all(rows.map(r => read(r.id)))) };
  });
  expect(results).toEqual({ blocked: "maintenance", failures: [], unchanged: true });
});

test("a competing writer moving another reference between check and swap wins without changing the candidate", async ({ page }) => {
  await setupRange(page);
  const result = await page.evaluate(async () => {
    const { rows, read, write, db, latest, prepare, replaceHistory } = window.a;
    const prepared = await prepare(rows[0]);
    const next = { ...latest, sourceSnapshotId: rows[1].id };
    const accept = row => row.sourceSnapshotId === latest.sourceSnapshotId;
    const swap = await replaceHistory(db, prepared, () => true, async () => {
      await write([next], "latest");
      return true;
    }, false, accept);
    return { written: swap.written, original: JSON.stringify(await read(rows[0].id)) === JSON.stringify(rows[0]),
      next: JSON.stringify(await read("latest", "latest")) === JSON.stringify(next) };
  });
  expect(result).toEqual({ written: false, original: true, next: true });
});
