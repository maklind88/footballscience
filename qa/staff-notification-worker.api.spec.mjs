import { readFileSync } from "node:fs";
import vm from "node:vm";
import { expect, test } from "@playwright/test";
import { staffBannerLabel } from "../src/modules/platform/staff-banners.mjs";
import { staffAlertBrand } from "../src/modules/platform/staff-alert-brand.mjs";

const origin = "https://footballscience.test";
const homeUrl = `${origin}/?workspace=home`;
const idpUrl = `${origin}/?workspace=idp`;
const chatPath = "/?workspace=home&chatThread=dm%3Astaff-a%3Astaff-b&message=message-1";
const chatUrl = `${origin}${chatPath}`;
const source = readFileSync(new URL("../footballscience-sw.js", import.meta.url), "utf8");

function createWorkerHarness(windows = [], { BroadcastChannel, showNotification } = {}) {
  const listeners = new Map();
  const calls = [];
  const imports = [];
  const self = {
    location: { origin },
    addEventListener: (type, listener) => listeners.set(type, listener),
    registration: { showNotification: showNotification || (async (title, options) => calls.push(["show", title, options])) },
    clients: {
      matchAll: async options => {
        calls.push(["match", options]);
        return windows;
      },
      openWindow: async url => calls.push(["open", url]),
    },
  };
  vm.runInNewContext(source, { self, URL, BroadcastChannel, importScripts: (...paths) => imports.push(...paths) });

  async function dispatch(type, details) {
    const pending = [];
    listeners.get(type)({ ...details, waitUntil: promise => pending.push(promise) });
    expect(pending).toHaveLength(1);
    await Promise.all(pending);
  }

  return { calls, imports, dispatch };
}

function pushPayload(payload) {
  return { data: { json: () => payload } };
}

function clickedNotification(url, calls) {
  return { notification: { data: { url }, close: () => calls.push(["close"]) } };
}

test("Staff feedback produces a private desktop notification without open windows", async () => {
  const worker = createWorkerHarness();
  await worker.dispatch("push", pushPayload({
    schema: "footballscience-staff-push-v1",
    kind: "player-feedback",
    tag: "footballscience-staff-feedback-123",
    title: "Player A",
    body: "Private reflection text",
    url: "https://example.test/",
    playerId: "player-123",
  }));

  expect(worker.imports).toEqual(["/src/core/sessions-offline-code-worker.js"]);
  expect(worker.calls).toEqual([["show", "Football Science · 📝 Feedback", {
    body: "New player feedback in IDP",
    tag: "footballscience-staff-feedback-123",
    renotify: false,
    icon: "/assets/staff-alerts/feedback.png",
    badge: "/assets/football-science-mark.png",
    data: { url: idpUrl },
  }], ["match", { type: "window" }]]);
  await worker.dispatch("notificationclick", clickedNotification(worker.calls[0][2].data.url, worker.calls));
  expect(worker.calls.slice(2)).toEqual([
    ["close"],
    ["match", { type: "window", includeUncontrolled: true }],
    ["open", idpUrl],
  ]);
});

test("Staff support opens the owner's bell from a cold start with only a safe reference and the FS mark", async () => {
  const report = "a1".repeat(16);
  const tag = "footballscience-support-" + report;
  const url = homeUrl + "&staffNotices=1&supportReport=" + report;
  for (const [probe, body] of [[false, "New support report"], [true, "Test report received"]]) {
    const worker = createWorkerHarness();
    await worker.dispatch("push", pushPayload({
      schema: "footballscience-staff-push-v1", kind: "support", test: probe, tag,
      title: "Private title", body: "Private content", icon: "https://other.test/", url: idpUrl,
    }));
    expect(worker.calls).toEqual([["show", "Football Science · 🛟 Support", {
      body, tag, icon: "/assets/pwa/icon-192.png", badge: "/assets/football-science-mark.png",
      renotify: false, data: { url },
    }], ["match", { type: "window" }]]);
    await worker.dispatch("notificationclick", clickedNotification(worker.calls[0][2].data.url, worker.calls));
    expect(worker.calls.at(-1)).toEqual(["open", url]);
  }
});

