import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { Readable } from "node:stream";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const chatDatabaseSource = readFileSync(path.join(__dirname, "../api/_lib/chat-database.js"), "utf8");
const appSource = readFileSync(path.join(__dirname, "../app-runtime.js"), "utf8");
const chatDomainSource = readFileSync(path.join(__dirname, "../src/modules/chat/dashboard-chat-api-domain-runtime.mjs"), "utf8");
const chatRecordsSource = readFileSync(path.join(__dirname, "../src/modules/chat/chat-api-records.mjs"), "utf8");
const chatThreadRuntimeSource = readFileSync(path.join(__dirname, "../src/modules/chat/dashboard-chat-thread-runtime.mjs"), "utf8");
const chatApiUiActionsSource = readFileSync(path.join(__dirname, "../src/modules/chat/chat-api-ui-actions.mjs"), "utf8");
const chatApiClientSource = readFileSync(path.join(__dirname, "../src/modules/chat/chat-api-client.mjs"), "utf8");
const chatApi = require("../api/chat.js");
const presenceApi = require("../api/presence.js");
const chatDatabase = require("../api/_lib/chat-database.js");
const { validateChatGroupAvatarImage } = require("../api/_lib/chat-group-avatar.js");
const groupAvatarPng = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAIAAACQkWg2AAAACXBIWXMAAAABAAAAAQBPJcTWAAAAFUlEQVR4nGNgYPhLIhrVMKph2GoAAISu/QH+5zsIAAAAAElFTkSuQmCC";
const groupAvatarJpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAAAQABAAD//gAPTGF2YzYwLjMuMTAwAP/bAEMACAQEBAQEBQUFBQUFBgYGBgYGBgYGBgYGBgcHBwgICAcHBwYGBwcICAgICQkJCAgICAkJCgoKDAwLCw4ODhERFP/EAEwAAQEAAAAAAAAAAAAAAAAAAAAHAQEBAAAAAAAAAAAAAAAAAAAFBxABAAAAAAAAAAAAAAAAAAAAABEBAAAAAAAAAAAAAAAAAAAAAP/AABEIABAAEAMBIgACEQADEQD/2gAMAwEAAhEDEQA/AI4Av4t//9k=";
const groupAvatarWebp = "data:image/webp;base64,UklGRjgAAABXRUJQVlA4ICwAAACQAQCdASoQABAAAgA0JaACdLoAA5gA/vmTb/+QH/+QH/+QH/8gP+IXeyAwAA==";
const {
  applyChatActionToState,
  applyRetentionPolicy,
  canUseChat,
  filterChatStateForActor,
  normalizeMessageText,
} = chatApi._private;
const {
  messageMentionedUserIds,
  normalizeMentionedUserIds,
  threadRequiresParticipantAccess,
} = chatDatabase._private;

const staffActor = {
  id: "coach-1",
  email: "coach@example.com",
  firstName: "Casey",
  lastName: "Coach",
  username: "casey.coach",
  role: "coach",
};

const adminActor = {
  ...staffActor,
  id: "admin-1",
  email: "admin@example.com",
  role: "admin",
};

test("chat action layer excludes guests", () => {
  expect(canUseChat({ id: "guest-1", role: "guest" })).toBe(false);
  expect(canUseChat(staffActor)).toBe(true);
});

