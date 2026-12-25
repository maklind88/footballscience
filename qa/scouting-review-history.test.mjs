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

function check(answer, expected) {
  const { stats, ...result } = answer;
  assert.deepEqual(result, expected);
  assert.deepEqual(Object.keys(stats).sort(), ["baseReceiptMismatches", "candidateMatches", "cause", "matchingDrafts", "sameBase", "sameScope",
    "scanned", "total", "unreadable", "verifiedBases"]);
  assert.equal(typeof stats.cause, "string");
  for (const [name, number] of Object.entries(stats)) {
    if (name !== "cause") assert.ok(Number.isSafeInteger(number) && number >= 0);
  }
}

// Minimal asynchronous IDB adapter. There is no write or bulk-payload API.
function fixture(rows, failures = new Map()) {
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
          if (failures.get(id)) {
            failures.set(id, failures.get(id)-1);
            throw new Error("private browser exception");
          }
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
  check(await local.run(), { status: "found", value });
  assert.equal(local.closed(), true);
});

test("distinct receipts at the same version cannot be chosen by time or by a short hash", async () => {
  const local = fixture([snapshot("a"), snapshot("b", value.replace("One", "Two"))]);
  check(await local.run(), { status: "ambiguous" });
});

test("ignore other teams, unscoped copies and older formats without counting any private records", async () => {
  const other = scope.replace('"team"', '"second"');
  const local = fixture([snapshot("a", value, { principalScope: other }), { ...snapshot("b"), saveContext: {} },
    { ...snapshot("c"), saveContext: { ...snapshot("c").saveContext, scope: other } }]);
  check(await local.run(), { status: "missing" });
  check(await local.run({ scope: JSON.stringify(["coach", "org", "club", "", "coach"]) }), { status: "stale" });
});

test("pending, prepared, removed, missing receipts and passively advanced revisions are not base copies", async () => {
  const rows = [{ pendingCentralSync: true }, { localWritePrepared: true }, { deletedAt: createdAt },
    { pendingCentralSync: undefined }, { pendingBaseRevision: 350 }, { writes: 0 }].map((entry, i) => snapshot(String(i), value, entry));
  check(await fixture(rows).run(), { status: "missing", unverified: rows.length });
  check(await fixture([...rows, snapshot("good")]).run(), { status: "found", value, unverified: rows.length });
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
    check(await fixture([snapshot("a"), row]).run(), { status: "partial" });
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
  check(answer, { status: "stale" });
  assert.deepEqual(local.reads, ["a"]);
  assert.equal(local.closed(), true);
});

test("an absent database is not opened and a changed collection cannot yield a confirmed match", async () => {
  let opened = false;
  const indexedDB = { databases: async () => [], open() { opened = true; } };
  check(await findScoutingBase({ ...params, indexedDB }), { status: "missing" });
  assert.equal(opened, false);
  const local = fixture([snapshot("a")]);
  check(await local.run({ onProgress: () => local.data.clear() }), { status: "partial" });
});

test("check archived copies through the verified archive decoder", async () => {
  const { manifest, blocks } = await createArchiveEncoder(scope)(snapshot("archived"));
  const local = fixture([manifest, ...blocks.values()]);
  check(await local.run(), { status: "found", value });
  check(await fixture([manifest]).run(), { status: "partial" });
});

const pendingValue = value.replace("One", "Draft");
const pendingEntry = {
  principalScope: scope, pendingCentralSync: true, pendingBaseRevision: 353, serverRevision: 354,
  writes: 13, updatedAt: createdAt, hash: hashString(pendingValue), size: pendingValue.length, deletedAt: ""
};
function pending(id, overrides = {}, raw = pendingValue) {
  // saveContext captures hash and generation but does not copy size.
  const { size, ...entry } = pendingEntry;
  return snapshot(id, raw, { ...entry, serverRevision: 353, ...overrides });
}

test("a marked draft can be verified without the base despite a newer cached view", async () => {
  const local = fixture([pending("a"), pending("b", {}, value), pending("c")]);
  const answer = await local.run({ pendingEntry });
  check(answer, { status: "missing", pendingValue, unverified: 1 });
  assert.deepEqual(answer.stats, { scanned: 3, total: 3, unreadable: 0, sameScope: 3, sameBase: 3, baseReceiptMismatches: 0, candidateMatches: 0,
    verifiedBases: 0, matchingDrafts: 2, cause: "no-verified-base" });
  check(await local.run(), { status: "missing", unverified: 3 });
});

test("only the exact pending generation matches, with the same scope, preparation and ownership checked on both sides", async () => {
  const other = scope.replace('"team"', '"second"');
  const changes = [{ pendingCentralSync: false }, { principalScope: other }, { writes: 22 },
    { updatedAt: "2026-12-13T00:00:00Z" }, { pendingBaseRevision: 352 }, { hash: "different" },
    { size: 3 }, { deletedAt: createdAt }, { localWritePrepared: true }];
  for (const change of changes) {
    const a = await fixture([pending("copy", change)]).run({ pendingEntry });
    const b = await fixture([pending("copy")]).run({ pendingEntry: { ...pendingEntry, ...change } });
    for (const answer of [a, b]) {
      assert.equal(answer.pendingValue, undefined);
      assert.equal(answer.stats.matchingDrafts, 0);
    }
  }
  check(await fixture([snapshot("base"), pending("draft")]).run({ pendingEntry }),
    { status: "found", value, pendingValue });
});

test("different raw drafts with an identical marker and summary hash are ambiguous", async () => {
  const second = pendingValue.replace("Draft", "Other");
  const answer = await fixture([pending("a"), pending("b", {}, second)]).run({ pendingEntry });
  check(answer, { status: "ambiguous" });
  assert.equal(answer.stats.cause, "multiple-drafts");
  assert.equal(answer.stats.matchingDrafts, 2);
});

