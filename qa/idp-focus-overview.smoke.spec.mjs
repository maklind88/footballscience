import { expect, test } from "@playwright/test";

const focuses = [
  { id: "main-focus", rowVersion: 4, focusLevel: "main", category: "Tactical", status: "Active", title: "Threat and timing of runs into Zone #3", description: "Body shaping forward to threaten in behind. Time the run as the ball leaves the passer's foot, while staying available for a second movement." },
  { id: "support-focus", rowVersion: 7, focusLevel: "secondary", category: "Technical", status: "Active", title: "Receive under pressure", description: "First touch away from pressure. Scan before receiving and open the next passing lane." },
  { id: "personal-focus", rowVersion: 2, focusLevel: "personal", category: "Leadership", status: "Active", title: "Organise the first line of pressure", description: "Communicate the trigger and bring teammates into the press." },
];

async function mount(page, { rows = focuses, canEdit = true, courageCoach = false } = {}) {
  const writes = [];
  const detail = {
    profile: { playerId: "p1", playerName: "Player One", position: "Forward" },
    focuses: structuredClone(rows),
    goals: [{ id: "g1", focusId: "support-focus", title: "Three controlled receptions", status: "active" }],
    evidence: [{ id: "e1", focusId: "support-focus", note: "Opened the passing lane", evidenceType: "Coach Note" }],
    interventions: [{ id: "i1", focusId: "support-focus", title: "Receive and turn", status: "active" }, { id: "i2", focusId: "", title: "Unlinked exercise", status: "active" }],
  };
  const initial = structuredClone(detail);
  await page.route("**/__idp-overview-test", (route) => route.fulfill({ contentType: "text/html", body: '<html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body style="margin:0"><main id="idpWorkspace"></main></body></html>' }));
  await page.route("**/api/idp**", (route) => {
    if (route.request().method() !== "GET") {
      writes.push(route.request().postDataJSON());
      return route.fulfill({ status: 500, json: { error: "No writes expected" } });
    }
    return route.fulfill({ json: new URL(route.request().url()).searchParams.get("action") === "dashboard" ? { players: [{ profile: detail.profile }] } : detail });
  });
  await page.goto("/__idp-overview-test");
  await page.evaluate(async ({ editable, courage }) => {
    const module = await import("/src/modules/idp/index.mjs");
    const root = document.getElementById("idpWorkspace");
    root.addEventListener("click", module.handleClick);
    root.addEventListener("change", module.handleChange);
    root.addEventListener("submit", module.handleSubmit);
    module.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => editable,
      ...(courage ? { teamName: "North Carolina Courage", currentUser: { role: "coach" } } : {}) });
  }, { editable: canEdit, courage: courageCoach });
  await page.locator('[data-idp-player="p1"]').click();
  await expect(page.locator(".idp-focus-overview")).toBeVisible();
  return { writes, detail, initial };
}

