import { test, expect } from "@playwright/test";

const scope = "synthetic-team-one";
const alpha = "football-alpha-v1", zeta = "football-zeta-v1";
const firstValue = JSON.stringify({ notes: "⚽ Skåne\n\"A\" \\ " + "a".repeat(2048) });
const lastValue = "B".repeat(11264);
const image = "data:image/png;base64,QUJDRA==";
const photos = JSON.stringify({ caption: "🧤 Målvakt", left: image, right: image });

function version(index, storage, owner = scope) {
  const entries = Object.fromEntries(Object.keys(storage).map(key =>
    [key, { principalScope: owner, writes: index + 1, pendingCentralSync: true }]));
  return {
    id: `${1790000000000 + index}-a`, createdAt: `2026-12-24T00:00:0${index}Z`, reason: "autosave",
    schema: "football-science-backup-v1", app: "Football Science", storage,
    recoveryCopies: {}, recoverySeparations: [], recoveryState: index === 1 ? { [alpha]: { value: "Återställ 🟢" } } : {},
    saveContext: { scope: owner, entries }, summary: { sequence: index, keys: Object.keys(storage) },
  };
}

const original = version(0, {
  [alpha]: firstValue, "football-flags-v1": "old", "football-photos-v1": photos, [zeta]: lastValue,
});
const reordered = version(1, {
  "football-flags-v1": "changed", [zeta]: lastValue, "football-photos-v1": photos, [alpha]: firstValue,
});

test("reuse exact quoted values across positions and edits without sharing blocks across owners", async ({ page }) => {
  await page.goto("/medical-merge.js");
  const edited = version(2, { ...reordered.storage, [zeta]: lastValue.slice(1) + "C" });
  const foreign = version(3, original.storage, "synthetic-team-two");
  const result = await page.evaluate(async ({ rows, alpha, zeta }) => {
    const { createArchiveEncoder, assembleArchive } = await import("/src/core/browser-archive-codec.mjs");
    const { digest } = await import("/src/core/snapshot-compact-codec.mjs");
    const key = value => digest(new TextEncoder().encode(JSON.stringify(value)));
    const a = await key(rows[0].storage[alpha]), b = await key(rows[0].storage[zeta]);
    const edit = await key(rows[2].storage[zeta]);
    const encode = createArchiveEncoder(rows[0].saveContext.scope);
    const packets = [await encode(rows[0]), await encode(rows[1]), await encode(rows[2])];
    const other = await createArchiveEncoder(rows[3].saveContext.scope)(rows[3]);
    const pool = new Map(packets.flatMap(packet => [...packet.blocks]));
    const restore = (manifest, blocks) => assembleArchive(manifest, ids =>
      new Map([...ids].map(id => [id, blocks.get(id)])));
    const rejected = async (manifest, blocks) => {
      try { await restore(manifest, blocks); return false; } catch { return true; }
    };
    const exact = [];
    for (const [index, packet] of [...packets, other].entries()) {
      const decoded = await restore(packet.manifest, packet.blocks);
      exact.push(JSON.stringify(decoded) === JSON.stringify(rows[index]));
    }
    const before = packets[0].manifest;
    // A valid block of the same byte length cannot replace another version's value.
    const substituted = { ...before, draftRefs: before.draftRefs.map(ref => ref === b ? edit : ref) };
    return {
      exact,
      refs: packets.map(({ manifest }) => [a, b, edit].map(ref => manifest.draftRefs.includes(ref))),
      separate: [...other.blocks.keys()].every(id => !pool.has(id)),
      foreignRejected: await rejected(before, other.blocks),
      substitutionRejected: await rejected(substituted, pool),
    };
  }, { rows: [original, reordered, edited, foreign], alpha, zeta });
  expect(result).toEqual({
    exact: [true, true, true, true],
    refs: [[true, true, false], [true, true, false], [true, false, true]],
    separate: true, foreignRejected: true, substitutionRejected: true,
  });
});

test("reopen and expand shared modules, repeated images and an older single-draft archive exactly", async ({ page }) => {
  await page.goto("/medical-merge.js");
  const databaseName = "football-science-data-safety-v1";
  const legacy = version(4, { [alpha]: "old small draft" });
  const pinned = version(5, { [alpha]: "current" });
  const latest = { ...pinned, id: "latest", sourceSnapshotId: pinned.id };
  const fixture = { databaseName, scope, rows: [original, reordered], legacy, pinned, latest, alpha, zeta };
  const initial = await page.evaluate(async ({ databaseName, scope, rows, legacy, pinned, latest }) => {
    const { migrateHistory } = await import("/src/core/browser-archive-migration.mjs");
    const { digest, pack } = await import("/src/core/snapshot-compact-write-codec.mjs");
    // Construct the previous wire format independently of the current encoder.
    const data = await pack(JSON.stringify(legacy));
    const owner = await digest(new TextEncoder().encode(scope));
    const block = { id: `!fs-block-v1:${owner}:draft:${data.plainDigest}`, archiveFormat: "block-v1",
      ...data, bytes: data.bytes.buffer };
    const manifest = { id: legacy.id, createdAt: legacy.createdAt, scope, archiveFormat: "history-v1",
      rawBytes: data.rawLength, originalDigest: data.plainDigest, draftRefs: [data.plainDigest], imageRefs: [] };
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName);
      request.onupgradeneeded = () => {
        for (const name of ["latest", "snapshots"]) request.result.createObjectStore(name, { keyPath: "id" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction(["snapshots", "latest"], "readwrite");
      for (const row of [...rows, block, manifest, pinned]) tx.objectStore("snapshots").add(row);
      tx.objectStore("latest").add(latest);
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    return migrateHistory({ win: window, scope, current: () => true, probe: () => () => true });
  }, fixture);
  expect(initial).toMatchObject({ status: "complete", migrated: 2, verified: 3, pinned: 1, images: 4, newImages: 1 });

  await page.reload();
  const result = await page.evaluate(async ({ databaseName, scope, rows, legacy, pinned, latest, alpha, zeta }) => {
    const { openArchiveDatabase, readStore } = await import("/src/core/browser-archive-read.mjs");
    const { decodeArchived } = await import("/src/core/browser-archive-codec.mjs");
    const { digest } = await import("/src/core/snapshot-compact-codec.mjs");
    const { migrateHistory } = await import("/src/core/browser-archive-migration.mjs");
    const db = await openArchiveDatabase(indexedDB, databaseName);
    const read = (id, store = "snapshots") => readStore(db, store, s => s.get(id));
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    try {
      const keys = await readStore(db, "snapshots", s => s.getAllKeys());
      const persisted = [];
      for (const key of [alpha, zeta]) {
        const hash = await digest(new TextEncoder().encode(JSON.stringify(rows[0].storage[key])));
        persisted.push(keys.filter(id => id.endsWith(":draft:" + hash)).length);
      }
      const exact = [];
      for (const row of [...rows, legacy]) exact.push(same(await decodeArchived(db, await read(row.id)), row));
      const expanded = await migrateHistory({ win: window, scope, current: () => true, probe: () => () => true, expand: true });
      const originals = [];
      for (const row of [...rows, legacy, pinned]) originals.push(same(await read(row.id), row));
      return { persisted, exact, expanded, originals, latest: same(await read("latest", "latest"), latest) };
    } finally { db.close(); }
  }, fixture);
  expect(result).toMatchObject({
    persisted: [1, 1], exact: [true, true, true], expanded: { status: "complete", migrated: 3, verified: 3 },
    originals: [true, true, true, true], latest: true,
  });
});