test("typing broadcasts only verified ephemeral updates for accessible canonical threads", async () => {
  const databaseUrl = "https://chat-typing-fixture.invalid";
  const actorId = "11811111-1111-4111-8111-111111111111";
  const threadId = "b2222222-2222-4222-8222-222222222222";
  const sessionId = "c3333333-3333-4333-8333-333333333333";
  const originalFetch = globalThis.fetch;
  const environment = {
    SUPABASE_URL: databaseUrl,
    SUPABASE_ANON_KEY: "typing-anon-fixture",
    SUPABASE_SECRET_KEY: "sb_secret_typing_fixture",
    CHAT_STORAGE_MODE: "database",
    CHAT_ALLOW_LEGACY_STORAGE_FALLBACK: "0",
  };
  const originalEnv = Object.fromEntries(Object.keys(environment).map((key) => [key, process.env[key]]));
  Object.assign(process.env, environment);
  const broadcasts = [];
  const databaseRequests = [];
  let isParticipant = true;
  let archivedAt = null;
  let broadcastUnavailable = false;

  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    expect(url.origin).toBe(databaseUrl);
    const method = options.method || "GET";
    if (url.pathname.endsWith("/football-workspace-hub-v3.json") && method === "GET") return Response.json({}, { status: 404 });
    if (url.pathname === "/auth/v1/user") {
      const token = options.headers.Authorization;
      return Response.json({
        id: actorId,
        app_metadata: {
          role: token.includes("player") ? "player-portal" : "coach",
          status: token.includes("paused") ? "paused" : "active",
        },
      });
    }
    if (url.pathname === "/realtime/v1/api/broadcast") {
      expect(method).toBe("POST");
      expect(options.headers.apikey).toBe(environment.SUPABASE_SECRET_KEY);
      expect(options.headers.Authorization).toBeUndefined();
      broadcasts.push(...JSON.parse(options.body).messages);
      return Response.json({}, { status: broadcastUnavailable ? 503 : 202 });
    }
    databaseRequests.push({ method, path: url.pathname });
    if (url.pathname === "/rest/v1/chat_threads") {
      expect(url.searchParams.get("id")).toBe(`eq.${threadId}`);
      return Response.json([{ id: threadId, type: "group", visibility: "private", archived_at: archivedAt }]);
    }
    if (url.pathname === "/rest/v1/chat_thread_participants") {
      expect(url.searchParams.get("user_id")).toBe(`eq.${actorId}`);
      expect(url.searchParams.get("left_at")).toBe("is.null");
      return Response.json(isParticipant ? [{ thread_id: threadId, user_id: actorId, left_at: null }] : []);
    }
    throw new Error(`Unexpected typing fixture request ${method} ${url.pathname}`);
  };

  async function request(overrides = {}, token = "typing-staff-fixture") {
    const req = Readable.from([JSON.stringify({ action: "setTyping", threadId, active: true, sessionId, ...overrides })]);
    req.method = "POST";
    req.url = "/api/chat?intent=typing";
    req.headers = { authorization: `Bearer ${token}`, "content-type": "application/json" };
    let payload;
    const res = { setHeader() {}, end: (body) => { payload = JSON.parse(body); } };
    await chatApi(req, res);
    return { status: res.statusCode, payload, security: res.__platformSecurityContext };
  }

  try {
    expect((await request({ action: "sendMessage" })).status).toBe(400);
    expect((await request({ threadId: "team" })).status).toBe(400);
    expect((await request({ sessionId: "invalid" })).status).toBe(400);
    expect((await request({ active: "true" })).status).toBe(400);
    expect((await request({}, "typing-paused-fixture")).status).toBe(403);
    expect((await request({}, "typing-player-fixture")).status).toBe(403);
    expect(databaseRequests).toEqual([]);

    isParticipant = false;
    expect((await request()).status).toBe(403);
    isParticipant = true;
    archivedAt = "2026-12-01T12:00:00.000Z";
    expect((await request()).status).toBe(404);
    archivedAt = null;
    expect(broadcasts).toEqual([]);

    const startedAt = Date.now();
    const started = await request({ threadId: threadId.toUpperCase(), sessionId: sessionId.toUpperCase(), userId: "spoofed", expiresAt: 1 });
    expect(started.status).toBe(200);
    expect(started.security).toMatchObject({ logLifecycle: false, rateLimitBucket: "typing" });
    expect(broadcasts[0]).toEqual({
      topic: `chat-typing:${threadId}`,
      event: "typing",
      private: true,
      payload: { userId: actorId, active: true, sessionId, expiresAt: expect.any(Number) },
    });
    expect(broadcasts[0].payload.expiresAt).toBeGreaterThanOrEqual(startedAt + 6500);
    expect(broadcasts[0].payload.expiresAt).toBeLessThanOrEqual(Date.now() + 6500);

    expect((await request({ active: false })).status).toBe(200);
    expect(broadcasts[1].payload).toEqual({ userId: actorId, active: false, sessionId, expiresAt: 0 });
    broadcastUnavailable = true;
    expect((await request()).status).toBe(503);

    process.env.CHAT_STORAGE_MODE = "legacy";
    process.env.CHAT_ALLOW_LEGACY_STORAGE_FALLBACK = "1";
    expect((await request({ action: "sendMessage" })).status).toBe(400);
    expect((await request()).status).toBe(400);
    expect(broadcasts).toHaveLength(3);
    expect(databaseRequests.every(({ method }) => method === "GET")).toBe(true);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("presence strips historical typing fields and ignores typing supplied by old clients", async () => {
  const databaseUrl = "https://presence-fixture.invalid";
  const actorId = "22222222-2222-4222-8222-222222222222";
  const otherId = "33333333-3333-4333-8333-333333333333";
  const seenAt = new Date().toISOString();
  const originalFetch = globalThis.fetch;
  const environment = {
    SUPABASE_URL: databaseUrl,
    SUPABASE_ANON_KEY: "presence-anon-fixture",
    SUPABASE_SECRET_KEY: "presence-server-fixture",
    APP_STATE_DATABASE_MODE: "off",
  };
  const originalEnv = Object.fromEntries(Object.keys(environment).map((key) => [key, process.env[key]]));
  Object.assign(process.env, environment);
  const writes = [];
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    expect(url.origin).toBe(databaseUrl);
    if (url.pathname === "/auth/v1/user") {
      return Response.json({ id: actorId, app_metadata: { role: "coach" } });
    }
    if (url.pathname === "/rest/v1/chat_team_memberships") {
      return Response.json([actorId, otherId].map(user_id => ({
        user_id, team_id: actorId, organization_id: otherId, relationship: "staff", role: "coach", status: "active",
      })));
    }
    if (url.pathname === "/storage/v1/bucket/footballscience-app-state") {
      return Response.json({ id: "footballscience-app-state" });
    }
    expect(url.pathname).toBe("/storage/v1/object/footballscience-app-state/global/football-presence-v1.json");
    if (options.method === "PUT") {
      writes.push(JSON.parse(JSON.parse(options.body).value));
      return Response.json({});
    }
    return Response.json({ value: JSON.stringify({ entries: {
      [otherId]: { status: "online", lastSeenAt: seenAt, workspaceId: "team", typingThreadId: "legacy-private-dm", typingAt: seenAt },
    } }) });
  };

  async function request(method, body) {
    const req = Readable.from(body ? [JSON.stringify(body)] : []);
    req.method = method;
    req.url = "/api/presence";
    req.headers = { authorization: "Bearer presence-typing-fixture", "content-type": "application/json" };
    let payload;
    const res = { setHeader() {}, end: (result) => { payload = JSON.parse(result); } };
    await presenceApi(req, res);
    expect(res.statusCode).toBe(200);
    return payload;
  }

  function expectNoTyping(entries) {
    for (const entry of entries) {
      expect(entry).not.toHaveProperty("typingThreadId");
      expect(entry).not.toHaveProperty("typingAt");
    }
  }

  try {
    const read = await request("GET");
    expect(read.entries).toEqual([{ userId: otherId, status: "online", updatedAt: read.updatedAt }]);
    expectNoTyping(read.entries);
    const updated = await request("POST", { status: "away", workspaceId: "coach", typingThreadId: "another-private-dm", typingAt: seenAt });
    expect(updated.entries).toContainEqual({ userId: actorId, status: "away", updatedAt: updated.updatedAt });
    expect(updated.entries.every(row => !("workspaceId" in row) && !("lastActivityAt" in row))).toBe(true);
    expectNoTyping(updated.entries);
    expect(writes).toHaveLength(1);
    expectNoTyping(Object.values(writes[0].entries));
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("legacy notification lookup applies stored thread access and message visibility without writing", async () => {
  const apiUrl = "https://chat-legacy-link-fixture.invalid";
  const userId = "11111111-1111-4111-8111-111111111111";
  const threadId = "group-legacy-fixture";
  const excludedThreadId = "group-another-fixture";
  const createdAt = new Date().toISOString();
  const previousFetch = globalThis.fetch;
  const env = {
    SUPABASE_URL: apiUrl,
    SUPABASE_ANON_KEY: "legacy-query-anon-fixture",
    SUPABASE_SECRET_KEY: "legacy-query-secret-fixture",
    CHAT_STORAGE_MODE: "legacy",
    CHAT_ALLOW_LEGACY_STORAGE_FALLBACK: "1",
  };
  const previousEnv = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  const requests = [];
  globalThis.fetch = async (input, options = {}) => {
    const url = new URL(input);
    requests.push(options.method || "GET");
    expect(url.origin).toBe(apiUrl);
    if (url.pathname.endsWith("/football-workspace-hub-v3.json")) return Response.json({}, { status: 404 });
    if (url.pathname === "/auth/v1/user") return Response.json({ id: userId, app_metadata: { role: "coach" } });
    expect(url.pathname).toBe("/storage/v1/object/footballscience-app-state/global/football-dashboard-chat-v1.json");
    return Response.json({ value: JSON.stringify({
      threads: [{ id: threadId, type: "group", participantIds: [userId] }, { id: excludedThreadId, type: "group", participantIds: ["elsewhere"] }],
      messages: [
        { id: "message-visible", threadId, createdAt, text: "Hello" },
        { id: "message-hidden", threadId, createdAt, text: "Hidden", hiddenForUserIds: [userId] },
        { id: "message-deleted", threadId, createdAt, deletedAt: createdAt },
        { id: "message-foreign", threadId: excludedThreadId, createdAt, text: "Foreign" },
      ],
    }) });
  };

  async function read(thread, messageId) {
    const query = new URLSearchParams({ view: "notification", threadId: thread, messageId });
    const req = { method: "GET", url: `/api/chat?${query}`, headers: { authorization: "Bearer legacy-chat-notification-fixture", "x-footballscience-chat-active": "1" } };
    let payload;
    const res = { setHeader() {}, end: (body) => { payload = JSON.parse(body); } };
    await chatApi(req, res);
    return { status: res.statusCode, payload };
  }

  try {
    const visible = await read(threadId, "message-visible");
    expect(visible).toMatchObject({ status: 200, payload: { mode: "legacy", thread: { id: threadId }, targetMessageId: "message-visible" } });
    expect(visible.payload.messages.map((message) => message.id)).toEqual(["message-visible"]);
    for (const id of ["message-hidden", "message-deleted", "message-foreign"]) {
      expect((await read(threadId, id)).payload.targetMessageId).toBe("");
    }
    expect((await read(excludedThreadId, "message-foreign")).status).toBe(404);
    expect(requests.every((method) => method === "GET")).toBe(true);
  } finally {
    globalThis.fetch = previousFetch;
    for (const [key, value] of Object.entries(previousEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("sendMessage normalizes length and redacts body text from audit", () => {
  const result = applyChatActionToState(
    {},
    staffActor,
    {
      action: "sendMessage",
      threadId: "team",
      text: `@analyst ${"x".repeat(1700)}`,
      priority: "high",
    },
    { now: "2026-05-07T12:00:00.000Z" }
  );

  expect(result.ok).toBe(true);
  expect(result.message.text).toHaveLength(1600);
  expect(result.message.mentions).toContain("analyst");
  expect(result.state.audit[0].details.textLength).toBe(1600);
  expect(JSON.stringify(result.state.audit[0])).not.toContain("x".repeat(80));
});

test("clearThread is admin-only and soft-deletes messages", () => {
  const seed = applyChatActionToState(
    {},
    staffActor,
    { action: "sendMessage", threadId: "team", text: "Team update" },
    { now: "2026-05-07T12:00:00.000Z" }
  ).state;

  const denied = applyChatActionToState(
    seed,
    staffActor,
    { action: "clearThread", threadId: "team" },
    { now: "2026-05-07T12:01:00.000Z" }
  );

  expect(denied.ok).toBe(false);
  expect(denied.status).toBe(403);

  const cleared = applyChatActionToState(
    seed,
    adminActor,
    { action: "clearThread", threadId: "team" },
    { now: "2026-05-07T12:02:00.000Z" }
  );

  expect(cleared.ok).toBe(true);
  expect(cleared.state.messages[0].isDeleted).toBe(true);
  expect(cleared.state.messages[0].text).toBe("");
});

test("participant filtering protects dm threads", () => {
  const state = {
    threads: [
      { id: "team", type: "team", title: "Team" },
      { id: "dm-secret", type: "dm", participantIds: ["other-user"] },
      { id: "dm-empty", type: "dm", participantIds: [] },
    ],
    messages: [
      { id: "m1", threadId: "team", text: "Open staff note" },
      { id: "m2", threadId: "dm-secret", text: "Private note" },
      { id: "m3", threadId: "dm-empty", text: "Missing participants" },
    ],
  };

  const filtered = filterChatStateForActor(state, staffActor);

  expect(filtered.threads.map((thread) => thread.id)).toEqual(["team"]);
  expect(filtered.messages.map((message) => message.id)).toEqual(["m1"]);
});

test("message text trimming is stable", () => {
  expect(normalizeMessageText("  hello\r\nteam  ")).toBe("hello\nteam");
});

test("database read receipts resolve legacy thread ids before writing", () => {
  expect(chatDatabaseSource).toContain("createIfMissing === false");
  expect(chatDatabaseSource).toContain("body.thread_type");
  expect(chatDatabaseSource).toContain("const thread = await resolveThreadForAction(actor, body, { createIfMissing: false });");
  expect(chatDatabaseSource).toContain("const [threadSummary] = await enrichThreadSummaries(actor, [thread]);");
});

test("database chat mirrors RLS participant access for private threads", () => {
  expect(threadRequiresParticipantAccess({ type: "dm" })).toBe(true);
  expect(threadRequiresParticipantAccess({ type: "group" })).toBe(true);
  expect(threadRequiresParticipantAccess({ type: "system" })).toBe(true);
  expect(threadRequiresParticipantAccess({ type: "team" })).toBe(false);
  expect(threadRequiresParticipantAccess({ type: "medical" })).toBe(false);
  expect(chatDatabaseSource).toContain("if (threadRequiresParticipantAccess(thread))");
  expect(chatDatabaseSource).toContain("if (!actorParticipant)");
  expect(chatDatabaseSource).toContain("filterThreadsForActorAccess(actor, candidateThreads)");
  expect(chatDatabaseSource).toContain("filterThreadsForActorAccess(actor, Array.from(threadsById.values()))");
  expect(chatDatabaseSource).not.toContain('["team", "group", "medical", "matchday", "training", "announcement"]');
});

test("database messages preserve mentioned users for client payloads and push filtering", () => {
  const userOne = "11111111-1111-4111-8111-111111111111";
  const userTwo = "22222222-2222-4222-8222-222222222222";

  expect(normalizeMentionedUserIds([userOne, userOne, "bad-id", userTwo])).toEqual([userOne, userTwo]);
  expect(messageMentionedUserIds({
    mentioned_user_ids: [userTwo],
    metadata: { mentionedUserIds: [userOne, userOne] },
  })).toEqual([userTwo, userOne]);
  expect(chatDatabaseSource).toContain("mentionedUserIds,");
  expect(chatDatabaseSource).toContain("mentionHandles: mentions");
  expect(chatDatabaseSource).toContain("mentioned_user_id: userId");
  expect(chatDatabaseSource).toContain("message: enrichedMessage || message");
});

test("database sendMessage fails closed when attachment linking cannot be verified", () => {
  expect(chatDatabaseSource).toContain("Message text or an attachment is required.");
  expect(chatDatabaseSource).toContain("foundAttachmentIds.size !== attachmentIds.length");
  expect(chatDatabaseSource).toContain("Attachment could not be linked. Message was not sent.");
  expect(chatDatabaseSource).toContain("linkedAttachments.length !== attachmentIds.length");
  expect(chatDatabaseSource).toContain("deleted_at: new Date().toISOString()");
});

test("chat action items are promoted through the server API", () => {
  expect(chatApiClientSource).toContain("createActionItem(payload = {})");
  expect(chatApiClientSource).toContain('action: "createActionItem"');
  expect(chatApiClientSource).toContain("updateActionItem(payload = {})");
  expect(chatApiClientSource).toContain('action: "updateActionItem"');
  expect(chatApiUiActionsSource).toContain("async function createActionItemFromMessageWithApi");
  expect(chatApiUiActionsSource).toContain("async function updateActionItemStatusWithApi");
  expect(chatApiUiActionsSource).toContain('action: "createActionItem"');
  expect(chatApiUiActionsSource).toContain('action: "updateActionItem"');
  expect(appSource).toContain('copyMessageButton.dataset.dashboardChatPromoteTarget === "task"');
  expect(appSource).toContain("dashboardChatApiUiActions.createActionItemFromMessageWithApi");
  expect(appSource).toContain("dashboardChatApiUiActions.updateActionItemStatusWithApi");
});

test("chat API reads have client-side timeout and retry metadata", () => {
  expect(chatDomainSource).toContain("Chat API timed out. Try again.");
  expect(chatDomainSource).toContain("controller.abort()");
  expect(chatDomainSource).toContain("retryable: true");
  expect(chatDomainSource).toContain("Chat session check took too long. Try again.");
  expect(chatDomainSource).toContain("dashboardChatApiBackoffMs");
  expect(chatDomainSource).toContain("getDashboardChatApiBackoffResult");
  expect(chatDomainSource).toContain("Chat API is backing off while the platform data service recovers.");
});

test("pin, priority, reactions, and read receipts follow server rules", () => {
  const sent = applyChatActionToState(
    {},
    staffActor,
    { action: "sendMessage", threadId: "team", text: "Pin this for matchday" },
    { now: "2026-05-07T12:00:00.000Z" }
  );

  const messageId = sent.message.id;
  const pinned = applyChatActionToState(
    sent.state,
    staffActor,
    { action: "setMessagePinned", messageId, pinned: true },
    { now: "2026-05-07T12:01:00.000Z" }
  );

  expect(pinned.ok).toBe(true);
  expect(pinned.message.pinned).toBe(true);
  expect(pinned.state.audit[0].adminAction).toBe(true);

  const priority = applyChatActionToState(
    pinned.state,
    staffActor,
    { action: "setMessagePriority", messageId, priority: "urgent" },
    { now: "2026-05-07T12:02:00.000Z" }
  );

  expect(priority.ok).toBe(true);
  expect(priority.message.priority).toBe("urgent");

  const reacted = applyChatActionToState(
    priority.state,
    staffActor,
    { action: "addReaction", messageId, reaction: "like" },
    { now: "2026-05-07T12:03:00.000Z" }
  );

  expect(reacted.ok).toBe(true);
  expect(reacted.message.reactions.like).toContain(staffActor.id);

  const unread = applyChatActionToState(
    reacted.state,
    staffActor,
    { action: "markThreadRead", threadId: "team" },
    { now: "2026-05-07T12:04:00.000Z" }
  );

  expect(unread.ok).toBe(true);
  expect(unread.state.readReceipts.team[staffActor.id]).toBe("2026-05-07T12:04:00.000Z");
});

test("non-authors cannot delete another staff message unless admin", () => {
  const otherActor = {
    ...staffActor,
    id: "analyst-1",
    email: "analyst@example.com",
    role: "analyst",
  };
  const sent = applyChatActionToState(
    {},
    staffActor,
    { action: "sendMessage", threadId: "team", text: "Owner only" },
    { now: "2026-05-07T12:00:00.000Z" }
  );

  const denied = applyChatActionToState(
    sent.state,
    otherActor,
    { action: "deleteMessage", messageId: sent.message.id },
    { now: "2026-05-07T12:01:00.000Z" }
  );

  expect(denied.ok).toBe(false);
  expect(denied.status).toBe(403);

  const adminDeleted = applyChatActionToState(
    sent.state,
    adminActor,
    { action: "deleteMessage", messageId: sent.message.id },
    { now: "2026-05-07T12:02:00.000Z" }
  );

  expect(adminDeleted.ok).toBe(true);
  expect(adminDeleted.message.isDeleted).toBe(true);
  expect(adminDeleted.state.audit[0].destructive).toBe(true);
});

test("deleteMessageForMe hides only the current user's copy", () => {
  const otherActor = {
    ...staffActor,
    id: "analyst-1",
    email: "analyst@example.com",
    role: "analyst",
  };
  const sent = applyChatActionToState(
    {},
    staffActor,
    { action: "sendMessage", threadId: "team", text: "Private cleanup only" },
    { now: "2026-05-07T12:00:00.000Z" }
  );

  const deletedForMe = applyChatActionToState(
    sent.state,
    staffActor,
    { action: "deleteMessageForMe", messageId: sent.message.id },
    { now: "2026-05-07T12:01:00.000Z" }
  );

  expect(deletedForMe.ok).toBe(true);
  expect(deletedForMe.message.isDeleted).toBeFalsy();
  expect(deletedForMe.message.hiddenForUserIds).toContain(staffActor.id);
  expect(filterChatStateForActor(deletedForMe.state, staffActor).messages.map((message) => message.id)).not.toContain(sent.message.id);
  expect(filterChatStateForActor(deletedForMe.state, otherActor).messages.map((message) => message.id)).toContain(sent.message.id);
  expect(deletedForMe.state.audit[0]).toMatchObject({
    action: "chat.deleteMessageForMe",
    destructive: true,
  });
});

test("thread user-state delete/archive/block is private to one inbox", () => {
  const otherActor = {
    ...staffActor,
    id: "analyst-1",
    email: "analyst@example.com",
    role: "analyst",
  };
  const created = applyChatActionToState(
    {},
    staffActor,
    {
      action: "createThread",
      threadId: "dm:coach-1:analyst-1",
      type: "dm",
      participantIds: [staffActor.id, otherActor.id],
    },
    { now: "2026-05-07T12:00:00.000Z" }
  );
  const sent = applyChatActionToState(
    created.state,
    staffActor,
    { action: "sendMessage", threadId: "dm:coach-1:analyst-1", threadType: "dm", participantIds: [staffActor.id, otherActor.id], text: "DM seed" },
    { now: "2026-05-07T12:01:00.000Z" }
  );
  const deleted = applyChatActionToState(
    sent.state,
    staffActor,
    { action: "setThreadUserState", threadId: "dm:coach-1:analyst-1", operation: "delete" },
    { now: "2026-05-07T12:02:00.000Z" }
  );

  expect(deleted.ok).toBe(true);
  expect(deleted.thread.userState.deletedForUserAt).toBe("2026-05-07T12:02:00.000Z");
  expect(filterChatStateForActor(deleted.state, staffActor).threads.map((thread) => thread.id)).not.toContain("dm:coach-1:analyst-1");
  expect(filterChatStateForActor(deleted.state, otherActor).threads.map((thread) => thread.id)).toContain("dm:coach-1:analyst-1");

  const later = applyChatActionToState(
    deleted.state,
    otherActor,
    { action: "sendMessage", threadId: "dm:coach-1:analyst-1", threadType: "dm", participantIds: [staffActor.id, otherActor.id], text: "New DM" },
    { now: "2026-05-07T12:03:00.000Z" }
  );
  expect(filterChatStateForActor(later.state, staffActor).threads.map((thread) => thread.id)).toContain("dm:coach-1:analyst-1");

  const blocked = applyChatActionToState(
    later.state,
    staffActor,
    { action: "setThreadUserState", threadId: "dm:coach-1:analyst-1", operation: "block" },
    { now: "2026-05-07T12:04:00.000Z" }
  );
  expect(blocked.ok).toBe(true);
  expect(blocked.thread.userState.blockedAt).toBe("2026-05-07T12:04:00.000Z");
  expect(filterChatStateForActor(blocked.state, staffActor).threads.map((thread) => thread.id)).not.toContain("dm:coach-1:analyst-1");
});

test("forwardMessage creates a new message in the target thread", () => {
  const created = applyChatActionToState(
    {},
    staffActor,
    {
      action: "createThread",
      threadId: "group:staff-room",
      type: "group",
      title: "Staff Room",
      participantIds: [staffActor.id, "analyst-1"],
    },
    { now: "2026-05-07T12:00:00.000Z" }
  );
  const sent = applyChatActionToState(
    created.state,
    staffActor,
    { action: "sendMessage", threadId: "team", text: "Forward this" },
    { now: "2026-05-07T12:01:00.000Z" }
  );
  const forwarded = applyChatActionToState(
    sent.state,
    staffActor,
    { action: "forwardMessage", messageId: sent.message.id, targetThreadId: "group:staff-room", targetThreadType: "group" },
    { now: "2026-05-07T12:02:00.000Z" }
  );

  expect(forwarded.ok).toBe(true);
  expect(forwarded.message.id).not.toBe(sent.message.id);
  expect(forwarded.message.threadId).toBe("group:staff-room");
  expect(forwarded.message.text).toBe("Forward this");
  expect(forwarded.message.forwardedFromMessageId).toBe(sent.message.id);
  expect(forwarded.state.audit[0].action).toBe("chat.forwardMessage");
});

test("retention prunes old active, deleted, and audit entries", () => {
  const retained = applyRetentionPolicy(
    {
      retentionPolicy: {
        activeMessageDays: 365,
        deletedMessageDays: 30,
        auditDays: 730,
        maxMessagesPerThread: 100,
      },
      threads: [{ id: "team", type: "team" }],
      messages: [
        { id: "old-active", threadId: "team", text: "too old", createdAt: "2024-01-01T00:00:00.000Z" },
        { id: "fresh-active", threadId: "team", text: "fresh", createdAt: "2026-05-01T00:00:00.000Z" },
        {
          id: "old-deleted",
          threadId: "team",
          text: "",
          isDeleted: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          deletedAt: "2026-03-01T00:00:00.000Z",
        },
      ],
      audit: [
        { id: "old-audit", createdAt: "2023-01-01T00:00:00.000Z" },
        { id: "fresh-audit", createdAt: "2026-01-01T00:00:00.000Z" },
      ],
    },
    "2026-05-07T00:00:00.000Z"
  );

  expect(retained.messages.map((message) => message.id)).toEqual(["fresh-active"]);
  expect(retained.audit.map((entry) => entry.id)).toEqual(["fresh-audit"]);
});

test("thread settings persist mute and pin while manager-gating shared identity", () => {
  const seeded = applyChatActionToState(
    {},
    staffActor,
    { action: "sendMessage", threadId: "team", text: "Settings seed" },
    { now: "2026-05-07T12:00:00.000Z" }
  ).state;

  const updated = applyChatActionToState(
    seeded,
    staffActor,
    {
      action: "setThreadSettings",
      threadId: "team",
      settings: {
        muted: true,
        pinned: true,
        customTitle: "Staff Hub",
        avatarLabel: "SH",
      },
    },
    { now: "2026-05-07T12:01:00.000Z" }
  );

  expect(updated.ok).toBe(true);
  expect(updated.thread.settings.muted).toBe(true);
  expect(updated.thread.settings.pinned).toBe(true);
  expect(updated.thread.settings.customTitle).toBe("Staff Hub");
  expect(updated.thread.settings.avatarLabel).toBe("SH");
  expect(updated.thread.settingsByUser[staffActor.id].muted).toBe(true);
  expect(updated.thread.title).toBe("Staff Hub");
  expect(updated.state.audit[0].action).toBe("chat.setThreadSettings");

  const analystActor = {
    ...staffActor,
    id: "analyst-1",
    email: "analyst@example.com",
    role: "analyst",
  };
  const personalOnly = applyChatActionToState(
    updated.state,
    analystActor,
    { action: "setThreadSettings", threadId: "team", settings: { muted: true, pinned: true } },
    { now: "2026-05-07T12:02:00.000Z" }
  );
  expect(personalOnly.ok).toBe(true);
  expect(personalOnly.thread.settingsByUser[analystActor.id].pinned).toBe(true);

  const deniedRename = applyChatActionToState(
    updated.state,
    analystActor,
    { action: "setThreadSettings", threadId: "team", settings: { customTitle: "Analyst Rename" } },
    { now: "2026-05-07T12:03:00.000Z" }
  );
  expect(deniedRename.ok).toBe(false);
  expect(deniedRename.status).toBe(403);
});

test("thread participant management is manager-only and preserves private thread scope", () => {
  const seed = applyChatActionToState(
    {},
    staffActor,
    {
      action: "createThread",
      threadId: "group:staff-room",
      type: "group",
      title: "Staff Room",
      participantIds: [staffActor.id, "analyst-1"],
    },
    { now: "2026-05-07T13:00:00.000Z" }
  ).state;

  const denied = applyChatActionToState(
    seed,
    { ...staffActor, id: "analyst-1", email: "analyst@example.com", role: "analyst" },
    { action: "setThreadParticipants", threadId: "group:staff-room", addParticipantIds: ["medical-1"] },
    { now: "2026-05-07T13:01:00.000Z" }
  );
  expect(denied.ok).toBe(false);
  expect(denied.status).toBe(403);

  const updated = applyChatActionToState(
    seed,
    staffActor,
    {
      action: "setThreadParticipants",
      threadId: "group:staff-room",
      addParticipantIds: ["medical-1"],
      removeParticipantIds: ["analyst-1"],
      participantRoles: { "medical-1": "observer" },
    },
    { now: "2026-05-07T13:02:00.000Z" }
  );

  expect(updated.ok).toBe(true);
  expect(updated.thread.participantIds).toContain(staffActor.id);
  expect(updated.thread.participantIds).toContain("medical-1");
  expect(updated.thread.participantIds).not.toContain("analyst-1");
  expect(updated.thread.participantRoles[staffActor.id]).toBe("owner");
  expect(updated.thread.participantRoles["medical-1"]).toBe("observer");
  expect(updated.state.audit[0].action).toBe("chat.setThreadParticipants");

  const teamDenied = applyChatActionToState(
    updated.state,
    staffActor,
    { action: "setThreadParticipants", threadId: "team", addParticipantIds: ["someone"] },
    { now: "2026-05-07T13:03:00.000Z" }
  );
  expect(teamDenied.ok).toBe(false);
  expect(teamDenied.status).toBe(400);
});

test("group participants can leave and ownership is promoted", () => {
  const created = applyChatActionToState(
    {},
    staffActor,
    {
      action: "createThread",
      threadId: "group:staff-room",
      type: "group",
      title: "Staff Room",
      participantIds: [staffActor.id, "analyst-1"],
      participantRoles: { [staffActor.id]: "owner", "analyst-1": "member" },
    },
    { now: "2026-05-07T13:00:00.000Z" }
  );
  const left = applyChatActionToState(
    created.state,
    staffActor,
    { action: "leaveThread", threadId: "group:staff-room" },
    { now: "2026-05-07T13:01:00.000Z" }
  );

  expect(left.ok).toBe(true);
  expect(left.thread.participantIds).not.toContain(staffActor.id);
  expect(left.thread.participantIds).toContain("analyst-1");
  expect(left.thread.participantRoles["analyst-1"]).toBe("owner");
  expect(left.thread.userState.hiddenAt).toBe("2026-05-07T13:01:00.000Z");
  expect(filterChatStateForActor(left.state, staffActor).threads.map((thread) => thread.id)).not.toContain("group:staff-room");
  expect(left.state.audit[0].action).toBe("chat.leaveThread");
});

test("database chat group creation normalizes unsupported team visibility before insert", () => {
  expect(chatDatabaseSource).toContain("function normalizeThreadVisibility");
  expect(chatDatabaseSource).toContain('if (visibility === "team")');
  expect(chatDatabaseSource).toContain('return "members"');
  expect(chatDatabaseSource).toContain("const visibility = normalizeThreadVisibility(body.visibility, type);");
  expect(appSource).toContain('visibility: "members"');
});

test("database chat coalesces duplicate legacy threads for logical conversation history", () => {
  expect(chatDatabaseSource).toContain("async function readThreadsByLegacyKey");
  expect(chatDatabaseSource).toContain("function combineLogicalThreadSummaries");
  expect(chatDatabaseSource).toContain("async function readAccessibleLogicalThreads");
  expect(chatDatabaseSource).toContain("thread_id=${inFilter(logicalThreadIds)}");
  expect(chatDatabaseSource).toContain("filterMessagesForActorByThread(actor, messages, threadsById, { strict: notification })");
  expect(chatDatabaseSource).toContain("logicalThreadSourceIds");
  expect(chatDatabaseSource).toContain("function withDetailResponseMessageCount");
  expect(chatDatabaseSource).toContain("rawMessageCount: messages.length");
  expect(chatDatabaseSource).toContain("visibleMessageCount: filteredMessages.length");
  expect(chatDatabaseSource).toContain("threads: responseThreads");
  expect(chatDatabaseSource).toContain("historyComplete: exhaustedInitialPage");
  expect(chatRecordsSource).toContain("historyComplete: Boolean");
});

test("custom database groups keep their own title instead of managed room templates", () => {
  expect(chatRecordsSource).toContain("const templateByLegacyId = legacyThreadId");
  expect(chatRecordsSource).toContain('const templateByManagedType = ["medical", "matchday", "training", "announcement"].includes(type)');
  expect(/title:\s*String\(\s*thread\.title\s*\|\|\s*thread\.name\s*\|\|\s*template\?\.title/.test(chatRecordsSource)).toBe(true);
  expect(chatRecordsSource).toContain("archivedAt");
});

test("custom groups support top placement, avatar metadata, and safe delete", () => {
  expect(chatRecordsSource).toContain("createdAt: String(thread.created_at || thread.createdAt || \"\").trim()");
  expect(chatThreadRuntimeSource).toMatch(/Date\.parse\([^)]*apiThread\?\.createdAt/);
  expect(appSource).toContain("createDashboardChatThreadRuntime");
  expect(chatApiUiActionsSource).toContain("archiveThreadWithApi");
  expect(chatApiUiActionsSource).toContain('action: "archiveThread"');
  expect(chatDatabaseSource).toContain("async function archiveThread");
  expect(chatDatabaseSource).toContain("const thread = await resolveThreadForAction(actor, body, { createIfMissing: false });");
  expect(chatDatabaseSource).toContain('thread?.type !== "group"');
  expect(chatDatabaseSource).toContain("archived_at: now");
  expect(chatDatabaseSource).toContain("avatarUrl");
  expect(chatApiUiActionsSource).toContain("archiveThreadWithApi");
});

test("legacy custom groups support avatarUrl branding and archiveThread", () => {
  const created = applyChatActionToState(
    {},
    staffActor,
    {
      action: "createThread",
      threadId: "group:staff-room",
      type: "group",
      title: "Staff room",
      participantIds: ["analyst-1"],
    },
    { now: "2026-05-07T13:00:00.000Z" }
  );

  const branded = applyChatActionToState(
    created.state,
    staffActor,
    {
      action: "setThreadSettings",
      threadId: "group:staff-room",
      avatarUrl: "https://img.example/group.png",
    },
    { now: "2026-05-07T13:01:00.000Z" }
  );

  expect(branded.ok).toBe(true);
  expect(branded.thread.settings.avatarUrl).toBe("https://img.example/group.png");
  expect(branded.thread.metadata.avatarUrl).toBe("https://img.example/group.png");

  const archived = applyChatActionToState(
    branded.state,
    staffActor,
    {
      action: "archiveThread",
      threadId: "group:staff-room",
    },
    { now: "2026-05-07T13:02:00.000Z" }
  );

  expect(archived.ok).toBe(true);
  expect(archived.thread.archivedAt).toBe("2026-05-07T13:02:00.000Z");
  expect(archived.state.messages.some((message) => message.threadId === "group:staff-room")).toBe(false);
  expect(archived.state.audit[0]).toMatchObject({
    action: "chat.archiveThread",
    adminAction: true,
    destructive: true,
  });
});

test("group avatar accepts only bounded and correctly typed raster images", () => {
  for (const avatarImage of [groupAvatarPng, groupAvatarJpeg, groupAvatarWebp]) {
    expect(validateChatGroupAvatarImage(avatarImage, "group")).toEqual({ ok: true, avatarImage });
  }

  const pngBytes = Buffer.from(groupAvatarPng.split(",")[1], "base64");
  pngBytes.writeUInt32BE(513, 16);
  for (const avatarImage of [
    null,
    "",
    "https://example.test/group.png",
    "data:image/svg+xml;base64,PHN2Zy8+",
    "data:image/png;base64,SGVsbG8=",
    groupAvatarPng.replace("image/png", "image/jpeg"),
    groupAvatarWebp.slice(0, -4),
    `data:image/png;base64,${pngBytes.toString("base64")}`,
    `data:image/png;base64,${"a".repeat(8192)}`,
  ]) {
    expect(validateChatGroupAvatarImage(avatarImage, "group")).toMatchObject({ ok: false, status: 400 });
  }
  expect(validateChatGroupAvatarImage(groupAvatarPng, "dm")).toMatchObject({ ok: false, status: 400 });
});

test("legacy group creation stores a photo and avatar edits replace it without affecting other settings", () => {
  const threadId = "group:staff-photo";
  const create = {
    action: "createThread",
    threadId,
    type: "group",
    title: "Staff room",
    participantIds: ["analyst-1"],
  };
  const rejected = applyChatActionToState({}, staffActor, { ...create, avatarImage: "data:image/png;base64,SGVsbG8=" });
  expect(rejected).toMatchObject({ ok: false, status: 400 });

  const result = applyChatActionToState({}, staffActor, { ...create, avatarImage: groupAvatarPng });
  expect(result.thread.metadata.avatarImage).toBe(groupAvatarPng);
  const repeated = applyChatActionToState(result.state, staffActor, { ...create, avatarImage: groupAvatarJpeg });
  expect(repeated.thread.metadata.avatarImage).toBe(groupAvatarPng);

  const setThreadSettings = (state, settings, actor = staffActor) =>
    applyChatActionToState(state, actor, { action: "setThreadSettings", threadId, settings });
  const renamed = setThreadSettings(repeated.state, { customTitle: "New name", muted: true, pinned: true });
  expect(renamed.thread.metadata.avatarImage).toBe(groupAvatarPng);
  const denied = setThreadSettings(renamed.state, { avatarLabel: "NC" }, { id: "analyst-1", role: "analyst" });
  expect(denied).toMatchObject({ ok: false, status: 403 });
  const changed = setThreadSettings(renamed.state, { avatarLabel: "NC" });
  expect(changed.thread.metadata.avatarImage).toBeUndefined();
  expect(changed.thread.settings).toMatchObject({ customTitle: "New name", muted: true, pinned: true, avatarLabel: "NC" });
});
