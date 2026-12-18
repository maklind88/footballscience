import { test, expect } from "@playwright/test";

async function openHarness(page) {
  await page.route("**/display-harness", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.goto("/display-harness");
  await page.evaluate(async () => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey } =
      await import("/src/modules/presentation-mode/index.mjs");
    sessionStorage.setItem("coach-only", "Private session");
    const date = "2026-12-17";
    const deck = {
      infoSlides: [
        { id: "play", title: "Build-up", layout: "build-up" },
        { id: "briefing", title: "Next briefing", layout: "bullets", body: "Watch the right channel" },
      ],
      textFieldStyles: { cover: { "cover.title": { motion: [
        { effect: "fade-in", duration: 120 }, { effect: "move", x: 8, y: -10 }, { effect: "fade-out", duration: 120 },
      ] } } },
      slideOrder: ["cover", "play", "briefing", "overview"],
    };
    localStorage.setItem(dashboardPresentationStorageKey, JSON.stringify({ decks: { [date]: deck } }));
    window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => "coach-a",
      readJson: (name, fallback) => JSON.parse(localStorage.getItem(name)) ?? fallback,
      writeJson: (name, value) => localStorage.setItem(name, JSON.stringify(value)),
      isEditableTarget: el => !!el.closest("input,textarea,select,[contenteditable=true]"),
    });
    window.controller.bindInteractions();
    window.controller.open(date, "team");
  });
}

async function openWindow(page, reconnect = false) {
  if (!reconnect) await page.locator("[data-presentation-display]").click();
  const created = page.context().waitForEvent("page");
  await page.locator(reconnect ? "[data-display-reconnect]" : '[data-mode="display"]').click();
  const audience = await created;
  await expect(audience.locator(".presentation-slide")).toBeVisible();
  await expect(page.locator("[data-display-status]")).toHaveText("Audience connected");
  return audience;
}

test("Canceling the display check returns focus to the selected presentation option", async ({ page }) => {
  await openHarness(page);
  for (const trigger of ["[data-presentation-display]", "[data-presentation-start]"]) {
    const option = page.locator(trigger);
    await option.press("Enter");
    await expect(page.locator(".presentation-session-check")).toBeVisible();
    await page.evaluate(() => window.controller.render());
    await page.keyboard.press("Escape");
    await expect(page.locator(".presentation-session-check")).toHaveCount(0);
    await expect(option).toBeFocused();
    expect(page.context().pages()).toHaveLength(1);
  }
});

test("Presenter Display isolates the next slide and notes, syncs playback, rejoins and exits", async ({ page }) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.context().on("page", child => child.on("pageerror", error => errors.push(error.message)));
  await page.context().addInitScript(() => {
    if (!location.pathname.endsWith("/presentation-audience.html")) return;
    window.received = [];
    window.BroadcastChannel = class extends BroadcastChannel {
      constructor(name) {
        super(name);
        this.addEventListener("message", ev => window.received.push(JSON.stringify(ev.data)));
      }
    };
  });
  await openHarness(page);
  await page.getByRole("button", { name: "Go to Build-up", exact: true }).click();
  let audience = await openWindow(page);
  await expect(page.locator("[data-display-title]")).toHaveText("Next briefing");
  await expect(page.frameLocator("[data-display-preview]").locator(".presentation-slide")).toContainText("Watch the right channel");
  await expect(page.locator("[data-display-clock]")).toHaveText(/^\d\d:\d\d$/);
  await page.locator("[data-display-toggle-timer]").click();
  await page.locator("[data-display-reset-timer]").click();
  await expect(page.locator("[data-display-elapsed]")).toHaveText("00:00");
  const note = page.locator("[data-coach-note-input]");
  await note.fill("Private cue");
  await note.press("ArrowRight");
  await expect(audience.locator("[data-build-up]")).toHaveAttribute("data-build-up", "0");
  await audience.locator("[data-audience-fullscreen]").click();
  await expect(page.locator("[data-display-status]")).toHaveText("Audience in fullscreen");
  await expect(audience.locator(".audience-controls")).toBeHidden();
  await page.locator("[data-presentation-next]").click();
  await expect(audience.locator("[data-build-up]")).toHaveAttribute("data-build-up", "1");
  await note.fill("Coach eyes only");
  const checkPrivacy = async () => {
    expect(await audience.evaluate(() => window.opener === null && !sessionStorage.getItem("coach-only"))).toBe(true);
    await expect(audience.locator("[data-display-desk], [data-coach-notes], .presentation-control-bar, iframe")).toHaveCount(0);
    const messages = await audience.evaluate(() => window.received.join(" "));
    expect(messages).toContain("data-build-up");
    expect(messages).not.toMatch(/Next briefing|Watch the right channel|Private cue|Coach eyes only|data-coach-notes/);
  };
  await checkPrivacy();
  await audience.close();
  await expect(page.locator("[data-display-reconnect]")).toBeVisible({ timeout: 13000 });
  audience = await openWindow(page, true);
  await expect(audience.locator("[data-build-up]")).toHaveAttribute("data-build-up", "1");
  await expect(note).toHaveValue("Coach eyes only");
  await checkPrivacy();
  await audience.keyboard.press("ArrowLeft");
  await expect(note).toHaveValue("Private cue");
  await audience.mouse.click(100, 100);
  await expect(note).toHaveValue("Coach eyes only");
  await page.locator("[data-session-replay]").click();
  await expect(audience.locator("[data-build-up]")).toHaveAttribute("data-build-up", "0");
  for (let i = 0; i < 3; i++) await page.locator("[data-presentation-next]").click();
  await expect(audience.locator(".presentation-slide")).toContainText("Watch the right channel");
  await expect(page.locator("[data-display-elapsed]")).toHaveText("00:00");
  await page.locator("[data-presentation-exit-fullscreen]").click();
  await expect.poll(() => audience.isClosed()).toBe(true);
  await expect(page.locator("[data-presentation-start]")).toBeVisible();
  expect(errors).toEqual([]);
});

