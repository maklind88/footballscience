import { expect, test } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";

const staffId = "33f49d1b-36d5-4d15-966c-98e83efbe141";
const teamId = "aa0a0735-a52c-4c7b-988c-c1de3cdef291";
const focus = "Inviting quieter voices";

async function openShell(page, workspace, role = "admin", canPreviewWorkspaces = true) {
  const { server } = await installSdpAppFixture(page, { role, canPreviewWorkspaces });
  const actorId = server.actor.id;
  const requests = [];
  await page.route("**/api/sdp**", route => {
    const request = route.request();
    requests.push({ method: request.method(), authenticated: /^Bearer .+/.test(request.headers().authorization) });
    if (role === "guest" || request.method() !== "GET") return route.fulfill({ status: 403, json: { ok: false } });
    if (new URL(request.url()).searchParams.get("reminders") === "1") {
      return route.fulfill({ json: { ok: true, actorId, dueSoon: true } });
    }
    return route.fulfill({ json: {
      ok: true, admin: false, actorId, teamId, library: { version: 0 },
      staff: [
        { id: actorId, name: "QA Coach", role: "Head Coach", department: "Coaching", canManage: false },
        { id: staffId, name: "QA Assistant", role: "Assistant Coach", department: "Coaching",
          managerId: actorId, managerName: "QA Coach", canManage: true },
      ],
      plans: {
        [actorId]: { sharedFeedback: "" },
        [staffId]: {
          version: 1, managerId: actorId, profile: {}, history: [], observations: [], meetings: [], commitments: [],
          areas: [{ id: "area-1", slot: "primary", name: focus, status: "Identified", reviewDate: "2020-09-12" }],
        },
      },
      privateNotes: { [staffId]: { version: 0, notes: [] } },
    } });
  });
  await page.goto("/?workspace=" + workspace);
  await waitForStorageHealthApp(page);
  expect(await page.evaluate(() => window.platformAuthStore.getCurrentUser().role)).toBe(role);
  return requests;
}

