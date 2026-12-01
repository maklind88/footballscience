import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";

const require = createRequire(import.meta.url);
const chatDatabase = require("../api/_lib/chat-database.js");

test("notification detail resolves only visible existing threads and includes an exact older message", async () => {
  const databaseUrl = "https://chat-notification-fixture.invalid";
  const uuid = (n) => `aaaaaaaa-0000-4000-8000-${String(n).padStart(12, "0")}`;
  const [actorId, organizationId, teamId, threadId, otherThreadId, oldId, latestId, foreignId, deletedId] = Array.from({ length: 9 }, (_, i) => uuid(i + 1));
  const [defaultTeamThreadId, originatingTeamId, originatingThreadId, defaultTeamMessageId, originatingMessageId] = Array.from({ length: 5 }, (_, i) => uuid(i + 10));
  const legacyThreadId = "group-1750144471234-abcdef";
  const newestAt = "2026-12-01T16:09:00Z";
  const oldAt = "2026-12-01T08:00:00Z";
  const thread = { id: threadId, organization_id: organizationId, team_id: teamId, type: "group", title: "Saved group", visibility: "members", last_message_id: latestId, last_message_at: newestAt, message_count: 2, metadata: { legacyThreadId } };
  const defaultTeamThread = { ...thread, id: defaultTeamThreadId, type: "team", last_message_id: defaultTeamMessageId, metadata: { legacyThreadId: "team" } };
  const originatingThread = { ...defaultTeamThread, id: originatingThreadId, team_id: originatingTeamId, last_message_id: originatingMessageId };
  const originatingMessage = { id: originatingMessageId, thread_id: originatingThreadId, organization_id: organizationId, created_at: newestAt, body: "Team that sent the notification", deleted_at: null };
  const rows = [
    { id: oldId, thread_id: threadId, organization_id: organizationId, client_message_id: "message-old-fixture", created_at: oldAt, body: "Exact older message", deleted_at: null },
    { id: latestId, thread_id: threadId, organization_id: organizationId, created_at: newestAt, body: "Latest message", deleted_at: null },
    { id: foreignId, thread_id: otherThreadId, organization_id: organizationId, created_at: oldAt, body: "Other chat", deleted_at: null },
    { id: deletedId, thread_id: threadId, organization_id: organizationId, created_at: oldAt, body: "Deleted message", deleted_at: newestAt },
    { id: defaultTeamMessageId, thread_id: defaultTeamThreadId, organization_id: organizationId, created_at: newestAt, body: "Default team message", deleted_at: null },
    originatingMessage,
  ];
  const membership = { user_id: actorId, team_id: teamId, organization_id: organizationId, role: "coach", status: "active" };
  const oldUrl = process.env.SUPABASE_URL;
  const oldKey = process.env.SUPABASE_SECRET_KEY;
  const oldFetch = globalThis.fetch;
  process.env.SUPABASE_URL = databaseUrl;
  process.env.SUPABASE_SECRET_KEY = "qa-fixture-key";
  const requests = [];
  let participant = { thread_id: threadId, user_id: actorId, left_at: null, metadata: {} };
  let hideOld = false;
  let failHiddenReads = false;
  let allowOriginatingTeam = true;
  let activeTeamId = teamId;

  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    const table = url.pathname.split("/").at(-1);
    const params = url.searchParams;
    requests.push({ table, method: options.method || "GET", select: params.get("select"), id: params.get("id"), limit: params.get("limit") });
    expect(url.origin).toBe(databaseUrl);
    if (table === "chat_team_memberships") {
      if (params.get("limit") === "1") return Response.json([{ ...membership, team_id: activeTeamId }]);
      return Response.json(params.get("team_id") === `eq.${originatingTeamId}`
        ? allowOriginatingTeam ? [{ ...membership, team_id: originatingTeamId }] : []
        : [membership]);
    }
    if (table === "chat_threads") {
      return Response.json([thread, defaultTeamThread, originatingThread].filter((row) =>
        matchesClearThreadFixtureFilter(params.get("id"), row.id)
        && matchesClearThreadFixtureFilter(params.get("type"), row.type)
        && matchesClearThreadFixtureFilter(params.get("team_id"), row.team_id)
        && matchesClearThreadFixtureFilter(params.get("metadata->>legacyThreadId"), row.metadata.legacyThreadId)
        && (params.get("archived_at") !== "is.null" || !row.archived_at)
      ));
    }
    if (table === "chat_thread_participants") {
      return Response.json([participant].filter((row) =>
        matchesClearThreadFixtureFilter(params.get("thread_id"), row.thread_id)
        && (params.get("left_at") !== "is.null" || !row.left_at)
      ));
    }
    if (table === "chat_message_user_states") {
      if (failHiddenReads) return Response.json({ message: "Visibility query failed" }, { status: 503 });
      return Response.json(hideOld ? [{ message_id: oldId, hidden_at: newestAt }] : []);
    }
    if (table === "chat_messages") {
      const result = rows.filter((row) =>
        matchesClearThreadFixtureFilter(params.get("id"), row.id)
        && matchesClearThreadFixtureFilter(params.get("thread_id"), row.thread_id)
        && matchesClearThreadFixtureFilter(params.get("client_message_id"), row.client_message_id)
        && (params.get("deleted_at") !== "is.null" || !row.deleted_at)
      );
      result.sort((first, second) => Date.parse(second.created_at) - Date.parse(first.created_at));
      const page = params.has("limit") ? result.slice(0, Number(params.get("limit"))) : result;
      return Response.json(params.get("select") === "thread_id" ? page.map(({ thread_id }) => ({ thread_id })) : page);
    }
    return Response.json([]);
  };

  async function read(parameters, { activeRead = true, role = "coach" } = {}) {
    const query = new URLSearchParams({ view: "notification", limit: "1", ...parameters });
    const req = { method: "GET", url: `/api/chat?${query}`, headers: activeRead ? { "x-footballscience-chat-active": "1" } : {} };
    let payload;
    const res = { setHeader() {}, end: (body) => { payload = JSON.parse(body); } };
    await chatDatabase.handleDatabaseChatRequest(req, res, { id: actorId, role, status: "active" });
    return { status: res.statusCode, payload };
  }

  try {
    expect((await read({ threadId }, { activeRead: false })).status).toBe(429);
    expect((await read({ threadId: "broken:group" })).status).toBe(400);
    expect((await read({ messageId: oldId })).status).toBe(400);
    expect((await read({ threadId }, { role: "guest" })).status).toBe(403);
    expect(requests).toEqual([]);

    const direct = await read({ threadId, messageId: oldId });
    expect(direct.status).toBe(200);
    expect(direct.payload).toMatchObject({ targetMessageId: oldId, thread: { id: threadId }, scope: { organizationId, teamId, bootstrapped: false }, nextCursor: newestAt });
    expect(direct.payload.messages.map((message) => message.id)).toEqual([oldId, latestId]);
    const alias = await read({ threadId: legacyThreadId, messageId: "message-old-fixture" });
    expect(alias.payload.targetMessageId).toBe(oldId);

    const beforeTeamRequest = requests.length;
    expect((await read({ threadId: "team", messageId: originatingMessageId })).status).toBe(404);
    expect(requests.slice(beforeTeamRequest)).toContainEqual(expect.objectContaining({
      table: "chat_messages", method: "GET", select: "thread_id", id: `eq.${originatingMessageId}`,
    }));
    expect((await read({ threadId: "team" })).payload.thread.id).toBe(defaultTeamThreadId);
    activeTeamId = originatingTeamId;
    const oldMultiTeamLink = await read({ threadId: "team", messageId: originatingMessageId });
    expect(oldMultiTeamLink.payload).toMatchObject({ targetMessageId: originatingMessageId, thread: { id: originatingThreadId }, scope: { teamId: originatingTeamId } });
    activeTeamId = teamId;
    const wrongAlias = await read({ threadId: legacyThreadId, messageId: originatingMessageId });
    expect(wrongAlias.payload).toMatchObject({ targetMessageId: "", thread: { id: threadId } });

    activeTeamId = originatingTeamId;
    allowOriginatingTeam = false;
    expect((await read({ threadId: "team", messageId: originatingMessageId })).status).toBe(404);
    allowOriginatingTeam = true;
    originatingThread.archived_at = newestAt;
    expect((await read({ threadId: "team", messageId: originatingMessageId })).status).toBe(404);
    originatingThread.archived_at = null;
    originatingMessage.deleted_at = newestAt;
    expect((await read({ threadId: "team", messageId: originatingMessageId })).payload).toMatchObject({ targetMessageId: "", thread: { id: originatingThreadId }, messages: [] });
    originatingMessage.deleted_at = null;
    activeTeamId = teamId;

    for (const messageId of [foreignId, deletedId, uuid(50)]) {
      const unavailable = await read({ threadId, messageId });
      expect(unavailable.payload.targetMessageId).toBe("");
      expect(unavailable.payload.messages.map((message) => message.id)).toEqual([latestId]);
    }
    hideOld = true;
    expect((await read({ threadId, messageId: oldId })).payload.targetMessageId).toBe("");
    hideOld = false;
    participant.metadata = { deletedForUserAt: "2026-12-01T09:00:00Z" };
    expect((await read({ threadId, messageId: oldId })).payload.targetMessageId).toBe("");
    participant.metadata = { blockedAt: newestAt };
    expect((await read({ threadId, messageId: oldId })).status).toBe(404);
    participant.metadata = {};
    participant.left_at = newestAt;
    expect((await read({ threadId }, { role: "admin" })).status).toBe(404);
    participant.left_at = null;
    thread.archived_at = newestAt;
    expect((await read({ threadId })).status).toBe(404);
    thread.archived_at = null;
    expect((await read({ threadId: uuid(51) })).status).toBe(404);
    failHiddenReads = true;
    await expect(read({ threadId, messageId: oldId })).rejects.toMatchObject({ status: 503 });
    expect(requests.every(({ method }) => method === "GET")).toBe(true);
  } finally {
    globalThis.fetch = oldFetch;
    if (oldUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = oldUrl;
    if (oldKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = oldKey;
  }
});

function clearThreadFixtureId(suffix) {
  return `00000000-0000-4000-8000-${String(suffix).padStart(12, "0")}`;
}

function matchesClearThreadFixtureFilter(filter, id) {
  if (!filter) return true;
  return filter === `eq.${id}` || (
    filter.startsWith("in.(") && filter.slice(4, -1).replaceAll('"', "").split(",").includes(id)
  );
}

async function withClearThreadDatabaseFixture(run, { failDuplicateParticipantLookup = false } = {}) {
  const databaseUrl = "https://chat-clear-fixture.invalid";
  const previousUrl = process.env.SUPABASE_URL;
  const previousSecretKey = process.env.SUPABASE_SECRET_KEY;
  const previousFetch = globalThis.fetch;
  process.env.SUPABASE_URL = databaseUrl;
  process.env.SUPABASE_SECRET_KEY = "qa-fixture-key";

  const organizationId = clearThreadFixtureId(1);
  const teamId = clearThreadFixtureId(2);
  const actorId = clearThreadFixtureId(3);
  const recipientId = clearThreadFixtureId(4);
  const auditId = clearThreadFixtureId(5);
  const primaryThreadId = clearThreadFixtureId(6);
  const duplicateThreadId = clearThreadFixtureId(7);
  const inaccessibleThreadId = clearThreadFixtureId(8);
  const unrelatedThreadId = clearThreadFixtureId(9);
  const otherOrganizationId = clearThreadFixtureId(10);
  const otherOrganizationThreadId = clearThreadFixtureId(11);
  const legacyThreadId = `dm:${actorId}:${recipientId}`;
  const directThread = (id, legacyKey = legacyThreadId, orgId = organizationId) => ({
    id,
    organization_id: orgId,
    team_id: null,
    type: "dm",
    title: "Fixture direct conversation",
    visibility: "private",
    metadata: { legacyThreadId: legacyKey },
  });
  const directThreads = [
    directThread(primaryThreadId),
    directThread(duplicateThreadId),
    directThread(inaccessibleThreadId),
    directThread(unrelatedThreadId, `dm:${actorId}:${clearThreadFixtureId(12)}`),
    directThread(otherOrganizationThreadId, legacyThreadId, otherOrganizationId),
  ];
  const authorizedIds = [primaryThreadId, duplicateThreadId, unrelatedThreadId, otherOrganizationThreadId];
  const writes = [];
  let actorRole;

  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    expect(url.origin).toBe(databaseUrl);
    const table = url.pathname.split("/").at(-1);
    const params = url.searchParams;
    const method = options.method || "GET";
    if (method !== "GET") {
      writes.push({ table, method, params, body: JSON.parse(options.body) });
      return Response.json(table === "chat_audit_events" ? [{ id: auditId }] : []);
    }

    if (failDuplicateParticipantLookup && table === "chat_thread_participants" && params.get("thread_id") === `eq.${duplicateThreadId}`) {
      return Response.json({ message: "Duplicate thread participant lookup unavailable." }, { status: 503 });
    }

    const membership = { organization_id: organizationId, team_id: teamId, user_id: actorId, status: "active", role: actorRole };
    const rows = {
      chat_organizations: [{ id: organizationId }],
      chat_teams: [{ id: teamId, organization_id: organizationId }],
      chat_team_memberships: [membership],
      chat_threads: directThreads,
      chat_thread_participants: authorizedIds.map((threadId) => ({
        thread_id: threadId,
        user_id: actorId,
        participant_role: "owner",
        left_at: null,
      })),
    }[table] || [];
    return Response.json(rows.filter((row) => ["id", "organization_id", "team_id", "user_id", "thread_id", "type"].every(
      (key) => matchesClearThreadFixtureFilter(params.get(key), row[key])
    )));
  };

  async function requestClear(threadId, role = "admin") {
    actorRole = role;
    const req = Readable.from([JSON.stringify({ action: "clearThread", threadId, type: "dm" })]);
    req.method = "POST";
    req.headers = { "content-type": "application/json" };
    let payload;
    const res = { setHeader() {}, end: (body) => { payload = JSON.parse(body); } };
    await chatDatabase.handleDatabaseChatRequest(req, res, { id: actorId, role });
    return { status: res.statusCode, payload };
  }

  try {
    await run({ requestClear, writes, legacyThreadId, primaryThreadId, duplicateThreadId, inaccessibleThreadId, actorId, organizationId, auditId });
  } finally {
    globalThis.fetch = previousFetch;
    if (previousUrl === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = previousUrl;
    if (previousSecretKey === undefined) delete process.env.SUPABASE_SECRET_KEY;
    else process.env.SUPABASE_SECRET_KEY = previousSecretKey;
  }
}

test("chat database adapter is database-first and requires an explicit emergency legacy flag", () => {
  const previous = process.env.CHAT_STORAGE_MODE;
  const previousAllowLegacy = process.env.CHAT_ALLOW_LEGACY_STORAGE_FALLBACK;
  delete process.env.CHAT_STORAGE_MODE;
  delete process.env.CHAT_ALLOW_LEGACY_STORAGE_FALLBACK;

  expect(chatDatabase.isDatabaseChatEnabled()).toBe(true);

  process.env.CHAT_STORAGE_MODE = "database";
  expect(chatDatabase.isDatabaseChatEnabled()).toBe(true);

  process.env.CHAT_STORAGE_MODE = "legacy";
  expect(chatDatabase.isDatabaseChatEnabled()).toBe(true);

  process.env.CHAT_ALLOW_LEGACY_STORAGE_FALLBACK = "1";
  expect(chatDatabase.isDatabaseChatEnabled()).toBe(false);

  if (previous === undefined) {
    delete process.env.CHAT_STORAGE_MODE;
  } else {
    process.env.CHAT_STORAGE_MODE = previous;
  }
  if (previousAllowLegacy === undefined) {
    delete process.env.CHAT_ALLOW_LEGACY_STORAGE_FALLBACK;
  } else {
    process.env.CHAT_ALLOW_LEGACY_STORAGE_FALLBACK = previousAllowLegacy;
  }
});

test("chat database adapter keeps staff-only baseline", () => {
  expect(chatDatabase._private.canUseChat({ role: "guest" })).toBe(false);
  expect(chatDatabase._private.canUseChat({ role: "player" })).toBe(false);
  expect(chatDatabase._private.canUseChat({ role: "coach" })).toBe(true);
  expect(chatDatabase._private.canUseChat({ role: "medical" })).toBe(true);
});

test("chat database clearThread clears only accessible backing rows of the logical conversation", async () => {
  await withClearThreadDatabaseFixture(async (fixture) => {
    const { status, payload } = await fixture.requestClear(fixture.legacyThreadId);
    expect(status).toBe(200);
    expect(payload).toMatchObject({ ok: true, action: "clearThread", auditId: fixture.auditId });
    expect(new Date(payload.clearedAt).toISOString()).toBe(payload.clearedAt);
    expect(fixture.writes.map(({ table, method }) => ({ table, method }))).toEqual([
      { table: "chat_messages", method: "PATCH" },
      { table: "chat_audit_events", method: "POST" },
    ]);
    const [clear, audit] = fixture.writes;
    expect(clear.params.get("thread_id")).toBe(`in.("${fixture.primaryThreadId}","${fixture.duplicateThreadId}")`);
    expect(clear.params.get("deleted_at")).toBe("is.null");
    expect(clear.params.get("created_at")).toBe(`lte.${payload.clearedAt}`);
    expect(clear.body).toMatchObject({ body: "", deleted_by: fixture.actorId, deleted_at: payload.clearedAt });
    expect(audit.body).toMatchObject([{
      action: "chat.clearThread",
      actor_id: fixture.actorId,
      organization_id: fixture.organizationId,
      thread_id: fixture.primaryThreadId,
      admin_action: true,
      destructive: true,
    }]);
  });
});

test("chat database clearThread requires both admin role and private-thread access", async () => {
  await withClearThreadDatabaseFixture(async (fixture) => {
    const deniedCoach = await fixture.requestClear(fixture.legacyThreadId, "coach");
    expect(deniedCoach).toMatchObject({ status: 403, payload: { ok: false } });
    const deniedAdmin = await fixture.requestClear(fixture.inaccessibleThreadId);
    expect(deniedAdmin).toMatchObject({ status: 403, payload: { ok: false } });
    expect(fixture.writes).toEqual([]);
  });
});

test("chat database clearThread leaves the logical thread unchanged if a backing access check fails", async () => {
  await withClearThreadDatabaseFixture(async (fixture) => {
    await expect(fixture.requestClear(fixture.legacyThreadId)).rejects.toMatchObject({
      status: 503,
      message: "Duplicate thread participant lookup unavailable.",
    });
    expect(fixture.writes).toEqual([]);

    const exact = await fixture.requestClear(fixture.primaryThreadId);
    expect(exact).toMatchObject({ status: 200, payload: { ok: true } });
    const patches = fixture.writes.filter(({ table, method }) => table === "chat_messages" && method === "PATCH");
    expect(patches).toHaveLength(1);
    expect(patches[0].params.get("thread_id")).toBe(`in.("${fixture.primaryThreadId}")`);
  }, { failDuplicateParticipantLookup: true });
});

test("chat database adapter normalizes message constraints", () => {
  expect(chatDatabase._private.normalizeMessageText("  hello\r\nteam  ")).toBe("hello\nteam");
  expect(chatDatabase._private.normalizeMessageText("x".repeat(1800))).toHaveLength(1600);
  expect(chatDatabase._private.normalizePriority("urgent")).toBe("urgent");
  expect(chatDatabase._private.normalizePriority("unknown")).toBe("normal");
  expect(chatDatabase._private.normalizeActionItemPriority("high")).toBe("urgent");
  expect(chatDatabase._private.normalizeActionItemPriority("medium")).toBe("important");
  expect(chatDatabase._private.normalizeActionItemStatus("done")).toBe("done");
  expect(chatDatabase._private.normalizeActionItemStatus("weird")).toBe("open");
  expect(chatDatabase._private.normalizeThreadType("matchday")).toBe("matchday");
  expect(chatDatabase._private.normalizeThreadType("announcement")).toBe("announcement");
});

test("chat database adapter builds explicit delivery state from read receipts", () => {
  const message = {
    id: "11111111-1111-4111-8111-111111111111",
    thread_id: "22222222-2222-4222-8222-222222222222",
    author_id: "33333333-3333-4333-8333-333333333333",
    created_at: "2026-07-13T12:00:00.000Z",
  };
  const delivery = chatDatabase._private.buildMessageDeliveryState(message, { id: message.thread_id }, [
    {
      thread_id: message.thread_id,
      user_id: message.author_id,
      last_read_message_id: message.id,
      last_read_at: "2026-07-13T12:00:00.000Z",
    },
    {
      thread_id: message.thread_id,
      user_id: "44444444-4444-4444-8444-444444444444",
      last_read_message_id: message.id,
      last_read_at: "2026-07-13T12:02:00.000Z",
    },
  ]);

  expect(delivery).toMatchObject({
    status: "read",
    deliveredAt: "2026-07-13T12:00:00.000Z",
    readAt: "2026-07-13T12:02:00.000Z",
    readBy: ["44444444-4444-4444-8444-444444444444"],
    readCount: 1,
    source: "chat_read_receipts",
  });

  expect(chatDatabase._private.buildMessageDeliveryState(message, { id: message.thread_id }, [])).toMatchObject({
    status: "delivered",
    deliveredAt: "2026-07-13T12:00:00.000Z",
    readBy: [],
    readCount: 0,
  });
});

test("chat database adapter preserves direct participant identity for client labels", () => {
  const actor = {
    id: "11111111-1111-4111-8111-111111111111",
    firstName: "Mak",
    lastName: "Lind",
    email: "mak@example.com",
    username: "mak.lind",
  };
  const participantId = "22222222-2222-4222-8222-222222222222";
  const metadata = chatDatabase._private.participantMetadataForThreadRow(
    actor,
    {
      participants: [
        {
          id: actor.id,
          firstName: "Mak",
          lastName: "Lind",
          email: "mak@example.com",
          username: "mak.lind",
        },
        {
          id: participantId,
          name: "Ceri Bowley",
          email: "ceri@example.com",
          username: "ceri.bowley",
        },
      ],
    },
    participantId
  );

  expect(metadata).toEqual({
    profile: {
      id: participantId,
      userId: participantId,
      name: "Ceri Bowley",
      firstName: "Ceri",
      lastName: "Bowley",
      email: "ceri@example.com",
      username: "ceri.bowley",
    },
  });

  expect(chatDatabase._private.participantClientPayload({
    user_id: participantId,
    participant_role: "member",
    notification_level: "all",
    metadata,
  })).toMatchObject({
    id: participantId,
    userId: participantId,
    name: "Ceri Bowley",
    firstName: "Ceri",
    lastName: "Bowley",
    email: "ceri@example.com",
    username: "ceri.bowley",
    participantRole: "member",
  });
});

test("chat database adapter hydrates legacy participants and senders from canonical profiles", () => {
  const senderId = "11111111-1111-4111-8111-111111111111";
  const recipientId = "22222222-2222-4222-8222-222222222222";
  const senderProfile = {
    user_id: senderId,
    display_name: "Mak Lind",
    first_name: "Mak",
    last_name: "Lind",
    email: "mak@example.com",
  };
  const recipientProfile = {
    user_id: recipientId,
    display_name: "Emma Thomson",
    first_name: "Emma",
    last_name: "Thomson",
    email: "emma@example.com",
  };

  expect(chatDatabase._private.participantClientPayload(
    { user_id: recipientId, participant_role: "member", metadata: {} },
    null,
    recipientProfile
  )).toMatchObject({
    id: recipientId,
    name: "Emma Thomson",
    firstName: "Emma",
    lastName: "Thomson",
    email: "emma@example.com",
  });

  const legacyMessage = chatDatabase._private.mapEnrichedMessage(
    {
      id: "33333333-3333-4333-8333-333333333333",
      thread_id: "44444444-4444-4444-8444-444444444444",
      author_id: senderId,
      body: "Ready for review",
      created_at: "2026-09-23T12:00:00.000Z",
      metadata: {},
    },
    { id: "44444444-4444-4444-8444-444444444444" },
    {
      receiptRows: [],
      reactionsByMessage: new Map(),
      attachmentsByMessage: new Map(),
      mentionsByMessage: new Map(),
      profilesByUserId: new Map([[senderId, senderProfile]]),
    }
  );

  expect(legacyMessage.author).toMatchObject({
    id: senderId,
    name: "Mak Lind",
    firstName: "Mak",
    lastName: "Lind",
    email: "mak@example.com",
  });
  expect(legacyMessage.author.name).not.toBe("Staff");
});

test("chat database adapter exposes persisted thread settings action", () => {
  const { readFileSync } = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../api/_lib/chat-database.js"), "utf8");

  expect(source).toContain("setThreadSettings: 30");
  expect(source).toContain("async function setThreadSettings");
  expect(source).toContain("metadata.settingsByUser = settingsByUser");
  expect(source).toContain("metadata.threadSettingsUpdatedAt = now");
  expect(source).toContain("result = await setThreadSettings(actor, body)");
});

test("chat database adapter exposes server-side participant management", () => {
  const { readFileSync } = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../api/_lib/chat-database.js"), "utf8");

  expect(source).toContain("setThreadParticipants: 12");
  expect(source).toContain("async function setThreadParticipants");
  expect(source).toContain("Team chat participants are managed by team membership");
  expect(source).toContain("chat_thread_participants");
  expect(source).toContain("participantClientPayload");
  expect(source).toContain("result = await setThreadParticipants(actor, body)");
});

test("chat database adapter exposes persistent action item API", () => {
  const { readFileSync } = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../api/_lib/chat-database.js"), "utf8");

  expect(source).toContain("createActionItem: 30");
  expect(source).toContain("updateActionItem: 40");
  expect(source).toContain("ACTION_ITEM_SELECT");
  expect(source).toContain("async function createActionItem");
  expect(source).toContain("async function updateActionItem");
  expect(source).toContain("readActionItemsForThreads(logicalThreadIds)");
  expect(source).toContain('action: "createActionItem"');
  expect(source).toContain('action: "updateActionItem"');
  expect(source).toContain("client_action_id=eq");
  expect(source).toContain("message:${requestedMessageId}");
  expect(source).toContain("isMissingOptionalTableError(error, \"chat_action_items\")");
});

test("chat database adapter exposes WhatsApp-style private and group actions", () => {
  const { readFileSync } = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../api/_lib/chat-database.js"), "utf8");

  expect(source).toContain("deleteMessageForMe: 30");
  expect(source).toContain("forwardMessage: 24");
  expect(source).toContain("setThreadUserState: 30");
  expect(source).toContain("leaveThread: 10");
  expect(source).toContain("async function deleteMessageForMe");
  expect(source).toContain("async function forwardMessage");
  expect(source).toContain("async function setThreadUserState");
  expect(source).toContain("async function leaveThread");
  expect(source).toContain("chat_message_user_states");
  expect(source).toContain('operation === "delete"');
  expect(source).toContain('normalizeParticipantRole(actorParticipant?.participant_role) === "owner"');
  expect(source).toContain("result = await deleteMessageForMe(actor, body)");
  expect(source).toContain("result = await forwardMessage(actor, body)");
  expect(source).toContain("result = await setThreadUserState(actor, body)");
  expect(source).toContain("result = await leaveThread(actor, body)");
});

test("chat database adapter allows video attachments through API and storage contracts", () => {
  const { readFileSync } = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../api/_lib/chat-database.js"), "utf8");

  expect(source).toContain('"video/mp4"');
  expect(source).toContain('"video/quicktime"');
  expect(source).toContain('"video/webm"');
  expect(source).toContain('"video/x-m4v"');
  expect(source).toContain('"mp4", "mov", "m4v", "webm"');
});

test("chat database adapter and private storage accept recorded voice attachment formats", () => {
  const { readFileSync } = require("node:fs");
  const migrationPath = new URL("../supabase/migrations/20261201145502_chat_voice_attachment_mime_types.sql", import.meta.url);
  const migration = readFileSync(migrationPath, "utf8");
  for (const [mimeType, extension] of [["audio/webm", "webm"], ["audio/mp4", "m4a"], ["audio/ogg", "ogg"]]) {
    expect(chatDatabase._private.isAllowedAttachmentMimeType(mimeType)).toBe(true);
    expect(chatDatabase._private.safeFileExtension(`voice-note.${extension}`)).toBe(extension);
    expect(migration).toContain(`'${mimeType}'`);
  }
  expect(migration).toContain("bucket.id = 'footballscience-chat-attachments'");
  expect(migration).toContain("bucket.public is false");
});

test("chat moderation endpoint supports admin filters", () => {
  const { readFileSync } = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../api/_lib/chat-database.js"), "utf8");

  expect(source).toContain("const auditAction");
  expect(source).toContain("action=in.(\"chat.deleteMessage\",\"chat.clearThread\")");
  expect(source).toContain("admin_action=eq.true");
  expect(source).toContain("destructive=eq.true");
  expect(source).toContain("failedUploads");
  expect(source).toContain("status=in.(failed,error)");
  expect(source).toContain('const includeFailedUploads = auditAction === "all" || auditAction === "failed-uploads"');
  expect(source).toContain("auditToDate.setUTCHours(23, 59, 59, 999)");
});

test("chat database adapter fails fast when Supabase is busy", () => {
  const { readFileSync } = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../api/_lib/chat-database.js"), "utf8");
  const apiSource = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../api/chat.js"), "utf8");

  expect(source).toContain("CHAT_DB_REQUEST_TIMEOUT_MS");
  expect(source).toContain("AbortSignal.timeout");
  expect(source).toContain("Chat database is temporarily busy. Please try again.");
  expect(source).toContain("throw createDatabaseError(result)");
  expect(apiSource).toContain("status >= 400 && status < 600 ? status : 500");
});

test("chat database adapter batches message enrichment for read-heavy views", () => {
  const { readFileSync } = require("node:fs");
  const path = require("node:path");
  const { fileURLToPath } = require("node:url");
  const source = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "../api/_lib/chat-database.js"), "utf8");

  expect(source).toContain("THREAD_READ_MODEL_SELECT");
  expect(source).toContain("async function readThreadReadModelRows");
  expect(source).toContain("const missingLastMessageIds");
  expect(source).toContain("const readModelEnrichment = buildMessageEnrichment");
  expect(source).toContain("fallbackLastMessageEnrichment");
  expect(source).toContain("function buildMessageEnrichment");
  expect(source).toContain("async function loadMessageEnrichment");
  expect(source).toContain("return threads.map((thread) => {");
  expect(source).toContain("const visibleMessages = await filterMessagesForActorByThread");
  expect(source).toContain("shouldShowThreadForActor");
  expect(source).toContain("readHiddenMessageStateRows");
  expect(source).not.toContain("await enrichMessages([lastMessage], thread)");
  expect(source).not.toContain("for (const message of messages.reverse())");
});
