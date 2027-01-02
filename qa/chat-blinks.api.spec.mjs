import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { createBlinkViewReceipts } from "../src/modules/chat/chat-blink.mjs";

const require = createRequire(import.meta.url);
const { createChatBlinks } = require("../api/_lib/chat-blinks.js");

const uuid = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
const isUuid = (value) => /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const [author, recipient, peer, outsider, threadId, messageId, clientId, key] =
  Array.from({ length: 8 }, (_, i) => uuid(i + 1));
const actor = { id: author, firstName: "Test", lastName: "Coach", role: "coach" };
const thread = { id: threadId };

test("delayed Blink history cannot reopen a claim or transfer the decision between recipients", () => {
  const owner = { userId: recipient, organizationId: "org", teamId: "team", threadId: "dm" };
  let active = owner;
  const receipts = createBlinkViewReceipts(id => ({ ...active, threadId: id }), () => threadId);
  const ready = { id: messageId, threadId: "dm", metadata: { blink: { kind: "video", state: "ready" } } };
  expect(receipts.reconcile(ready)).toBe(ready);
  receipts.remember(owner, threadId, messageId, "opened");
  expect(receipts.reconcile(ready).metadata.blink.state).toBe("opened");
  expect(ready.metadata.blink.state).toBe("ready");
  for (const different of [{ userId: peer }, { teamId: "other" }, { organizationId: "other" }]) {
    active = { ...owner, ...different };
    expect(receipts.reconcile(ready)).toBe(ready);
  }
  active = owner;
  for (const different of [{ id: clientId }, { threadId: "other" }, { status: "deleted" },
    { metadata: { blink: { state: "ready", threadId: key } } }, { metadata: { blink: { state: "gone" } } }]) {
    const message = { ...ready, ...different };
    expect(receipts.reconcile(message)).toBe(message);
  }
  receipts.remember(owner, threadId, clientId, "gone");
  expect(receipts.reconcile({ ...ready, id: clientId }).metadata.blink.state).toBe("gone");
});

const headers = {
  "image/jpeg": "ffd8ffe000104a4649460001",
  "video/webm": "1a45dfa39f4286810142f781",
  "video/mp4": "000000186674797069736f6d",
};
const media = (mimeType = "image/jpeg") => ({ mimeType, buffer: Buffer.from(headers[mimeType], "hex") });
const clip = { object_key: key, mime_type: "image/jpeg" };
const message = { id: messageId, metadata: { blink: { kind: "photo" } } };
const claim = (claimed, last = false) => ({ ok: true, payload: { claimed, last } });

// Every storage and database dependency is local, including the failed-request paths.
function fixture(overrides = {}) {
  const calls = { selectOne: [], selectMany: [], dbRequest: [], deleteRows: [], requestObject: [] };
  const defaults = {
    selectOne: () => clip,
    selectMany: () => [],
    dbRequest: () => ({ ok: true, payload: { message } }),
    deleteRows: () => [],
    requestObject: (method) => method === "GET" ? new Response(media().buffer) : { ok: true },
  };
  const deps = { isUuid };
  for (const name of Object.keys(calls)) {
    deps[name] = async (...args) => {
      calls[name].push(args);
      return (overrides[name] || defaults[name])(...args);
    };
  }
  return { blinks: createChatBlinks(deps), calls };
}

for (const mimeType of Object.keys(headers)) {
  test(`Blink stores and serves ${mimeType} only after a successful claim`, async () => {
    const file = media(mimeType);
    const { blinks, calls } = fixture();
    const sent = await blinks.send(actor, thread, clientId, file);
    expect(sent).toEqual({ ok: true, message, duplicate: false });
    const storedKey = calls.requestObject[0][1];
    expect(isUuid(storedKey)).toBe(true);
    expect(calls.requestObject).toEqual([["POST", storedKey, file]]);
    expect(calls.dbRequest).toEqual([["/rpc/chat_create_blink", {
      method: "POST", body: expect.objectContaining({
        p_actor_id: author, p_thread_id: threadId, p_client_id: clientId,
        p_object_key: storedKey, p_mime_type: mimeType,
      }),
    }]]);
    expect(JSON.stringify(sent)).not.toContain(storedKey);

    const reader = fixture({
      selectOne: () => ({ object_key: storedKey, mime_type: mimeType }),
      requestObject: () => new Response(file.buffer),
      dbRequest: () => claim(true),
    });
    expect(await reader.blinks.open(recipient, messageId, threadId)).toEqual({ ok: true, ...file });
    expect(reader.calls.requestObject).toEqual([["GET", storedKey]]);
    expect(reader.calls.deleteRows).toEqual([]);
  });
}

