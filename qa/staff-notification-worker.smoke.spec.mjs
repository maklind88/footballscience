import { expect, test } from "@playwright/test";

// The full Chromium headless channel supports the browser notification store.
test.use({ channel: "chromium" });

test("Chromium acknowledges each Staff test and keeps both notifications", async ({ baseURL, context, page }) => {
  const origin = new URL(baseURL).origin;
  const url = origin + "/qa/staff-test-probe.html";
  await context.route(url, route => route.fulfill({ contentType: "text/html", body: "<title>Test</title>" }));
  await context.grantPermissions(["notifications"], { origin });
  await page.goto(url);
  const cdp = await context.newCDPSession(page);
  let registrationId;
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    const root = registrations.find(r => r.scopeURL === origin + "/" && !r.isDeleted);
    if (root) registrationId = root.registrationId;
  });
  await cdp.send("ServiceWorker.enable");
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/footballscience-sw.js");
    await navigator.serviceWorker.ready;
    window.receipts = [];
    window.channels = [];
  });
  await expect.poll(() => registrationId).toBeTruthy();
  const tags = [];
  for (let i = 0; i < 2; i++) {
    const tag = await page.evaluate(() => {
      const tag = "footballscience-chat-push-test-" + crypto.randomUUID();
      const channel = new BroadcastChannel(tag);
      window.channels.push(channel);
      channel.onmessage = e => { window.receipts.push([tag, e.data]); channel.close(); };
      return tag;
    });
    tags.push(tag);
    await cdp.send("ServiceWorker.deliverPushMessage", {
      origin, registrationId,
      data: JSON.stringify({ schema: "footballscience-chat-push-v1", tag, body: "Staff test", test: true }),
    });
    await expect.poll(() => page.evaluate(() => window.receipts)).toEqual(tags.map(t => [t, "accepted"]));
  }
  const stored = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready;
    return (await registration.getNotifications()).map(n => ({ tag: n.tag, title: n.title, icon: n.icon }));
  });
  expect(stored.map(n => n.tag).sort()).toEqual(tags.sort());
  for (const note of stored) {
    expect(note.title).toBe("Football Science · 🔔 Test");
    expect(note.icon).toBe(origin + "/assets/staff-alerts/reminder.png");
  }
});

for (const [kind, category, topic, body, destination, icon] of [
  ["player-feedback", undefined, "📝 Feedback", "New player feedback in IDP", "/?workspace=idp", "feedback"],
  ["reminder", undefined, "🔔 Reminders", "New reminders and updates", "/?workspace=home&staffNotices=1", "reminder"],
  ["reminder", "schedule", "📅 Schedule", "Team calendar updated", "/?workspace=home&staffNotices=1", "schedule"],
  ["support", undefined, "🛟 Support", "New support report", "/?workspace=home&staffNotices=1&supportReport=" + "b".repeat(32), "support"],
  ["reminder", "incident", "⚠️ Incidents", "Critical priority · Technical action needed", "/?workspace=admin&incidents=1", "incident"],
]) test("Chromium receives a Staff " + icon + " push after closing the app window", async ({ baseURL, context, page }) => {
  const origin = new URL(baseURL).origin;
  const fixtureUrl = `${origin}/qa/staff-worker-probe.html`;
  const incident = category === "incident";
  const tag = kind === "player-feedback" ? "staff-feedback-browser-qa" : "footballscience-" + (incident ? category : kind) + "-" + "b".repeat(32);
  const appIcon = kind === "support" || incident;
  const iconPath = appIcon ? "/assets/pwa/icon-192.png" : "/assets/staff-alerts/" + icon + ".png";
  await context.route(fixtureUrl, route => route.fulfill({
    contentType: "text/html",
    body: "<!doctype html><title>Staff worker probe</title>",
  }));
  await context.grantPermissions(["notifications"], { origin });

  // Keep CDP connected to an unrelated about:blank page, outside the worker scope.
  const cdp = await context.newCDPSession(page);
  let registrationId;
  cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
    const registration = registrations.find(item => item.scopeURL === `${origin}/` && !item.isDeleted);
    if (registration) registrationId = registration.registrationId;
  });
  await cdp.send("ServiceWorker.enable");

  const appWindow = await context.newPage();
  await appWindow.goto(fixtureUrl);
  await appWindow.evaluate(async () => {
    await navigator.serviceWorker.register("/footballscience-sw.js");
    await navigator.serviceWorker.ready;
  });
  await expect.poll(() => registrationId).toBeTruthy();
  await appWindow.close();
  expect(context.pages().map(client => client.url())).toEqual(["about:blank"]);

  await cdp.send("ServiceWorker.deliverPushMessage", {
    origin,
    registrationId,
    data: JSON.stringify({ schema: "footballscience-staff-push-v1", kind, tag, category, ...(incident && { priority: "critical" }) }),
  });

  const probe = await context.newPage();
  await probe.goto(fixtureUrl);
  await expect.poll(() => probe.evaluate(async tag => {
    const registration = await navigator.serviceWorker.ready;
    return (await registration.getNotifications({ tag })).map(({ title, body, data, icon }) => ({ title, body, data, icon }));
  }, tag)).toEqual([{
    title: "Football Science · " + topic,
    icon: origin + iconPath,
    body,
    data: { url: origin + destination, ...(incident && { incident: true }) },
  }]);
  expect(await probe.evaluate(async path => {
    const image = new Image();
    image.src = path;
    await image.decode();
    return [image.naturalWidth, image.naturalHeight];
  }, iconPath)).toEqual(appIcon ? [192, 192] : [216, 216]);
});
