import { expect, test } from "@playwright/test";

async function openBank(page, { canEdit = true, failId = "", count = 8 } = {}) {
  const profile = { playerId: "p1", playerName: "Test Spelare" };
  let clipBank = Array.from({ length: count }, (_, i) => ({
    id: "bank-" + i, playerId: profile.playerId, clipInstanceId: "original-" + i,
    matchDate: "2026-11-01", eventType: "match", videoId: "match",
    matchTitle: "NCC - Denver", startMs: i * 15000, endMs: (i + 1) * 15000,
    subPhase: i % 2 ? "Build Up" : "Block Defending",
  }));
  const writes = [];
  await page.route("**/__idp-clip-selection", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"><link rel="stylesheet" href="/src/modules/idp/idp-clip-bank.css"><main id="idpWorkspace"></main>',
  }));
  await page.route("**/api/**", route => {
    const request = route.request();
    const url = new URL(request.url());
    const action = url.searchParams.get("action");
    if (request.method() === "GET") {
      if (url.pathname !== "/api/idp") return route.fulfill({ json: { deliveries: [] } });
      const players = [{ profile, overallStatus: "New Clips To Review" }];
      return route.fulfill({ json: action === "dashboard" ? { players } : { profile, clipBank } });
    }
    const body = request.postDataJSON();
    writes.push(body);
    const id = body.clipBankItem.id;
    if (id === failId) return route.fulfill({ status: 503, json: { reason: "Unavailable" } });
    clipBank = clipBank.filter(clip => clip.id !== id);
    return route.fulfill({ json: { clipBankItem: { id } } });
  });
  await page.goto("/__idp-clip-selection");
  await page.evaluate(async editable => {
    const module = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", module.handleClick);
    root.addEventListener("input", module.handleInput);
    root.addEventListener("change", module.handleChange);
    module.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => editable,
      currentUser: { id: "qa", role: "coach" }, teamName: "North Carolina Courage" });
  }, canEdit);
  await page.locator('[data-idp-player="p1"]').click();
  await page.locator('.idp-profile-menu [data-idp-profile-view="clip-bank"]').click();
  const rows = page.locator(".idp-clip-bank-row");
  await expect(rows).toHaveCount(Math.min(count, 24));
  const row = i => rows.nth(i).locator("[data-idp-clip-play]");
  const checked = () => page.locator("[data-idp-clip-select]:checked").evaluateAll(list => list.map(el => el.dataset.idpClipSelect));
  const point = async (i, selector = "[data-idp-clip-play]") => {
    const { x, y, width, height } = await rows.nth(i).locator(selector).boundingBox();
    return [x + width / 2, y + height / 2];
  };
  return { rows, row, checked, point, writes };
}

test("Clip Bank selects ranges in both directions, combines clicks and queues clips in gesture order", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { row, point, checked, writes } = await openBank(page);
  const preview = page.locator("[data-idp-clip-preview-layer]");
  await row(1).click({ modifiers: ["Meta"] });
  // macOS translates Control-click into a context menu. Exercise the PC click separately.
  if (process.platform === "darwin") await row(2).dispatchEvent("click", { ctrlKey: true });
  else await row(2).click({ modifiers: ["Control"] });
  expect(await checked()).toEqual(["bank-1", "bank-2"]);
  await row(2).click({ modifiers: ["Meta"] });
  expect(await checked()).toEqual(["bank-1"]);
  await page.keyboard.down("Meta");
  await page.mouse.move(...await point(6));
  await page.mouse.down();
  await page.mouse.move(...await point(2));
  expect(await checked()).toEqual(["bank-1", "bank-2", "bank-3", "bank-4", "bank-5", "bank-6"]);
  await page.mouse.move(...await point(4));
  await page.mouse.up();
  await page.keyboard.up("Meta");
  await expect(preview).toHaveCount(0);
  expect(await checked()).toEqual(["bank-1", "bank-4", "bank-5", "bank-6"]);
  await testInfo.attach("clip-selection.png", { body: await page.screenshot(), contentType: "image/png" });
  await page.getByRole("button", { name: "Open selected (4)" }).click();
  await expect(preview.locator(".idp-clip-preview-item__body small")).toHaveText([/0:15/, /1:30/, /1:15/, /1:00/]);
  await preview.getByRole("button", { name: "Close preview" }).click();
  await page.getByRole("button", { name: "Clear selection" }).click();
  await page.mouse.move(...await point(0));
  await page.mouse.down();
  await page.mouse.move(...await point(3));
  await page.mouse.up();
  await expect(preview).toHaveCount(0);
  expect(await checked()).toEqual(["bank-0", "bank-1", "bank-2", "bank-3"]);
  await page.keyboard.down("Control");
  await page.mouse.move(...await point(5, "[data-idp-clip-select]"));
  await page.mouse.down();
  await page.mouse.move(...await point(7, "[data-idp-clip-remove]"));
  await page.mouse.up();
  await page.keyboard.up("Control");
  expect(await checked()).toHaveLength(7);
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.mouse.move(...await point(3));
  await page.mouse.down();
  await page.mouse.move(...await point(5));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  expect(await checked()).toHaveLength(7);
  await page.getByRole("button", { name: "Clear selection" }).click();
  await row(2).click({ modifiers: ["ControlOrMeta"] });
  await row(5).click({ modifiers: ["Shift"] });
  expect(await checked()).toEqual(["bank-2", "bank-3", "bank-4", "bank-5"]);
  await expect(preview).toHaveCount(0);
  expect(writes).toEqual([]);
});