test("Blocked audience recovers at the current animation without sharing the presenter sidebar", async ({ page }) => {
  await openHarness(page);
  await page.evaluate(() => { window.originalOpen = window.open; window.open = () => null; });
  await page.locator("[data-presentation-display]").click();
  await page.locator('[data-mode="display"]').click();
  await expect(page.locator("[data-display-status]")).toHaveText("Window blocked", { timeout: 10000 });
  const title = '[data-presentation-motion-field="cover.title"]';
  await expect(page.locator(title)).toHaveCSS("visibility", "hidden");
  await page.locator("[data-presentation-next]").click();
  await page.locator("[data-presentation-next]").click();
  await page.evaluate(() => { window.open = window.originalOpen; });
  const audience = await openWindow(page, true);
  await expect(audience.locator(title)).toBeVisible();
  expect(await audience.locator(title).evaluate(el => el.style.translate)).toContain("0.08");
  await audience.keyboard.press("Space");
  for (const view of [page, audience]) await expect(view.locator(title)).toHaveCSS("visibility", "hidden");
  await page.locator("[data-presentation-prev]").click();
  await expect(audience.locator(title)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect.poll(() => audience.isClosed()).toBe(true);
  await expect(page.locator("[data-presentation-display]")).toBeVisible();
});

test("Browser fullscreen fallback lets the audience hide controls and restore them with Escape", async ({ page }) => {
  await page.context().addInitScript(() => Object.defineProperty(document, "fullscreenEnabled", { value: false }));
  await openHarness(page);
  const audience = await openWindow(page);
  const hide = audience.getByRole("button", { name: "Hide controls" });
  await hide.click();
  await expect(audience.locator(".audience-controls")).toBeHidden();
  await audience.keyboard.press("Escape");
  await expect(hide).toBeVisible();
  await page.locator("[data-presentation-exit-fullscreen]").click();
  await expect.poll(() => audience.isClosed()).toBe(true);
});

test("Use second screen moves only the audience to a simulated projector", async ({ browser, baseURL }) => {
  // Disabling viewport emulation exposes Chromium's real screen assignments.
  const context = await browser.newContext({ baseURL, viewport: null, deviceScaleFactor: undefined, isMobile: undefined });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  let projector;
  try {
    await openHarness(page);
    const { browserContextId } = (await cdp.send("Target.getTargetInfo")).targetInfo;
    await cdp.send("Browser.setPermission", {
      permission: { name: "window-management" }, origin: baseURL, setting: "granted", browserContextId,
    });
    const left = await page.evaluate(() => screen.width + 200);
    projector = (await cdp.send("Emulation.addScreen", {
      left, top: 0, width: 1920, height: 1080, label: "Projector", isInternal: false,
    })).screenInfo;
    const audience = await openWindow(page);
    await audience.locator("[data-audience-external]").click();
    await expect(page.locator("[data-display-status]")).toHaveText("Audience in fullscreen");
    await expect.poll(() => audience.evaluate(() => screen.availLeft)).toBe(left);
    expect(await page.evaluate(() => screen.availLeft)).not.toBe(left);
    await expect(page.locator("[data-coach-note-input]")).toBeVisible();
    await expect(audience.locator(".audience-controls")).toBeHidden();
    await page.locator("[data-presentation-exit-fullscreen]").click();
    await expect.poll(() => audience.isClosed()).toBe(true);
  } finally {
    if (projector) await cdp.send("Emulation.removeScreen", { screenId: projector.id });
    await context.close();
  }
});