test("continue past corrupt rows for diagnostics but withhold the base and the draft", async () => {
  const broken = pending("broken");
  broken.summary.entries[0].size++;
  const local = fixture([broken, snapshot("base"), pending("draft"), pending("foreign", { principalScope: "other" })]);
  const answer = await local.run({ pendingEntry });
  check(answer, { status: "partial" });
  assert.deepEqual(answer.stats, { scanned: 4, total: 4, unreadable: 1, sameScope: 3, sameBase: 3, baseReceiptMismatches: 0, candidateMatches: 0,
    verifiedBases: 1, matchingDrafts: 1, cause: "snapshot-summary" });
});

test("a failed transaction is retried once; permanent read failure never exposes raw content or exceptions", async () => {
  const local = fixture([pending("a"), snapshot("b")], new Map([["a", 1]]));
  check(await local.run({ pendingEntry }), { status: "found", value, pendingValue });
  assert.deepEqual(local.reads, ["a", "a", "b"]);
  const broken = fixture([snapshot("a"), pending("b")], new Map([["a", 3]]));
  const answer = await broken.run({ pendingEntry });
  check(answer, { status: "partial" });
  assert.equal(answer.stats.cause, "row-read");
  assert.equal(answer.stats.matchingDrafts, 1);
  assert.deepEqual(broken.reads, ["a", "a", "b"]);
});

test("archived drafts require every archive block and the same marker", async () => {
  const { manifest, blocks } = await createArchiveEncoder(scope)(pending("archived"));
  check(await fixture([manifest, ...blocks.values()]).run({ pendingEntry }), { status: "missing", pendingValue });
  const incomplete = await fixture([manifest, pending("draft")]).run({ pendingEntry });
  check(incomplete, { status: "partial" });
  assert.equal(incomplete.stats.cause, "archive-decode");
  assert.equal(incomplete.stats.matchingDrafts, 1);
});

const later = "2026-12-12T00:10:00Z";
const prior = (id, overrides = {}, text = value) => snapshot(id, text, {
  serverRevision: 352, pendingBaseRevision: 352, pendingCentralSync: true, ...overrides
});
const displaced = (id, overrides = {}) => ({
  ...snapshot(id, value.replace("One", "Cached view"), { hash: hashString(value), ...overrides }),
  createdAt: later
});

test("a displaced base blocks its own confirmation but not a complete, distinct draft proof", async () => {
  const copies = [displaced("earlier"), pending("draft"), displaced("later")];
  const answer = await fixture(copies).run({ pendingEntry });
  check(answer, { status: "partial", pendingValue });
  assert.equal(answer.stats.unreadable, 0);
  assert.equal(answer.stats.baseReceiptMismatches, 2);
  assert.equal(answer.stats.cause, "base-receipt");
  check(await fixture([...copies, snapshot("intact")]).run({ pendingEntry }), { status: "partial", pendingValue });
});

test("a precisely matching pre-acknowledgement copy is only a candidate, regardless of key order", async () => {
  for (const rows of [[prior("one"), displaced("two")], [displaced("two"), prior("one")]]) {
    const local = fixture([...rows, pending("draft"), displaced("receipt"), prior("duplicate")]);
    const answer = await local.run({ pendingEntry });
    check(answer, { status: "partial", pendingValue, baseCandidate: value });
    assert.equal(answer.stats.candidateMatches, 2);
    assert.equal(answer.stats.verifiedBases, 0);
    assert.equal(answer.stats.matchingDrafts, 1);
    assert.equal(answer.stats.scanned, 5);
    assert.equal(local.reads.length, 7);
  }
});

test("never infer a candidate across scopes, generations, times, or differing receipt sizes", async () => {
  const rows = [
    prior("a", { principalScope: scope.replace("team", "other") }), prior("b", { writes: 11 }),
    prior("c", { pendingBaseRevision: 351 }), prior("d", { localWritePrepared: true }),
    prior("e", { updatedAt: "2026-12-11T23:59:59Z" }), prior("f", { deletedAt: createdAt }),
    prior("g", { pendingCentralSync: false }), prior("h", { hash: "another" }),
    { ...prior("late"), createdAt: "2026-12-12T00:10:01Z" },
    prior("i", { serverRevision: 351 })
  ];
  for (const copies of [[...rows, displaced("ack")], [prior("old"), displaced("ack", { size: 5 })],
    [prior("old"), displaced("ack"), displaced("second", { writes: 15 })]]) {
    const answer = await fixture([...copies, pending("draft")]).run({ pendingEntry });
    check(answer, { status: "partial", pendingValue });
    assert.equal(answer.stats.candidateMatches, 0);
  }
});

test("a corrupt row in either pass still withholds all copies, even with a displaced base", async () => {
  const corrupt = snapshot("corrupt", "not json", { hash: hashString(value) });
  const torn = prior("torn");
  torn.summary.entries[0].size++;
  const missing = displaced("missing", { hash: "" });
  for (const row of [corrupt, torn, missing]) {
    const answer = await fixture([displaced("ack"), pending("draft"), row]).run({ pendingEntry });
    check(answer, { status: "partial" });
    assert.equal(answer.stats.unreadable, 1);
    assert.notEqual(answer.stats.cause, "base-receipt");
  }
});

test("hash collisions on either independent draft block all data", async () => {
  const rows = [displaced("ack"), pending("draft"), prior("prior")];
  const other = prior("other", {}, value.replace("One", "Two"));
  const otherDraft = pending("other", {}, pendingValue.replace("Draft", "Other"));
  for (const row of [other, otherDraft]) {
    check(await fixture([...rows, row]).run({ pendingEntry }), { status: "ambiguous" });
  }
});