test("Clip Bank removes only visible selected links after one confirmation and preserves failed rows", async ({ page }) => {
  const { rows, checked, writes } = await openBank(page, { failId: "bank-5" });
  await page.getByLabel("Select all visible clips").check();
  expect(await checked()).toHaveLength(8);
  await page.getByRole("searchbox").fill("Build Up");
  const remove = page.getByRole("button", { name: "Remove selected (4)" });
  await remove.click();
  await page.getByRole("button", { name: "Cancel" }).click();
  expect(writes).toEqual([]);
  await remove.click();
  await page.getByRole("button", { name: "Remove 4 clips" }).click();
  await expect(page.getByText(/Removed 2 of 4/)).toBeVisible();
  await expect(rows).toHaveCount(2);
  expect(writes).toEqual([1, 3, 5].map(i => ({
    action: "remove-clip-bank-item", clipBankItem: { playerId: "p1", id: "bank-" + i },
  })));
  expect(await checked()).toEqual(["bank-5", "bank-7"]);
  await page.getByRole("searchbox").fill("");
  await expect(rows).toHaveCount(6);
  expect(await checked()).toHaveLength(6);
});

test("Clip Bank keeps selection separate from write permissions and limits select-all to loaded rows", async ({ page }) => {
  const { rows, checked, writes } = await openBank(page, { canEdit: false, count: 28 });
  await page.getByLabel("Select all visible clips").check();
  await expect(page.locator("[data-idp-clip-remove-selected]")).toHaveCount(0);
  await page.locator("[data-idp-clip-show-more]").click();
  await expect(rows).toHaveCount(28);
  expect(await checked()).toHaveLength(24);
  await expect(page.getByLabel("Select all visible clips")).toHaveJSProperty("indeterminate", true);
  await page.getByRole("button", { name: "Open selected (24)" }).click();
  await expect(page.locator(".idp-clip-preview-item")).toHaveCount(24);
  expect(writes).toEqual([]);
});

test("Clip Bank extends the selection at the screen edge and removes the confirmed range once", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const { point, checked, rows, writes } = await openBank(page, { count: 20 });
  await page.getByRole("searchbox").focus();
  await page.mouse.move(...await point(2));
  await page.mouse.down();
  await page.mouse.move(420, 714);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
  await page.mouse.up();
  const selected = await checked();
  expect(selected.length).toBeGreaterThan(6);
  expect(selected).toEqual(selected.map((_, i) => "bank-" + (i + 2)));
  const remove = page.getByRole("button", { name: "Remove selected (" + selected.length + ")" });
  await expect(remove).toBeInViewport({ ratio: 1 });
  await remove.click();
  await page.getByRole("button", { name: "Remove " + selected.length + " clips" }).click();
  await expect(rows).toHaveCount(20 - selected.length);
  expect(writes.map(body => body.clipBankItem.id)).toEqual(selected);
  expect(await checked()).toEqual([]);
  await expect(page.locator("[data-idp-clip-remove-selected]")).toHaveCount(0);
});