test("Staff support only hints at a change and focuses the exact report on click", async () => {
  const report = "bd".repeat(16);
  const url = homeUrl + "&staffNotices=1&supportReport=" + report;
  const messages = [];
  const tab = (name, path, visibilityState = "visible") => ({
    url: path, visibilityState,
    postMessage: data => messages.push([name, data]),
    navigate: () => messages.push([name, "navigate"]),
    focus: async () => messages.push([name, "focus"]),
  });
  const worker = createWorkerHarness([tab("editor", origin + "/?workspace=schedule"), tab("player", origin + "/player/"),
    tab("foreign", "https://other.test/"), { ...tab("embed", url), frameType: "nested" }, tab("support", url, "hidden")]);
  await worker.dispatch("push", pushPayload({ schema: "footballscience-staff-push-v1", kind: "support",
    tag: "footballscience-support-" + report }));
  expect(messages).toEqual([["editor", { type: "staff-support-changed" }]]);
  await worker.dispatch("notificationclick", clickedNotification(url, worker.calls));
  expect(messages.slice(1)).toEqual([["support", "focus"], ["support", { type: "staff-support-open", report }]]);
  expect(worker.calls.some(([action]) => action === "open")).toBe(false);
});

test("Malformed support references never enter system alerts or links", async () => {
  const prefix = "footballscience-support-";
  for (const tag of [null, prefix + "A".repeat(32), prefix + "a".repeat(32) + "&player=private",
    prefix + "a".repeat(31), [prefix + "a".repeat(32)]]) {
    const worker = createWorkerHarness();
    await worker.dispatch("push", pushPayload({ schema: "footballscience-staff-push-v1", kind: "support", tag,
      test: "true", url: chatUrl, report: "f".repeat(32) }));
    expect(worker.calls[0][2]).toMatchObject({
      tag: "footballscience-support", body: "New support report", data: { url: homeUrl + "&staffNotices=1" },
    });
  }
});

test("Staff reminder is neutral, refreshes only visible Staff windows and opens the bell without navigating an editor", async () => {
  const hints = [];
  const editor = { url: origin + "/?workspace=session-planner", visibilityState: "visible", postMessage: data => hints.push(data) };
  const worker = createWorkerHarness([editor, { ...editor, url: origin + "/player/" },
    { ...editor, url: "https://other.test/" }, { ...editor, frameType: "nested" }, { ...editor, visibilityState: "hidden" }]);
  const tag = "footballscience-reminder-" + "c".repeat(32);
  await worker.dispatch("push", pushPayload({ schema: "footballscience-staff-push-v1", kind: "reminder",
    title: "Private name", body: "Private note", url: "https://other.test", tag }));
  const url = homeUrl + "&staffNotices=1";
  expect(worker.calls[0]).toEqual(["show", "Football Science · 🔔 Reminders", expect.objectContaining({
    tag, body: "New reminders and updates", data: { url },
  })]);
  expect(hints).toEqual([{ type: "staff-notices-changed" }]);
  await worker.dispatch("notificationclick", clickedNotification(url, worker.calls));
  expect(worker.calls.at(-1)).toEqual(["open", url]);
});

test("System banners identify the Staff category using only neutral, predefined copy", async () => {
  for (const [category, topic, body] of [
    ["schedule", "📅 Schedule", "Team calendar updated"],
    ["task", "☑️ Tasks", "New assignment for you"],
    ["training", "📋 Training", "Training reflection reminder"],
    ["idp", "🎯 IDP", "New item to review in IDP"],
    ["medical-followup", "🔔 Reminders", "New reminders and updates"],
    ["__proto__", "🔔 Reminders", "New reminders and updates"],
    ["../../private", "🔔 Reminders", "New reminders and updates"],
  ]) {
    const worker = createWorkerHarness();
    await worker.dispatch("push", pushPayload({ schema: "footballscience-staff-push-v1", kind: "reminder", category,
      title: "Private name", body: "Confidential material", url: "https://other.test" }));
    expect(worker.calls[0]).toEqual(["show", "Football Science · " + topic, expect.objectContaining({
      body, icon: "/assets/staff-alerts/" + (topic === "🔔 Reminders" ? "reminder" : category) + ".png",
      badge: "/assets/football-science-mark.png",
      data: { url: homeUrl + "&staffNotices=1" },
    })]);
  }
});

