import { test } from "node:test";
import assert from "node:assert/strict";
import { createDashboardChatThreadRuntime } from "../src/modules/chat/dashboard-chat-thread-runtime.mjs";
import { createDashboardChatMessageRuntime } from "../src/modules/chat/dashboard-chat-message-runtime.mjs";
import { createStaffChatVisibility } from "../src/modules/chat/chat-staff-visibility.mjs";
import { createChatWidgetToast } from "../src/modules/chat/chat-widget-toast.mjs";

const me = { id: "me", status: "active" };
const player = { id: "portal", status: "active", name: "Alex", playerOnly: true };
const staff = { id: "staff", status: "active", name: "Alex" };
const getPlatformUsers = () => [me, player, staff];
const oldMessage = {
  id: "old", text: "Player message", userId: player.id, author: player,
  threadId: "dm:me:portal", readBy: [], mentionedUserIds: [],
};
const threads = [
  { threadId: "database-dm", type: "DM", participants: [{ user_id: me.id }, { user_id: player.id }], unreadCount: 3 },
  { threadId: "group:room", type: "group", participants: [{ userId: me.id }, { userId: player.id }, { userId: staff.id }],
    lastMessage: { ...oldMessage, threadId: "group:room" } },
];

test("staff inbox excludes Player App identities from historical DMs and groups without losing stored chat", () => {
  const snapshot = structuredClone(threads);
  let saved = [oldMessage];
  const store = createDashboardChatMessageRuntime({
    getDashboardChatRuntimeMessages: () => saved,
    setDashboardChatRuntimeMessages: messages => { saved = messages; },
    getDashboardMessageIdentityKeys: message => [message.id],
  });
  const runtime = createDashboardChatThreadRuntime({
    getCurrentPlatformUser: () => me, getPlatformUsers, getDashboardChatApiThreads: () => threads,
    readDashboardMessages: store.readDashboardMessages,
    isSameDashboardUser: (a, b) => a.id === b.id,
    createDashboardChatThreadId: (a, b) => `dm:${a}:${b}`,
  });
  assert.equal(runtime.getDashboardChatThreadData(oldMessage.threadId), null);
  assert.equal(runtime.getDashboardChatThreadData("database-dm"), null);
  const inbox = runtime.getDashboardChatThreadList();
  assert.deepEqual(inbox.map(t => t.threadId).sort(), ["dm:me:staff", "group:room", "team"]);
  assert.equal(runtime.getDashboardChatUnreadCountForCurrentUser(), 0);
  assert.equal(JSON.stringify(inbox).includes("portal"), false);
  assert.deepEqual(threads, snapshot);
  const outgoing = { ...oldMessage, id: "outgoing", userId: me.id, author: me, threadId: "team", text: "Staff message" };
  store.writeDashboardMessages([...store.readDashboardMessages(), outgoing]);
  assert.deepEqual(store.readDashboardMessages(), [oldMessage, outgoing]);
  assert.equal(runtime.getDashboardChatThreadList().find(row => row.isTeamThread).lastMessage.text, "Staff message");
});

test("reply previews cannot pull a hidden message back from chat storage", () => {
  const visibility = createStaffChatVisibility(getPlatformUsers(), threads);
  const original = { ...oldMessage, threadId: "group:room" };
  const reply = { ...original, id: "reply", text: "Reply", userId: me.id, author: me, replyToId: oldMessage.id };
  assert.deepEqual(visibility.projectMessages([original, reply]), [{ ...reply, replyToId: "" }]);
  assert.equal(reply.replyToId, oldMessage.id);
});

test("an old Player App conversation cannot trigger a staff toast or browser notification", () => {
  const notifications = [];
  const toast = createChatWidgetToast({
    getCurrentPlatformUser: () => me, getPlatformUsers, getDashboardApiThreads: () => threads,
    readDashboardMessages: () => [oldMessage], readDashboardChatWidgetState: () => ({ selectedThreadId: "team" }),
    readDashboardChatWidgetNotificationState: () => ({ enabled: true }),
    readDashboardChatWidgetNotificationCursor: () => ({}),
    normalizeDashboardApiMessage: message => message, normalizeDashboardChatThreadId: id => id,
    sendBrowserNotification: payload => notifications.push(payload),
  });
  toast.syncDashboardChatWidgetNotificationCursor();
  assert.deepEqual(notifications, []);
});
