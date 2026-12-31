import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import store from "../api/_lib/skunks-store.js";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

test("Skunk Room: private mobile rehearsal, live count, review, follow-up and final decision", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { server } = await installSdpAppFixture(page);
  const rows = new Map();
  const id = randomUUID();
  const ctx = { privateOnly: true, team: { id: randomUUID(), organizationId: randomUUID() }, role: "admin", actor: { id, firstName: "Coach" },
    deps: { readRecord: async key => ({ ok: true, entry: rows.get(key) }) } };
  const fromDatabase = data => JSON.parse(JSON.stringify(data).replaceAll(id, server.actor.id));
  await page.route("**/api/skunks**", async route => {
    const req = route.request();
    const query = new URL(req.url()).searchParams;
    expect(query.get("actorId")).toBe(server.actor.id);
    expect(query.get("teamId")).toBeTruthy();
    expect(req.headers().authorization).toMatch(/^Bearer /);
    if (query.has("setup")) return route.fulfill({ json: { ok: true, staff: [], blocks: [{ title: "Build Up", time: "10:12" }] } });
    if (req.method() === "GET") return route.fulfill({ json: fromDatabase({ ok: true, privateOnly: true, canAssign: true, today: "2026-11-10",
      items: [...rows.values()].map(r => ({ ...JSON.parse(r.value), revision: r.revision })) }) });
    const body = JSON.parse(req.postData().replaceAll(server.actor.id, id));
    ctx.now = Date.now();
    const item = await store.save(ctx, body, async (record, revision) => {
      expect(rows.get(record.key)?.revision || 0).toBe(revision);
      rows.set(record.key, record);
      return { ok: true, entry: record };
    });
    return route.fulfill({ json: fromDatabase({ ok: true, item }) });
  });
  await page.goto("/?workspace=skunks");
  await waitForStorageHealthApp(page);
  const root = page.locator("#skunksWorkspace");
  const act = name => root.getByRole("button", { name, exact: true }).click({ timeout: 7000 });
  const check = async name => {
    await expect(root).toBeVisible();
    expect(await root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    const title = await root.locator(".workspace-top-card__identity").boundingBox();
    const tools = await root.locator(".platform-masthead-actions").boundingBox();
    expect(Math.abs((title.y + title.height / 2) - (tools.y + tools.height / 2))).toBeLessThan(10);
    await expect(root.locator(".sk-tabs [aria-current]")).toHaveCount(1);
    await page.screenshot({ path: info.outputPath(name + ".png") });
  };
  await expect(root.locator(".workspace-top-card .platform-masthead")).toHaveCount(1);
  await expect(root.locator(".workspace-top-card__title")).toHaveText("Skunk Room");
  await expect(root.getByRole("heading", {name:"New assignment"})).toBeVisible();
  await expect(root.getByLabel("Assign to")).toHaveCount(0);
  await expect(root.getByText("Private · Only you")).toBeVisible();
  await expect(root.getByRole("button", { name: "Send assignment", exact: true })).toHaveCount(0);
  await expect(root.locator('.sk-panel form [type="submit"]')).toHaveText("Start private practice");
  await expect(root.locator('.sk-panel input[type="hidden"][name="analystId"]')).toHaveValue(server.actor.id);
  await check("mobile");
  await act("Practice");
  await check("create");
  await act("Start private practice");
  await act("Accept assignment");
  await act("Yes");
  await act("No");
  await act("Undo");
  await act("Mark latest");
  await expect(root).toContainText("1 of 1");
  await root.getByText("Note for the next break").click();
  await root.getByLabel("Note").fill("Prova centralt.");
  await act("Share with Coach");
  await act("Head coach");
  await expect(root).toContainText("Prova centralt.");
  await expect(root.getByRole("button", { name: "Yes", exact: true })).toHaveCount(0);
  await check("coach");
  await act("Analyst");
  await page.setViewportSize({ width: 320, height: 680 });
  await check("analyst");
  await expect(root.getByRole("button", { name: "Yes", exact: true })).toBeInViewport({ ratio: 1 });
  await expect(root.getByRole("button", { name: "No", exact: true })).toBeInViewport({ ratio: 1 });
  await act("Finish and review");
  await root.getByLabel("Your feedback").fill("Testa en första touch inåt.");
  await act("Send feedback");
  await act("Follow up");
  await root.getByLabel("What do you want to find out?").fill("Hittar vi sexan?");
  await act("Send follow-up");
  await act("Accept assignment");
  await act("No");
  await act("Finish and review");
  await root.getByLabel("Your feedback").fill("Fortsätt träna.");
  await act("Send feedback");
  await act("Complete");
  await expect(root.locator(".sk-state")).toHaveText("Completed");
  await page.reload();
  await expect(root.getByRole("heading", {name:"New assignment"})).toBeVisible();
  await expect(root).not.toContainText("Fortsätt träna.");
  await page.setViewportSize({ width: 1180, height: 763 });
  await check("desktop");
  await act("History");
  await root.locator("button.sk-row").click();
  await expect(root).toContainText("Fortsätt träna.");
  await expect(root.locator(".sk-state")).toHaveText("Completed");
  await expect(root).toContainText("Previous round");
  await page.setViewportSize({ width: 1440, height: 900 });
  await check("done");
  await act("Assignments");
  await expect(root.locator('[name="exercise"]')).toHaveValue("Build Up");
  await expect(root.locator('[name="time"]')).toHaveValue("10:12");
});

test("Only the verified owner can open Skunk Room from More on desktop and mobile", async ({ page }) => {
  await installSdpAppFixture(page);
  await page.route("**/api/skunks**", route => route.fulfill({ json: {
    ok: true, canAssign: true, privateOnly: true, items: [], blocks: [], staff: [], today: "2026-11-10",
  } }));
  const nav = page.locator("#workspaceList");
  for (const width of [1180, 390]) {
    await page.setViewportSize({ width, height: 763 });
    await page.goto("/?workspace=home");
    await waitForStorageHealthApp(page);
    await expect(nav.locator(':scope > [data-open-workspace="skunks"], [data-sidebar-pin="skunks"]')).toHaveCount(0);
    await nav.locator(".platform-nav-more-trigger").click();
    const entry = nav.getByRole("menu").getByRole("button", { name: "Skunk Room", exact: true });
    await expect(entry).toBeVisible();
    await entry.click();
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "skunks");
    await expect(nav.locator(".platform-nav-more-trigger")).toHaveClass(/is-active/);
    await expect(page.getByRole("heading", { name: "New assignment" })).toBeVisible();
    await expect(nav.locator(".platform-nav-more[open]")).toHaveCount(0);
  }
});
