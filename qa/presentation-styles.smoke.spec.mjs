import { expect, test } from "@playwright/test";

const meeting = (page, type) => page.locator(
  `[data-dashboard-presentation-type="${type}"] [data-dashboard-open-presentation]`
);
const stylesheet = /^\/(?:presentation-mode\.css|src\/modules\/presentation-mode\/[^/]+\.css)$/;

test("Home renders without editor CSS and the first meeting waits for the editor imports only once", async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const requests = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (stylesheet.test(pathname)) requests.push(pathname);
  });
  const lateStyle = "/src/modules/presentation-mode/presentation-toolbar.css";
  await page.route(url => url.pathname === lateStyle, async route => {
    await gate;
    return route.continue();
  });
  const root = page.locator("#presentationModeRoot");
  try {
    await page.goto("/?workspace=home");
    await expect(meeting(page, "team")).toBeVisible();
    await expect(page.locator(".dashboard-presentation-band")).toHaveCSS("display", "grid");
    expect(requests).toEqual([]);

    await meeting(page, "team").click();
    await expect.poll(() => requests).toContain(lateStyle);
    await expect(page.getByRole("status").filter({ hasText: "Opening presentation" })).toBeVisible();
    await expect(root).toBeHidden();
  } finally {
    release();
  }
  await expect(root).toBeVisible();
  await expect(root).toHaveCSS("position", "fixed");
  await expect(root.locator("[data-presentation-stage]")).toHaveCSS("display", "grid");
  await expect(page.locator("head template[data-presentation-styles]")).toHaveCount(0);
  const active = await page.locator("head link[rel=stylesheet][id]").evaluateAll(links => links.map(link => link.id));
  expect(active.filter(id => ["sh", "ps", "pl", "hm", "dm", "z", "hl", "l", "pb", "hb"].includes(id)))
    .toEqual(["sh", "ps", "pl", "hm", "dm", "z", "hl", "l", "pb", "hb"]);
  expect(requests).toContain("/presentation-mode.css");
  expect(requests.length).toBeGreaterThanOrEqual(30);
  expect(new Set(requests).size).toBe(requests.length);
  const count = requests.length;
  await root.getByRole("button", { name: "Close presentation" }).click();
  await meeting(page, "technical").click();
  await expect(root).toBeVisible();
  expect(requests).toHaveLength(count);
});

test("A failed presentation stylesheet can be retried from Home", async ({ page }) => {
  let attempts = 0;
  await page.route(url => url.pathname === "/presentation-mode.css", route =>
    ++attempts === 1 ? route.abort() : route.continue());
  await page.goto("/?workspace=home");
  await meeting(page, "technical").click();
  const dialog = page.getByRole("dialog", { name: "Presentation", exact: true });
  await expect(dialog).toContainText("could not load");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(page.locator("#presentationModeRoot")).toBeHidden();
  await meeting(page, "team").click();
  await expect(page.locator("#presentationModeRoot")).toHaveCSS("position", "fixed");
  expect(attempts).toBe(2);
});

test("Cancelling a slow presentation keeps Home active when the last sheet arrives", async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route(url => url.pathname === "/presentation-mode.css", async route => {
    await gate;
    return route.continue();
  });
  await page.goto("/?workspace=home");
  try {
    await meeting(page, "team").click();
    const dialog = page.getByRole("dialog", { name: "Presentation", exact: true });
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.locator("head template[data-presentation-styles]")).toHaveCount(0);
  await expect(page.locator("#presentationModeRoot")).toBeHidden();
  await meeting(page, "technical").click();
  await expect(page.locator("#presentationModeRoot")).toBeVisible();
});
