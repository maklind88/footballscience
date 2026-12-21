import { expect, test } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";
import { platformDefaultTeamId } from "../src/core/app-runtime-constants.mjs";

test.use({ serviceWorkers: "block" });

const teamId = "c4541acf-4212-40af-86cf-68740de3eff1";
const coach = "89f2a143-7795-4494-bf08-95cebc5a4fd4";
const staff = "49cae22b-39fb-4eee-a35b-d793e36695a9";
const former = "3a568e61-f5a6-4a34-aaef-02da9c443ac6";

async function fixture(page, baseURL, { owner = true } = {}) {
  const origin = new URL(baseURL).origin;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    return url.origin === origin && route.request().method() === "GET" && !url.pathname.startsWith("/api/")
      ? route.continue() : route.abort();
  });
  const { server } = await installSdpAppFixture(page, { canPreviewWorkspaces: owner });
  const state = {
    ok: true, userId: server.actor.id, teamId, teamName: "QA first team", revision: 4,
    candidates: [{ id: coach, name: "Casey <Coach>", role: "coach" }, { id: staff, name: "Alex Staff", role: "admin" }],
    readerIds: [coach, former],
  };
  const calls = { reads: 0, writes: [], conflict: false };
  await page.route("**/api/reflection-readers**", route => {
    const req = route.request();
    expect(req.headers().authorization).toBe("Bearer qa-set-pieces-token-" + server.actor.id);
    expect(new URL(req.url()).searchParams.get("teamId")).toBe(platformDefaultTeamId);
    if (req.method() === "GET") calls.reads++;
    else {
      expect(req.method()).toBe("POST");
      const payload = req.postDataJSON();
      calls.writes.push(payload);
      if (calls.conflict) return route.fulfill({ status: 409, json: { ok: false } });
      state.revision++;
      state.readerIds = payload.readerIds;
    }
    return route.fulfill({ json: state });
  });
  await page.goto("/?workspace=admin", { waitUntil: "domcontentloaded" });
  await waitForStorageHealthApp(page);
  if (owner) await page.getByRole("button", { name: "Clubs & teams", exact: true }).click();
  const panel = page.locator("#adminWorkspace [data-admin-reflection-readers]");
  return { panel, state, calls };
}

test("Only the verified owner can select and revoke individual reflection readers for their team", async ({ page, baseURL }, info) => {
  const { panel, calls } = await fixture(page, baseURL);
  await expect(panel).toBeVisible();
  expect(calls.reads).toBe(0);
  await panel.getByText("Individual training reflections").click();
  const original = panel.getByRole("checkbox", { name: /Casey <Coach>/ });
  const additional = panel.getByRole("checkbox", { name: /Alex Staff/ });
  const save = panel.getByRole("button", { name: "Save access" });
  await expect(panel).toContainText("QA first team");
  await expect(panel).toContainText("past and future");
  await expect(panel.getByRole("checkbox")).toHaveCount(2);
  await expect(original).toBeChecked();
  await expect(additional).not.toBeChecked();
  await expect(save).toBeDisabled();
  await additional.check();
  expect(calls.writes).toEqual([]);
  await panel.screenshot({ path: info.outputPath("reflection-readers.png") });
  await save.click();
  await expect(panel.getByRole("status")).toHaveText("Access saved.");
  expect(calls.writes).toEqual([{ teamId, revision: 4, readerIds: [coach, staff] }]);
  await original.uncheck();
  await additional.uncheck();
  await save.click();
  await expect(panel.getByRole("status")).toHaveText("Access saved.");
  expect(calls.writes[1]).toEqual({ teamId, revision: 5, readerIds: [] });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  expect(await page.evaluate(ids => ids.some(id => [sessionStorage, localStorage].some(storage =>
    Object.values(storage).some(value => value.includes(id)))), [coach, staff])).toBe(false);
  await page.evaluate(() => window.__qaSetPiecesAuth("SIGNED_OUT", null));
  await expect(panel.getByRole("checkbox", { includeHidden: true })).toHaveCount(0);
});

test("Conflicting access changes require a fresh read and a mismatched account cannot populate the panel", async ({ page, baseURL }) => {
  const { panel, state, calls } = await fixture(page, baseURL);
  await panel.getByText("Individual training reflections").click();
  await panel.getByRole("checkbox", { name: /Casey/ }).uncheck();
  calls.conflict = true;
  await panel.getByRole("button", { name: "Save access" }).click();
  await expect(panel.getByRole("alert")).toContainText("Access changed");
  await expect(panel.getByRole("checkbox")).toHaveCount(0);
  state.userId = "another-admin";
  await panel.getByRole("button", { name: "Reload access" }).click();
  await expect(panel.getByRole("alert")).toContainText("could not be confirmed");
  await expect(panel).not.toContainText("Casey");
  expect(calls.writes).toHaveLength(1);
});

test("Other administrators cannot fetch or change individual reflection access", async ({ page, baseURL }) => {
  const { panel, calls } = await fixture(page, baseURL, { owner: false });
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await expect(page.locator('[data-open-workspace="admin"]:visible')).toHaveCount(0);
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: "admin" } }));
  });
  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "home");
  await expect(page.getByRole("button", { name: "Clubs & teams", exact: true })).toHaveCount(0);
  await expect(panel).toBeHidden();
  await expect(panel.locator("details")).toHaveCount(0);
  expect(calls.reads).toBe(0);
  expect(calls.writes).toEqual([]);
});