test("Blink validates the client ID, media signature and 3 MB boundary before storage", async () => {
  const { blinks, calls } = fixture();
  const atLimit = Buffer.alloc(3_000_000);
  media().buffer.copy(atLimit);
  const files = [
    undefined, { ...media(), buffer: new Uint8Array(12) },
    { ...media(), buffer: media().buffer.subarray(0, 11) },
    { ...media(), buffer: Buffer.concat([atLimit, Buffer.alloc(1)]) },
    { ...media(), mimeType: "image/png" },
    ...Object.keys(headers).map(mimeType => ({ mimeType, buffer: Buffer.alloc(12) })),
  ];
  for (const file of files) {
    expect(await blinks.send(actor, thread, clientId, file)).toMatchObject({ ok: false, status: 400 });
  }
  expect(await blinks.send(actor, thread, "invalid", media())).toMatchObject({ ok: false, status: 400 });
  expect(calls.requestObject).toHaveLength(0);
  expect(calls.dbRequest).toHaveLength(0);
  expect(await blinks.send(actor, thread, clientId, { ...media(), buffer: atLimit })).toMatchObject({ ok: true });
});

test("Blink denies an invalid or unavailable recipient without fetching the private object", async () => {
  const { blinks, calls } = fixture({ selectOne: () => null });
  for (const args of [["invalid", messageId, threadId], [recipient, "invalid", threadId], [recipient, messageId, "invalid"]]) {
    expect(await blinks.open(...args)).toMatchObject({ ok: false, status: 410 });
  }
  expect(calls.selectOne).toHaveLength(0);
  expect(await blinks.open(outsider, messageId, threadId)).toMatchObject({ ok: false, status: 410 });
  const [[table, query]] = calls.selectOne;
  expect(table).toBe("chat_blinks");
  expect(Object.fromEntries(new URLSearchParams(query))).toMatchObject({
    message_id: `eq.${messageId}`, thread_id: `eq.${threadId}`,
    remaining: `cs.{${outsider}}`, expires_at: "gt.now",
  });
  expect(calls.requestObject).toEqual([]);
  expect(calls.dbRequest).toEqual([]);
});

test("Blink removes an unlinked upload when the creation RPC denies access", async () => {
  const { blinks, calls } = fixture({ dbRequest: () => ({ ok: true, payload: { denied: true } }) });
  expect(await blinks.send(actor, thread, clientId, media())).toMatchObject({ ok: false, status: 403 });
  const [[, uploadedKey]] = calls.requestObject;
  expect(calls.requestObject).toEqual([["POST", uploadedKey, media()], ["DELETE", uploadedKey]]);
});

test("Blink retries keep the original message and delete only the duplicate upload", async () => {
  let created = false;
  const { blinks, calls } = fixture({
    dbRequest() {
      const duplicate = created;
      created = true;
      return { ok: true, payload: { message, duplicate } };
    },
  });
  expect(await blinks.send(actor, thread, clientId, media())).toEqual({ ok: true, message, duplicate: false });
  expect(await blinks.send(actor, thread, clientId, media())).toEqual({ ok: true, message, duplicate: true });
  const [[, first], [, second]] = calls.requestObject;
  expect(second).not.toBe(first);
  expect(calls.requestObject).toEqual([["POST", first, media()], ["POST", second, media()], ["DELETE", second]]);
  expect(calls.dbRequest.map(([, options]) => options.body.p_client_id)).toEqual([clientId, clientId]);
});

test("Blink defers cleanup when the creation response is lost and a commit could still be pending", async () => {
  for (const linked of [true, false]) {
    const { blinks, calls } = fixture({
      dbRequest() { throw new Error("Synthetic lost response"); },
      selectOne: () => linked ? { message_id: messageId } : null,
    });
    expect(await blinks.send(actor, thread, clientId, media())).toMatchObject({ ok: false, status: 503 });
    expect(calls.requestObject).toHaveLength(1);
    expect(calls.requestObject[0][0]).toBe("POST");
  }
});

