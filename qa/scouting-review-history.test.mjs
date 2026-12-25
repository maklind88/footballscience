import assert from "node:assert/strict";
import test from "node:test";
import { createArchiveEncoder } from "../src/core/browser-archive-codec.mjs";
import { findScoutingBase } from "../src/core/scouting-review-history.mjs";

const scope = JSON.stringify(["coach", "club-org", "club", "team", "coach"]);
const key = "football-scouting-v1";
const hashString = text => String(text.length);
const databaseName = "synthetic-history";
const params = { scope, databaseName, storeName: "snapshots", base: 353, hashString, isCurrent: () => true };
const createdAt = "2026-12-12T00:00:00Z";
const value = JSON.stringify({ lists: [], shadowXi: {}, myTeam: {}, reports: [{ title: "One" }] });
function snapshot(id, raw = value, overrides = {}) {
  const hash = hashString(raw);
  const entry = { principalScope: scope, pendingCentralSync: false, pendingBaseRevision: 352,
    serverRevision: 353, writes: 12, updatedAt: createdAt, deletedAt: "", hash, ...overrides };
  return { schema: "football-science-backup-v1", id, app: "Football Science", reason: "autosave", createdAt,
    saveContext: { scope, entries: { [key]: entry, another: { principalScope: "different" } } },
    summary: { entries: [{ key, size: raw.length, hash }] },
    storage: { [key]: raw, another: "must not escape" },
    recoveryState: {}, recoveryCopies: {}, recoverySeparations: [] };
}

// Minimal asynchronous IDB adapter. There is no write or bulk-payload API.
function fixture(rows) {
  const data = new Map(rows.map(row => [row.id, row]));
  const reads = [];
  let closed = false;
  const db = {
    close() { closed = true; },
    transaction(name, mode) {
      assert.equal(mode, "readonly");
      assert.equal(name, "snapshots");
      const tx = { objectStore: () => ({
        keyPath: "id", count: () => ({ result: data.size }),
        getAllKeys: (_, limit) => ({ result: [...data.keys()].slice(0, limit) }),
        get(id) {
          reads.push(id);
          const request = { result: data.get(id) };
          queueMicrotask(() => request.onsuccess?.());
          return request;
        }
      }), abort() { tx.onabort(); } };
      setImmediate(() => tx.oncomplete?.());
      return tx;
    }
  };
  const indexedDB = { databases: async () => [{ name: databaseName }], open(name) {
    assert.equal(name, databaseName);
    const request = { result: db };
    queueMicrotask(() => request.onsuccess());
    return request;
  } };
  return { reads, data, closed: () => closed,
    run: extra => findScoutingBase({ ...params, indexedDB, ...extra }) };
}

test("only an owned, acknowledged Scouting body is returned, even with other modules in the envelope", async () => {
  const local = fixture([snapshot("a"), snapshot("b"), snapshot("c", value, { serverRevision: 354 })]);
  assert.deepEqual(await local.run(), { status: "found", value });
  assert.equal(local.closed(), true);
});

test("distinct receipts at the same version cannot be chosen by time or by a short hash", async () => {
  const local = fixture([snapshot("a"), snapshot("b", value.replace("One", "Two"))]);
  assert.deepEqual(await local.run(), { status: "ambiguous" });
});

test("ignore other teams, unscoped copies and older formats without counting any private records", async () => {
  const other = scope.replace('"team"', '"second"');
  const local = fixture([snapshot("a", value, { principalScope: other }), { ...snapshot("b"), saveContext: {} },
    { ...snapshot("c"), saveContext: { ...snapshot("c").saveContext, scope: other } }]);
  assert.deepEqual(await local.run(), { status: "missing" });
  assert.deepEqual(await local.run({ scope: JSON.stringify(["coach", "org", "club", "", "coach"]) }), { status: "stale" });
});

test("pending, prepared, removed, missing receipts and passively advanced revisions are not base copies", async () => {
  const rows = [{ pendingCentralSync: true }, { localWritePrepared: true }, { deletedAt: createdAt },
    { pendingCentralSync: undefined }, { pendingBaseRevision: 350 }, { writes: 0 }].map((entry, i) => snapshot(String(i), value, entry));
  assert.deepEqual(await fixture(rows).run(), { status: "missing", unverified: rows.length });
  assert.deepEqual(await fixture([...rows, snapshot("good")]).run(), { status: "found", value, unverified: rows.length });
});

test("torn metadata, unreconciled recovery and corrupt contents cannot confirm an earlier match", async () => {
  for (const change of [
    row => { row.summary.entries[0].size++; }, row => { row.summary.entries[0].hash = "wrong"; },
    row => { row.summary.entries.push(row.summary.entries[0]); }, row => { row.schema = "unknown"; },
    row => { row.saveContext.entries[key].hash = "wrong"; }, row => { row.recoverySeparations.push(key); },
    row => { row.recoveryState[key] = {}; }, row => { row.storage[key] = " ".repeat(value.length); }
  ]) {
    const row = snapshot("b");
    change(row);
    assert.deepEqual(await fixture([snapshot("a"), row]).run(), { status: "partial" });
  }
});

test("closing the dialog stops reads, invalidates any match and closes the connection", async () => {
  const local = fixture([snapshot("a"), snapshot("b")]);
  let active = true;
  const answer = await local.run({ isCurrent: () => active, onProgress: (n, total) => {
    assert.equal(n, 1);
    assert.equal(total, 2);
    active = false;
  } });
  assert.deepEqual(answer, { status: "stale" });
  assert.deepEqual(local.reads, ["a"]);
  assert.equal(local.closed(), true);
});

test("an absent database is not opened and a changed collection cannot yield a confirmed match", async () => {
  let opened = false;
  const indexedDB = { databases: async () => [], open() { opened = true; } };
  assert.deepEqual(await findScoutingBase({ ...params, indexedDB }), { status: "missing" });
  assert.equal(opened, false);
  const local = fixture([snapshot("a")]);
  assert.deepEqual(await local.run({ onProgress: () => local.data.clear() }), { status: "partial" });
});

test("check archived copies through the verified archive decoder", async () => {
  const { manifest, blocks } = await createArchiveEncoder(scope)(snapshot("archived"));
  const local = fixture([manifest, ...blocks.values()]);
  assert.deepEqual(await local.run(), { status: "found", value });
  assert.deepEqual(await fixture([manifest]).run(), { status: "partial" });
});
