import { expect, test } from "@playwright/test";

// The full Chromium headless channel supports the browser notification store.
test.use({ channel: "chromium" });

test("Chromium receives a Staff feedback push after closing the app window", async ({ baseURL, context, page }) => {
  const origin = new URL(baseURL).origin;
  const fixtureUrl = `${origin}/qa/staff-worker-probe.html`;
  const tag = "staff-feedback-browser-qa";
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
    data: JSON.stringify({ schema: "footballscience-staff-push-v1", kind: "player-feedback", tag }),
  });

  const probe = await context.newPage();
  await probe.goto(fixtureUrl);
  await expect.poll(() => probe.evaluate(async tag => {
    const registration = await navigator.serviceWorker.ready;
    return (await registration.getNotifications({ tag })).map(({ title, body, data }) => ({ title, body, data }));
  }, tag)).toEqual([{
    title: "Football Science",
    body: "New player feedback is available.",
    data: { url: `${origin}/?workspace=idp` },
  }]);
});