test("Staff and the closed-window worker agree on topic art, headline and safe copy", async () => {
  for (const [row, category] of [
    [{ kind: "schedule-change" }, "schedule"],
    [{ type: "task" }, "task"],
    [{ kind: "training-review" }, "training"],
    [{ kind: "reflections" }, "feedback"],
    [{ kind: "idp-training" }, "idp"],
    [{ kind: "idp-reviews" }, "idp"],
    [{ kind: "medical-followup" }, "reminder"],
  ]) {
    const [kind, headline] = staffBannerLabel([row]);
    const worker = createWorkerHarness();
    await worker.dispatch("push", pushPayload({ schema: "footballscience-staff-push-v1",
      kind: category === "feedback" ? "player-feedback" : "reminder", category }));
    const [, title, options] = worker.calls[0];
    expect(kind).toBe(category);
    expect(options.icon).toBe("/assets/staff-alerts/" + kind + ".png");
    expect(staffAlertBrand(kind)).toContain(title.replace(/· \S+ /, "· "));
    // The worker cannot identify the type of IDP review and must stay generic.
    if (category !== "idp") expect(options.body).toBe(headline);
  }
});

test("Staff worker brands a Chat notification and preserves its exact message link", async () => {
  const worker = createWorkerHarness();
  await worker.dispatch("push", pushPayload({
    schema: "footballscience-chat-push-v1",
    title: "New message from Staff A",
    body: "Staff Chat",
    tag: "footballscience-chat-thread-1",
    threadId: "dm:staff-a:staff-b",
    messageId: "message-1",
    url: chatPath,
  }));

  expect(worker.calls[0]).toEqual(["show", "Football Science · 💬 Chat", expect.objectContaining({
    body: "New message from Staff A · Staff Chat",
    tag: "footballscience-chat-thread-1",
    icon: "/assets/staff-alerts/chat.png",
    badge: "/assets/football-science-mark.png",
    data: { url: chatUrl, threadId: "dm:staff-a:staff-b", messageId: "message-1" },
  })]);
  await worker.dispatch("notificationclick", clickedNotification(worker.calls[0][2].data.url, worker.calls));
  expect(worker.calls.at(-1)).toEqual(["open", chatUrl]);
});

test("Staff test reports a rejected display without sharing payloads or acknowledging real messages", async () => {
  const tag = "footballscience-chat-push-test-8170d97e-1ec4-45cc-bebd-cce0c22a2588";
  const events = [];
  const worker = createWorkerHarness([], {
    BroadcastChannel: class {
      constructor(name) { events.push(name); }
      postMessage(status) { events.push(status); }
      close() { events.push("closed"); }
    },
    showNotification: async () => { throw new Error("display rejected"); },
  });
  for (const test of [false, true]) {
    await expect(worker.dispatch("push", pushPayload({
      schema: "footballscience-chat-push-v1", test, tag, body: "synthetic text",
    }))).rejects.toThrow("display rejected");
  }
  expect(events).toEqual([tag, "rejected", "closed"]);
});

test("Staff worker retains the test notification body without repeating the brand", async () => {
  const worker = createWorkerHarness();
  await worker.dispatch("push", pushPayload({
    schema: "footballscience-chat-push-v1",
    title: "Football Science notifications",
    body: "This device can receive Staff notifications.",
    tag: "footballscience-chat-test",
    test: true,
    url: "/?workspace=home",
  }));

  expect(worker.calls).toEqual([["show", "Football Science · 🔔 Test", expect.objectContaining({
    body: "This device can receive Staff notifications.",
    tag: "footballscience-chat-test",
    icon: "/assets/staff-alerts/reminder.png",
    badge: "/assets/football-science-mark.png",
    data: { url: homeUrl, threadId: "", messageId: "" },
  })]]);
});

test("notification clicks focus the exact destination without navigating any open editor", async () => {
  const calls = [];
  const editingTab = {
    url: `${origin}/?workspace=session-planner`,
    focus: async () => calls.push("focus editor"),
    navigate: async () => calls.push("navigate editor"),
  };
  const oldChatMessage = {
    url: `${chatUrl}-old`,
    focus: async () => calls.push("focus wrong Chat message"),
    navigate: async () => calls.push("navigate wrong Chat message"),
  };
  const exactTab = {
    url: chatUrl,
    focus: async () => calls.push("focus exact Chat message"),
    navigate: async () => calls.push("navigate exact Chat message"),
  };
  const worker = createWorkerHarness([editingTab, oldChatMessage, exactTab]);

  await worker.dispatch("notificationclick", clickedNotification(chatUrl, worker.calls));
  expect(calls).toEqual(["focus exact Chat message"]);
  expect(worker.calls.some(([action]) => action === "open")).toBe(false);

  await worker.dispatch("notificationclick", clickedNotification(idpUrl, worker.calls));
  expect(calls).toEqual(["focus exact Chat message"]);
  expect(worker.calls.at(-1)).toEqual(["open", idpUrl]);
});