for (const width of [1450, 768, 390]) {
  test(`focus cards preserve data and stay readable at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 950 });
    const { writes, detail, initial } = await mount(page);
    const overview = page.locator(".idp-focus-overview");
    const cards = overview.locator(".idp-focus-card");
    await expect(cards).toHaveCount(3);
    await expect(overview.locator('[data-idp-action="new-focus"]')).toHaveCount(0);
    for (const focus of focuses) {
      await expect(overview.getByRole("heading", { name: focus.title, exact: true })).toHaveCount(1);
    }
    const boxes = await cards.evaluateAll((items) => items.map((item) => { const { x, y, width, height } = item.getBoundingClientRect(); return { x, y, width, height }; }));
    expect(boxes.every((box) => box.x >= 0 && box.x + box.width <= width)).toBe(true);
    if (width === 1450) {
      expect(new Set(boxes.map((box) => box.y)).size).toBe(1);
      expect(Math.max(...boxes.map((box) => box.height)) - Math.min(...boxes.map((box) => box.height))).toBeLessThan(2);
    }
    if (width === 390) expect(boxes[1].y).toBeGreaterThan(boxes[0].y + boxes[0].height);
    await testInfo.attach(`focus-cards-light-${width}.png`, { body: await overview.screenshot({ path: testInfo.outputPath(`focus-cards-light-${width}.png`) }), contentType: "image/png" });
    await page.locator('[data-idp-select-focus="support-focus"]').press("Enter");
    const selected = page.locator('[data-idp-select-focus="support-focus"]');
    await expect(selected).toHaveAttribute("aria-expanded", "true");
    await expect(selected).toBeFocused();
    const linked = page.locator("#idp-focus-detail-support-focus");
    await expect(linked).toContainText("Three controlled receptions");
    await expect(linked).toContainText("Opened the passing lane");
    await expect(linked).toContainText("Receive and turn");
    await expect(linked).not.toContainText("Unlinked exercise");
    await selected.press("Enter");
    await expect(linked).toBeHidden();
    await page.locator('[data-idp-edit-focus="personal-focus"]').click();
    await expect(page.locator('[data-idp-create-focus] [name="focusId"]')).toHaveValue("personal-focus");
    await expect(page.locator('[data-idp-create-focus] [name="title"]')).toHaveValue(focuses[2].title);
    await page.locator("[data-idp-close-action]").first().click();
    await page.evaluate(() => document.body.classList.add("is-dark-mode"));
    await testInfo.attach(`focus-cards-dark-${width}.png`, { body: await overview.screenshot({ path: testInfo.outputPath(`focus-cards-dark-${width}.png`) }), contentType: "image/png" });
    expect(writes).toEqual([]);
    expect(detail).toEqual(initial);
  });
}

test("single and read-only focus overviews do not invent or lose focuses", async ({ page }) => {
  const { writes } = await mount(page, { rows: [focuses[0]], canEdit: false });
  await expect(page.locator(".idp-focus-card")).toHaveCount(1);
  await expect(page.locator("[data-idp-edit-focus]")).toHaveCount(0);
  await expect(page.locator('[data-idp-action="new-focus"]')).toHaveCount(0);
  await page.locator('[data-idp-select-focus="main-focus"]').click();
  await expect(page.locator("#idp-focus-detail-main-focus")).toBeVisible();
  expect(writes).toEqual([]);
});

test("previous focuses remain accessible without filling empty active slots", async ({ page }) => {
  const { writes } = await mount(page, { rows: [{ ...focuses[0], status: "Completed" }] });
  await expect(page.getByText("No active focus yet", { exact: true })).toBeVisible();
  await expect(page.locator('[data-idp-action="new-focus"]')).toBeVisible();
  await page.getByText("Previous focuses (1)", { exact: true }).click();
  await page.locator('[data-idp-select-focus="main-focus"]').click();
  await expect(page.locator("#idp-focus-detail-main-focus")).toBeVisible();
  expect(writes).toEqual([]);
});

test("empty overview stays compact without placeholder cards", async ({ page }) => {
  await mount(page, { rows: [] });
  await expect(page.locator(".idp-focus-card")).toHaveCount(0);
  await expect(page.getByText("No active focus yet", { exact: true })).toBeVisible();
  await expect(page.locator('[data-idp-action="new-focus"]')).toBeVisible();
});

test("draft focus stays visible rather than being treated as history", async ({ page }) => {
  await mount(page, { rows: [{ ...focuses[0], status: "Draft" }] });
  await expect(page.locator('[data-idp-select-focus="main-focus"]')).toBeVisible();
  await expect(page.locator(".idp-focus-history")).toHaveCount(0);
});

test("a Courage coach can publish and withdraw a legacy player focus", async ({ page }) => {
  await mount(page, { courageCoach: true });
  let publication = null;
  await page.route("**/api/idp?action=player-publication&playerId=p1", (route) => {
    const request = route.request();
    if (request.method() === "POST") {
      const { operation, revision, focus, nextStep, feedback } = request.postDataJSON();
      expect(revision).toBe(publication?.revision || 0);
      publication = { focus, nextStep, feedback, published: operation === "publish", revision: revision + 1 };
    }
    return route.fulfill({ json: { ok: true, publication } });
  });
  await expect(page.getByText("Once a focus is shared from its card, the player app uses card sharing.")).toBeVisible();
  await page.getByRole("button", { name: "Load legacy view" }).click();
  await expect(page.getByLabel("Shared focus")).toHaveValue(focuses[0].title);
  await page.getByLabel("Next step", { exact: true }).fill("Scan both shoulders.");
  await page.getByRole("button", { name: "Publish legacy focus" }).click();
  await expect(page.getByText("Legacy focus is published.", { exact: true })).toBeVisible();
  expect(publication).toEqual({ focus: focuses[0].title, nextStep: "Scan both shoulders.", feedback: "", published: true, revision: 1 });
  await page.getByRole("button", { name: "Withdraw", exact: true }).click();
  await expect(page.getByText("Legacy focus withdrawn.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Withdraw", exact: true })).toBeHidden();
});

test("a Courage coach reads only the selected player’s submitted feedback and can retry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { writes } = await mount(page, { courageCoach: true });
  let reads = 0;
  await page.route("**/api/idp?action=player-feedback&playerId=p1", (route) => {
    expect(route.request().method()).toBe("GET");
    reads += 1;
    if (reads === 1) return route.fulfill({ status: 503, json: { ok: false } });
    return route.fulfill({ json: { ok: true, feedback: [{
      id: "4765b949-4f59-4303-9d91-1515353b0107", message: "Saw space <after the first touch>.", createdAt: "2026-12-01T14:30:00Z",
    }] } });
  });
  const trigger = page.getByRole("button", { name: "Player feedback", exact: true });
  await expect(trigger).toBeVisible();
  expect(reads).toBe(0);
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Player feedback" });
  await expect(dialog.getByText("Player One")).toBeVisible();
  await expect(dialog.getByRole("status")).toHaveText("Could not load player feedback.");
  await dialog.getByRole("button", { name: "Try again" }).click();
  await expect(dialog.getByText("Saw space <after the first touch>.", { exact: true })).toBeVisible();
  await expect(dialog.getByText("1 Dec 2026")).toBeVisible();
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(reads).toBe(2);
  expect(writes).toEqual([]);
});
