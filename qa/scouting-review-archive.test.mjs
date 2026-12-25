import assert from "node:assert/strict";
import test from "node:test";
import { saveScoutingArchive as save, listScoutingArchives as list, readScoutingArchive as read }
  from "../src/core/scouting-review-archive.mjs";

const scope = JSON.stringify(["owner", "org", "club", "team", "admin"]);
const copy = {
  raw: '  { "lists" : ["⚽", "Å", "é"], "newKey": {"z":1,"a":2} }\n',
  team: '{"lists":["Å"],"team":true}', original: '{"lists":[]}', pendingValue: '{"lists":["pending"]}',
  baseCandidate: '{"lists":["unconfirmed"]}',
  base: 353, latest: 354,
  entry: { principalScope: scope, pendingCentralSync: true, pendingBaseRevision: 353,
    serverRevision: 353, hash: "mismatching", size: 1, writes: 3, updatedAt: "2026-12-23T00:00:00Z" },
};

// An isolated asynchronous IDB fixture. Commit the staged add only at transaction completion.
function fixture() {
  const data = new Map(), calls = [];
  let name, active = true;
  const controls = {};
  const indexedDB = {
    async databases() { return name ? [{ name }] : []; },
    open(requested, version) {
      calls.push(["open", version]);
      const request = {};
      const db = {
        version: 1, objectStoreNames: [ "copies" ], close() { calls.push(["close"]); },
        createObjectStore(store, spec) {
          assert.equal(store, "copies");
          assert.equal(spec.keyPath, "id");
          return { createIndex(index, key) { assert.deepEqual([index,key], ["owner","scope"]); } };
        },
        transaction(store, mode) {
          assert.equal(store, "copies");
          calls.push([mode]);
          let pending, aborted = false;
          const query = result => {
            const r = { result: structuredClone(result) };
            queueMicrotask(() => r.onsuccess());
            return r;
          };
          const tx = {
            abort() { aborted = true; tx.onabort(); },
            objectStore() {
              return {
                keyPath: "id",
                index: () => ({ keyPath: "scope", unique: false, getAll: (owner, count) =>
                  query([...data.values()].filter(row => row.scope === owner).slice(0, count)) }),
                get(id) {
                  const row = structuredClone(data.get(id));
                  controls.onRead?.(row);
                  return query(row);
                },
                add(value) {
                  if (mode !== "readwrite" || data.has(value.id) || controls.full) throw new Error("Cannot add");
                  pending = structuredClone(value);
                },
              };
            },
          };
          setImmediate(() => {
            if (aborted) return;
            if (pending) {
              if (controls.abort) { tx.abort(); return; }
              data.set(pending.id, pending);
              controls.onCommit?.();
            }
            tx.oncomplete();
          });
          return tx;
        },
      };
      queueMicrotask(() => {
        request.result = db;
        if (!name || controls.disappeared) {
          let cancelled = false;
          request.transaction = { abort() { cancelled = true; } };
          request.onupgradeneeded({ oldVersion: 0 });
          if (cancelled) return;
          name = requested;
        }
        request.onsuccess();
      });
      return request;
    },
  };
  return { data, calls, controls, expire() { active = false; },
    env: { indexedDB, scope, isCurrent: () => active } };
}

test("save protects original bytes despite a stale marker and reopens the archive before confirmation", async () => {
  const { env, data, calls } = fixture();
  const input = structuredClone(copy);
  const promise = save({ ...env, copy: input });
  input.raw = "{}";
  input.entry.size++;
  const result = await promise;
  assert.deepEqual(calls, [["open", 1], ["readwrite"], ["close"], ["open", undefined], ["readonly"], ["close"]]);
  assert.match(result.id, /^[a-f0-9]{64}$/);
  assert.deepEqual(await read({ ...env, id: result.id }), copy);
  assert.deepEqual(await save({ ...env, copy }), result);
  assert.equal(data.size, 1);
  assert.deepEqual(await list(env), [{ ...result, base: 353, latest: 354 }]);
  const { original, pendingValue, ...minimal } = copy;
  const second = await save({ ...env, copy: minimal });
  assert.notEqual(second.id, result.id);
  assert.deepEqual(await read({ ...env, id: second.id }), minimal);
  assert.deepEqual(await read({ ...env, id: result.id }), copy);
});

test("listing and reading never create a missing database or upgrade during a race", async () => {
  const { env, calls, controls } = fixture();
  assert.deepEqual(await list(env), []);
  await assert.rejects(read({ ...env, id: "a".repeat(64) }));
  assert.equal(calls.length, 0);
  const { id } = await save({ ...env, copy });
  controls.disappeared = true;
  await assert.rejects(list(env));
  await assert.rejects(read({ ...env, id }));
});

test("archive and metadata stay bound to the same admin and team", async () => {
  const { env } = fixture();
  const { id } = await save({ ...env, copy });
  for (const other of [scope.replace("team", "elsewhere"), scope.replace("owner", "different")]) {
    assert.deepEqual(await list({ ...env, scope: other }), []);
    await assert.rejects(read({ ...env, id, scope: other }));
    await assert.rejects(save({ ...env, copy, scope: other }));
  }
  for (const denied of ["", scope.replace("team", ""), scope.replace("admin", "coach")]) {
    await assert.rejects(list({ ...env, scope: denied }));
    await assert.rejects(read({ ...env, scope: denied, id }));
    await assert.rejects(save({ ...env, scope: denied, copy: { ...copy, entry: { ...copy.entry, principalScope: denied } } }));
  }
  await assert.rejects(read({ ...env, id, isCurrent: () => false }));
  await assert.rejects(list({ ...env, isCurrent: () => Promise.resolve(true) }));
});

test("corruption, a changed session and failed readback cannot produce a receipt", async () => {
  for (const mutate of [row => { row.text = row.text.replace("Å", "Ä"); },
    row => { row.createdAt = "2000-01-01T00:00:00.000Z"; }, row => { row.seal = ""; }]) {
    const { env, controls, data } = fixture();
    controls.onRead = mutate;
    await assert.rejects(save({ ...env, copy }));
    const [row] = data.values();
    delete controls.onRead;
    mutate(row);
    await assert.rejects(list(env));
    await assert.rejects(read({ ...env, id: row.id }));
  }
  for (const name of ["onCommit", "onRead"]) {
    const { env, controls, expire } = fixture();
    controls[name] = expire;
    await assert.rejects(save({ ...env, copy }));
  }
});

test("abort, quota and malformed input never replace a saved copy or reveal contents in an error", async () => {
  const { env, data, controls } = fixture();
  const { id } = await save({ ...env, copy });
  for (const name of ["abort", "full"]) {
    controls[name] = true;
    await assert.rejects(save({ ...env, copy: { ...copy, raw: "{}" } }));
    delete controls[name];
  }
  for (const invalid of [{ raw: "private text" }, { pendingValue: "{} trailing" }, { team: "[]" },
    { latest: 353 }, { base: 352 }, { anotherModule: "private text" },
    { entry: { ...copy.entry, pendingCentralSync: false } }, { entry: { ...copy.entry, localWritePrepared: true } }]) {
    await assert.rejects(save({ ...env, copy: { ...copy, ...invalid } }), error => !error.message.includes("private"));
  }
  assert.equal(data.size, 1);
  assert.deepEqual(await read({ ...env, id }), copy);
});