test("a destination that closes before focus can still open in a new window", async () => {
  const worker = createWorkerHarness([{
    url: idpUrl,
    focus: async () => { throw new Error("Window already closed"); },
  }]);
  await worker.dispatch("notificationclick", clickedNotification(idpUrl, worker.calls));
  expect(worker.calls.at(-1)).toEqual(["open", idpUrl]);
});

test("unknown payloads and unsafe click destinations fall back to Staff Home", async () => {
  const worker = createWorkerHarness();
  for (const push of [{}, pushPayload(null), pushPayload({ title: "Private", url: chatUrl }), {
    data: { json: () => { throw new SyntaxError("Malformed push"); } },
  }]) {
    await worker.dispatch("push", push);
    expect(worker.calls.at(-1)).toEqual(["show", "Football Science · 🔔 Staff", expect.objectContaining({
      body: "New activity is available.",
      tag: "footballscience-staff",
      data: { url: homeUrl },
    })]);
  }

  for (const unsafeUrl of [
    `${origin}/player/?workspace=idp`,
    `${origin}/api/idp`,
    "https://elsewhere.test/?workspace=idp",
    "https://user@footballscience.test/?workspace=idp",
    "javascript:alert(1)",
  ]) {
    await worker.dispatch("notificationclick", clickedNotification(unsafeUrl, worker.calls));
    expect(worker.calls.at(-1)).toEqual(["open", homeUrl]);
  }
});

test("window checks preserve exclusivity and report only requested counts", async () => {
  const source = { type: "window", url: homeUrl, id: "self" };
  for (const [windows, includeCounts, expected] of [
    [[source], false, { exclusive: true }],
    [[source, { id: "other", url: chatUrl }], false, { exclusive: false }],
    [[source, { id: "other", url: chatUrl }, { id: "embed", frameType: "nested" }], true,
      { exclusive: false, windows: 2, embedded: 1 }],
    [[{ id: "unknown" }], true, { exclusive: false }],
  ]) {
    const worker = createWorkerHarness(windows);
    const replies = [];
    await worker.dispatch("message", { data: { type: "library-storage-exclusive", includeCounts }, source,
      ports: [{ postMessage: message => replies.push(message) }] });
    expect(replies).toEqual([expected]);
    expect(worker.calls).toEqual([["match", { type: "window", includeUncontrolled: true }]]);
  }
});

test("Scouting review reports a fixed workspace hint without disclosing identifiers or relaxing the lock", async () => {
  const source = { type: "window", url: homeUrl, id: "self" };
  for (const [url, hint] of [
    [origin + "/?workspace=scouting&player=sensitive", { label: "Scouting", background: true }],
    [origin + "/?workspace=unknown-sensitive", { label: "Football Science", background: true }],
    [origin + "/sensitive", { label: "another Football Science page", background: true }],
    ["https://outside.test/?workspace=home", {}],
  ]) {
    const worker = createWorkerHarness([source, { id: "sensitive", url, visibilityState: "hidden" }]);
    const replies = [];
    await worker.dispatch("message", {
      data: { type: "library-storage-exclusive", includeCounts: true, reviewHint: true }, source,
      ports: [{ postMessage: message => replies.push(message) }],
    });
    expect(replies).toEqual([{ exclusive: false, windows: 1, embedded: 0, ...hint }]);
  }
});

test("archive preflight names only known workspaces, never changes the lock or exposes URLs", async () => {
  const source = { type: "window", url: homeUrl, id: "self" };
  const worker = createWorkerHarness([source, { id: "secret", url: chatUrl, visibilityState: "hidden" },
    { id: "private", url: idpUrl }, { id: "embed", url: idpUrl, frameType: "nested" }]);
  const replies = [];
  for (const archiveHints of [false, true]) {
    await worker.dispatch("message", {
      data: { type: "library-storage-exclusive", includeCounts: true, reviewHint: true, archiveHints }, source,
      ports: [{ postMessage: message => replies.push(message) }],
    });
  }
  const counts = { exclusive: false, windows: 3, embedded: 1 };
  expect(replies).toEqual([counts, { ...counts, labels: ["Home (background)", "IDP"] }]);
  expect(worker.calls).toEqual(Array(2).fill(["match", { type: "window", includeUncontrolled: true }]));
});
