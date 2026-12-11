import { expect, test } from "@playwright/test";
import { installStorageHealthAppFixture, waitForStorageHealthApp } from "./helpers/storage-health-app-fixture.mjs";

const staffId = "33f49d1b-36d5-4d15-966c-98e83efbe141";
const teamId = "aa0a0735-a52c-4c7b-988c-c1de3cdef291";
const focus = "Inviting quieter voices";

async function openShell(page, role, workspace) {
  const { server } = await installStorageHealthAppFixture(page);
  const actorId = server.actor.id;
  server.actor.app_metadata.role = role;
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
          areas: [{ id: "area-1", slot: "primary", name: focus, status: "Identified", reviewDate: "2026-09-12" }],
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

test("An assigned coach opens SDP, reads Staff on mobile and leaves no plan in the shell", async ({ page }) => {
  await page.setViewportSize({ width: 1380, height: 880 });
  const requests = await openShell(page, "coach", "schedule");
  const nav = page.getByRole("navigation", { name: "Platform sections" });
  const sdp = nav.getByRole("button", { name: "SDP", exact: true });
  const root = page.locator("#sdpWorkspace");
  await expect(root).toBeEmpty();
  expect(requests).toHaveLength(0);
  await sdp.click();
  await expect(sdp).toHaveAttribute("aria-current", "page");
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "sdp");
  await expect(root.getByRole("heading", { name: "Requires Attention" })).toBeVisible();
  const sections = root.getByRole("navigation", { name: "Staff Development" });
  await expect(sections.getByRole("button")).toHaveText([
    "Overview", "Staff", "Development Meetings", "Competency Library",
  ]);
  await expect(sections.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");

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

test("Home shows a private reminder once and dismisses it on opening Staff Development", async ({ page }) => {
  const requests = await openShell(page, "coach", "home");
  const sdp = page.getByRole("navigation", { name: "Platform sections" }).getByRole("button", { name: "SDP", exact: true });
  await expect(sdp).toHaveClass(/has-notification/, { timeout: 15_000 });
  await expect(sdp).toHaveAttribute("aria-description", /follow-ups due/);
  expect(requests).toEqual([{ method: "GET", authenticated: true }]);
  await expect(page.locator("#sdpWorkspace")).toBeEmpty();
  await expect(page.locator("body")).not.toContainText(focus);
  await sdp.click();
  await expect(page.locator("#sdpWorkspace")).toContainText("Requires Attention");
  await expect(sdp).not.toHaveClass(/has-notification/);
});

test("A guest deep link cannot mount SDP or request a development record", async ({ page }) => {
  const requests = await openShell(page, "guest", "sdp");
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator("body")).not.toHaveAttribute("data-active-workspace", "sdp");
  await expect(page.locator('#workspaceList [data-open-workspace="sdp"]')).toHaveCount(0);
  await expect(page.locator("#sdpWorkspace")).toBeEmpty();
  expect(requests).toHaveLength(0);
});
