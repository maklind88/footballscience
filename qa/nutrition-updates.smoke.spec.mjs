import { test, expect } from "@playwright/test";
import { newWeek } from "../src/modules/nutrition/nutrition-state.mjs";

const week = "2027-01-04", playerId = "player/1";
const key = playerId + "/" + week;
const target = { id: week + "/" + playerId + "/1", playerId, week, date: week };

async function setup(page) {
  const live = newWeek();
  live[0][2] = ["15:30", "Club", "Berry smoothie", "", "", ""];
  const state = {
    ok: true, actorId: "actor", teamId: "team", version: 1, today: "2026-12-30",
    roster: [{ id: "other", name: "Other Player" }, { id: playerId, name: "QA Player" }],
    data: { d: {}, p: {}, plans: { [key]: { live } }, b: null, t: {}, saved: [], foods: [] },
  };
  const requests = { reads: 0, writes: 0 };
  await page.route("**/api/nutrition**", async route => {
    if (route.request().method() === "POST") {
      const { data, version } = route.request().postDataJSON();
      expect(version).toBe(state.version);
      state.data = data;
      state.version++;
      requests.writes++;
    } else {
      requests.reads++;
      await requests.wait;
    }
    await route.fulfill({ json: state });
  });
  await page.route("**/nutrition-fixture", route => route.fulfill({ contentType: "text/html", body: "<main></main>" }));
  await page.goto("/nutrition-fixture");
  await page.evaluate(async () => {
    const { mountNutrition } = await import("/src/modules/nutrition/index.mjs");
    window.off = await mountNutrition({
      root: document.querySelector("main"), actorId: "actor", teamId: "team", getAuthToken: async () => "token",
      getSources: () => ({}), isCurrent: () => true,
      subscribeUpdates(fn) {
        window.onUpdate = fn;
        return () => { delete window.onUpdate; };
      },
    });
  });
  const push = (version = state.version, destination) => page.evaluate(update => window.onUpdate(update), { version, target: destination });
  const requestChange = () => {
    Object.assign(state.data.plans[key], { pending: true, chat: [{ type: "Adjustment", n: week, text: "Can I change my snack?" }] });
    state.version++;
  };
  return { state, requests, push, requestChange };
}

test("A new receipt and request update the selected week without replacing search or opening messages", async ({ page }) => {
  const { state, requests, push, requestChange } = await setup(page);
  const button = name => page.getByRole("button", { name, exact: true });
  await button("Player Plans").click();
  await button("Next week").click();
  await page.locator(".person").filter({ hasText: "QA Player" }).click();
  await button("Choose player, QA Player").click();
  await button("Plans").click();
  const search = page.getByRole("searchbox");
  await search.fill("QA");
  state.data.plans[key].ack = true;
  await push(++state.version);
  await expect(page.locator(".pbody")).toContainText("Received");
  await expect(search).toHaveValue("QA");
  await expect(search).toBeFocused();
  await expect(button("Plans")).toHaveAttribute("aria-pressed", "true");
  requestChange();
  await push();
  await push();
  await push(1);
  await expect(page.locator(".pbody")).toContainText("Adjustment requested");
  expect(requests).toEqual({ reads: 3, writes: 0 });
  await page.evaluate(() => window.off());
  expect(await page.evaluate(() => typeof window.onUpdate)).toBe("undefined");
});

test("Only an explicit matching click opens the latest request on the correct date and marks it read once", async ({ page }) => {
  const { state, requests, push, requestChange } = await setup(page);
  requestChange();
  await push(state.version, { ...target, date: "2027-01-05" });
  await push(state.version, { ...target, id: target.id + "0" });
  expect(requests.writes).toBe(0);
  await push(state.version, target);
  await expect(page.locator(".bubble")).toContainText("Can I change my snack?");
  const draft = page.locator("textarea[name=msg]");
  await expect(draft).toHaveAccessibleName(/Private message to QA Player.*Jan 4/);
  await push(state.version, target);
  expect(requests.writes).toBe(1);
  expect(state.data.plans[key].pending).toBeFalsy();
  let release;
  requests.wait = new Promise(resolve => { release = resolve; });
  const start = page.waitForRequest("**/api/nutrition**");
  state.data.plans[key].ack = true;
  const pending = push(++state.version);
  await start;
  await draft.fill("Unsaved text");
  release();
  await pending;
  await push();
  await expect(draft).toHaveValue("Unsaved text");
  await expect(page.locator(".nflash")).toContainText("Nutrition has changed");
  await page.getByRole("button", { name: "View plan" }).click();
  await expect(page.locator(".pbody")).toContainText("Received");
  expect(requests.writes).toBe(1);
});

test("Incomplete and behind responses keep the previous snapshot until a complete retry", async ({ page }) => {
  const { state, requests, push, requestChange } = await setup(page);
  requestChange();
  const data = state.data;
  state.data = { plans: data.plans };
  await push(state.version, target);
  expect(requests.writes).toBe(0);
  await expect(page.locator(".nflash")).toContainText("Nutrition is unavailable");
  state.data = data;
  await push(state.version + 1);
  expect(requests.writes).toBe(0);
  await push(++state.version, target);
  await expect(page.locator(".bubble")).toContainText("Can I change my snack?");
  expect(requests.writes).toBe(1);
  await page.getByRole("button", { name: "Meal Planner" }).click();
  await expect(page.locator(".period")).toHaveText("December 2026");
  await expect(page.locator(".days.month [aria-pressed=true]")).toHaveAttribute("data-key", state.today);
});

test("The all-weeks inbox updates in place and clears unread only when the conversation opens", async ({ page }) => {
  const { state, requests, push, requestChange } = await setup(page);
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await page.getByRole("button", { name: "Inbox" }).click();
  await expect(page.locator(".ni-blank")).toContainText("No private messages yet.");
  requestChange();
  await push();
  await expect(page.locator(".ni-list")).toContainText("Can I change my snack?");
  expect(requests.writes).toBe(0);
  await page.locator(".n-thread").click();
  await expect(page.locator("textarea[name=msg]")).toHaveAccessibleName(/Private message to QA Player.*Jan 4/);
  await expect.poll(() => state.data.plans[key].pending).toBe(false);
  await page.getByRole("button", { name: "Inbox" }).click();
  await expect(page.locator(".n-thread")).toContainText("Change requested");
  await page.locator(".n-thread").click();
  await expect(page.locator(".bubble")).toContainText("Can I change my snack?");
  expect(requests.writes).toBe(1);
  await page.getByRole("button", { name: "Meal Planner" }).click();
  await expect(page.locator(".period")).toContainText("Dec 28");
});