test("Blink projects only the viewer's status, preserving ordinary messages and hiding recipient lists", async () => {
  const row = {
    message_id: messageId, author_id: author, recipients: [recipient, peer], remaining: [recipient],
    expires_at: new Date(Date.now() + 60_000).toISOString(),
  };
  const ordinary = { id: uuid(21), text: "Ordinary message" };
  const { blinks, calls } = fixture({ selectMany: () => [row] });
  for (const [viewer, state] of [[author, "sent"], [recipient, "ready"], [peer, "opened"], [outsider, "gone"]]) {
    const result = await blinks.states([{ ...structuredClone(message), thread_id: threadId }, ordinary], viewer);
    expect(result).toEqual([{ id: messageId, thread_id: threadId, metadata: { blink: { kind: "photo", state, threadId } } }, ordinary]);
  }
  expect(new URLSearchParams(calls.selectMany[0][1]).get("message_id")).toBe(`in.(${messageId})`);
  row.expires_at = new Date(Date.now() - 60_000).toISOString();
  const [expired] = await blinks.states([structuredClone(message)], recipient);
  expect(expired.metadata.blink.state).toBe("gone");
  const failed = fixture({ selectMany() { throw new Error("Synthetic unavailable state"); } });
  const [unknown] = await failed.blinks.states([structuredClone(message)], recipient);
  expect(unknown.metadata.blink.state).toBe("unknown");
});

test("Blink releases bytes only to the winning concurrent claim and cleans up after the final recipient", async () => {
  // Both reads see the same pre-claim row. The RPC decides which one may return bytes.
  const remaining = new Set([recipient, peer]);
  const { blinks, calls } = fixture({
    dbRequest: (_, { body }) => claim(remaining.delete(body.p_actor_id), remaining.size === 0),
  });
  const results = await Promise.all([blinks.open(recipient, messageId, threadId), blinks.open(recipient, messageId, threadId)]);
  expect(results.filter(result => result.ok)).toEqual([{ ok: true, ...media() }]);
  const denied = results.find(result => !result.ok);
  expect(denied).toMatchObject({ ok: false, status: 410 });
  expect(denied).not.toHaveProperty("buffer");
  const rpc = ["/rpc/chat_claim_blink", {
    method: "POST", body: { p_actor_id: recipient, p_message_id: messageId, p_object_key: key },
  }];
  expect(calls.dbRequest).toEqual([rpc, rpc]);
  expect(calls.requestObject).toEqual([["GET", key], ["GET", key]]);
  expect(calls.deleteRows).toEqual([]);
  expect(await blinks.open(peer, messageId, threadId)).toEqual({ ok: true, ...media() });
  expect(calls.requestObject.at(-1)).toEqual(["DELETE", key]);
  expect(calls.deleteRows).toEqual([["chat_blinks", `object_key=eq.${key}`]]);
});

test("Blink does not consume a view on a failed, missing or malformed download", async () => {
  const responses = [
    new Response(null, { status: 503 }), new Response(null, { status: 404 }),
    new Response(Buffer.alloc(12)), new Response(media().buffer),
  ];
  const { blinks, calls } = fixture({ requestObject: () => responses.shift(), dbRequest: () => claim(true) });
  for (const status of [503, 410, 503]) {
    const result = await blinks.open(recipient, messageId, threadId);
    expect(result).toMatchObject({ ok: false, status });
    expect(result).not.toHaveProperty("buffer");
    expect(calls.dbRequest).toEqual([]);
  }
  expect(await blinks.open(recipient, messageId, threadId)).toEqual({ ok: true, ...media() });
  expect(calls.dbRequest).toHaveLength(1);
});

test("Blink retries failed storage cleanup in the next sweep and accepts an already absent object", async () => {
  let deletes = 0;
  const { blinks, calls } = fixture({
    requestObject(method) {
      if (method === "GET") return new Response(media().buffer);
      return { ok: false, status: ++deletes === 1 ? 503 : 404 };
    },
    dbRequest: path => path.endsWith("cleanup_keys") ? { ok: true, payload: [{ object_key: key }] } : claim(true, true),
  });
  expect(await blinks.open(recipient, messageId, threadId)).toEqual({ ok: true, ...media() });
  expect(calls.deleteRows).toEqual([]);
  await blinks.sweep();
  await blinks.sweep();
  expect(calls.dbRequest.filter(([path]) => path === "/rpc/chat_blink_cleanup_keys")).toHaveLength(1);
  expect(calls.requestObject).toEqual([["GET", key], ["DELETE", key], ["DELETE", key]]);
  expect(calls.deleteRows).toEqual([["chat_blinks", `object_key=eq.${key}`]]);
});