test("The platform owner opens SDP only through More, reads Staff on mobile and leaves no plan in the shell", async ({ page }) => {
  await page.setViewportSize({ width: 1380, height: 880 });
  const requests = await openShell(page, "schedule");
  const nav = page.getByRole("navigation", { name: "Platform sections" });
  const more = nav.getByRole("menu", { name: "More platform sections" });
  const trigger = nav.locator(".platform-nav-more-trigger");
  const sdp = nav.locator('.platform-nav-more-item[data-open-workspace="sdp"]');
  await expect(nav.locator('[data-open-workspace="sdp"]')).toHaveCount(1);
  await expect(sdp).toBeHidden();
  await trigger.click();
  await expect(more.getByRole("button", { name: "SDP", exact: true })).toBeVisible();
  await expect(sdp).toHaveAccessibleName("SDP");
  const root = page.locator("#sdpWorkspace");
  await expect(root).toBeEmpty();
  expect(requests).toHaveLength(0);
  await sdp.click();
  await expect(sdp).toHaveAttribute("aria-current", "page");
  await expect(more).toBeHidden();
  await expect(trigger).toHaveClass(/is-active/);
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "sdp");
  await expect(root.getByRole("heading", { name: "Today 1" })).toBeVisible();
  const sections = root.getByRole("navigation", { name: "Staff Development" });
  await expect(sections.getByRole("button")).toHaveText([
    "Today", "Staff", "Conversations",
  ]);
  await expect(root.getByRole("button", { name: "Competency Library" })).toBeVisible();
  await expect(sections.getByRole("button", { name: "Today" })).toHaveAttribute("aria-current", "page");

  await page.setViewportSize({ width: 390, height: 844 });
  await sections.getByRole("button", { name: "Staff", exact: true }).click();
  const person = root.getByRole("button", { name: /QA Assistant/ });
  await expect(person).toContainText(focus);
  await person.scrollIntoViewIfNeeded();
  await expect(person).toBeInViewport();
  await expect.poll(() => root.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await nav.getByRole("button", { name: "Schedule", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "schedule");
  await expect(root).toBeEmpty();
  await expect(page.locator("body")).not.toContainText(focus);
  expect(await page.evaluate(text => [localStorage, sessionStorage].some(storage =>
    Object.values(storage).some(value => value.includes(text))), focus)).toBe(false);
  expect(requests.length).toBeGreaterThan(0);
  expect(requests.every(req => req.method === "GET" && req.authenticated)).toBe(true);
});

test("SDP shares the platform header and keeps the same global controls through page changes", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const requests = await openShell(page, "schedule");
  const header = page.locator(".workspace-view.is-active .workspace-top-card");
  const dock = await header.locator(".platform-masthead").elementHandle();
  const schedule = await header.boundingBox();
  const nav = page.getByRole("navigation", { name: "Platform sections" });
  await nav.locator(".platform-nav-more-trigger").click();
  await nav.getByRole("button", { name: "SDP", exact: true }).click();
  const title = header.getByRole("heading", { name: "Staff Development", exact: true });
  const library = header.getByRole("button", { name: "Competency Library" });
  const refresh = header.getByRole("button", { name: "Refresh", exact: true });
  const bell = header.locator("#homeNotifications");
  const chat = header.locator("#platformChatDock");
  await expect(title).toBeVisible();
  await expect(header.locator(".workspace-top-card__club")).toHaveText(/\S/);
  await expect(header.locator(".workspace-top-card__mark")).toBeVisible();
  await expect(library).toBeVisible();
  await expect(bell).toBeVisible();
  const sdp = await header.boundingBox();
  for (const key of ["x", "y", "width", "height"]) expect(Math.abs(sdp[key] - schedule[key])).toBeLessThanOrEqual(1);

  for (const width of [1470, 1024, 835, 390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    const row = [];
    for (const item of [library, refresh, bell, chat]) {
      await expect(item).toBeInViewport({ ratio: 1 });
      const box = await item.boundingBox();
      if (row.length) {
        expect(box.x).toBeGreaterThanOrEqual(row.at(-1).x + row.at(-1).width - 1);
        expect(Math.abs(box.y + box.height / 2 - row[0].y - row[0].height / 2)).toBeLessThanOrEqual(1);
      }
      row.push(box);
    }
    const name = await title.boundingBox();
    expect(name.x + name.width <= row[0].x + 1 || name.y + name.height <= row[0].y + 1).toBe(true);
    expect(await title.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (process.env.SDP_VISUAL_CHECK) await page.screenshot({ path: "/private/tmp/fs-sdp-header-" + width + ".png" });
  }

  await page.setViewportSize({ width: 1470, height: 763 });
  await library.click();
  await expect(library).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("heading", { name: "Competency Library", exact: true })).toBeVisible();
  const before = requests.length;
  await refresh.click();
  await expect.poll(() => requests.length).toBeGreaterThan(before);
  await expect(page.locator("#sdpWorkspace .sd-message")).toBeEmpty();
  await expect(library).toHaveAttribute("aria-current", "page");
  await expect(page.locator("#hubShell .platform-masthead")).toHaveCount(1);
  expect(await header.evaluate((el, node) => node.parentElement === el, dock)).toBe(true);
  await bell.click();
  await expect(page.getByRole("dialog", { name: "Notifications" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bell).toBeFocused();
  await page.locator("#sdpWorkspace").getByRole("button", { name: "Today", exact: true }).click();
  await expect(library).not.toHaveAttribute("aria-current", "page");
  await nav.getByRole("button", { name: "Schedule", exact: true }).click();
  await expect(page.locator("#sdpWorkspace")).toBeEmpty();
  await expect(header.locator(".platform-masthead")).toHaveCount(1);
  expect(await header.evaluate((el, node) => node.parentElement === el, dock)).toBe(true);
  expect(requests.every(r => r.method === "GET")).toBe(true);
});

test("Home shows a private reminder once and dismisses it on opening Staff Development", async ({ page }) => {
  const requests = await openShell(page, "home");
  const nav = page.getByRole("navigation", { name: "Platform sections" });
  const sdp = nav.locator('.platform-nav-more-item[data-open-workspace="sdp"]');
  await nav.locator(".platform-nav-more-trigger").click();
  await expect(sdp).toHaveClass(/has-notification/, { timeout: 15_000 });
  await expect(sdp).toHaveAttribute("aria-description", /follow-ups due/);
  expect(requests).toEqual([{ method: "GET", authenticated: true }]);
  await expect(page.locator("#sdpWorkspace")).toBeEmpty();
  await expect(page.locator("body")).not.toContainText(focus);
  await sdp.click();
  await expect(page.locator("#sdpWorkspace")).toContainText("Review " + focus);
  await expect(sdp).not.toHaveClass(/has-notification/);
});

for (const role of ["admin", "club-admin", "team-admin", "coach", "guest"]) {
  test(`${role} without the More grant cannot open SDP or request records`, async ({ page }) => {
    const requests = await openShell(page, "sdp", role, false);
    await expect(page.locator("#hubShell")).toBeVisible();
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
    await expect(page.locator('[data-open-workspace="sdp"]')).toHaveCount(0);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("platform:open-workspace", {
      detail: { workspaceId: "sdp" },
    })));
    await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
    await expect(page.locator("#sdpWorkspace")).toBeEmpty();
    expect(requests).toHaveLength(0);
  });
}
