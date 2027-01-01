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

test("A background update waits for Nutrition settings to close without losing focus or a draft", async ({ page }) => {
  const { requests, push, requestChange } = await setup(page);
  await page.getByRole("button", { name: "Settings", exact: true }).click();
  const dialog = page.getByRole("dialog");
  const place = dialog.getByLabel("Breakfast location");
  await place.selectOption("Hotel");
  await place.focus();
  requestChange();
  await push();
  await expect(place).toBeFocused();
  await expect(place).toHaveValue("Hotel");
  expect(requests).toEqual({ reads: 1, writes: 0 });
  page.once("dialog", prompt => prompt.dismiss());
  await page.keyboard.press("Escape");
  await expect(place).toHaveValue("Hotel");
  page.once("dialog", prompt => prompt.accept());
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".ni-count")).toHaveText("1");
  expect(requests).toEqual({ reads: 2, writes: 0 });
});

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
  await expect(page.locator(".n-thread")).toHaveAttribute("aria-expanded", "true");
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
  const row = page.locator(".n-thread");
  await expect(row).toContainText("Can I change my snack?");
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator(".ni-detail")).toHaveCount(0);
  expect(requests.writes).toBe(0);
  await row.click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("textarea[name=msg]")).toHaveAccessibleName(/Private message to QA Player.*Jan 4/);
  await expect.poll(() => state.data.plans[key].pending).toBe(false);
  await page.getByRole("button", { name: "Inbox" }).click();
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await expect(row).toContainText("1 request");
  await expect(page.locator(".ni-detail")).toHaveCount(0);
  await row.click();
  await expect(page.locator(".bubble")).toContainText("Can I change my snack?");
  expect(requests.writes).toBe(1);
  await page.getByRole("button", { name: "Meal Planner" }).click();
  await expect(page.locator(".period")).toContainText("Dec 28");
});

test("Players with the same name and date have independent rows and private replies", async ({ page }) => {
  const { state, requests, push } = await setup(page);
  state.roster[0].name = state.roster[1].name;
  state.roster[0].number = "14";
  state.roster[1].number = "23";
  const question = text => ({ type: "Question", n: week, text });
  state.data.plans[key].chat = [question("Where is lunch?")];
  state.data.plans["other/" + week] = { chat: [question("When is breakfast?")] };
  state.data.plans["archived/" + week] = { chat: [question("Former player")] };
  await push(++state.version);
  await page.getByRole("button", { name: "Inbox" }).click();
  const rows = page.locator(".n-thread");
  await expect(rows).toHaveCount(2);
  await expect(page.locator(".ni-count")).toHaveText("2");
  await expect(page.locator(".ni-inbox")).not.toContainText("Former player");
  const lunch = rows.filter({ hasText: "Where is lunch?" });
  const breakfast = rows.filter({ hasText: "When is breakfast?" });
  await expect(lunch).toContainText("#23");
  await expect(breakfast).toContainText("#14");
  const reply = page.locator(".ni-compose textarea");
  await lunch.click();
  await reply.fill("Lunch at the hotel");
  await breakfast.click();
  await expect(reply).toHaveValue("");
  await expect(page.locator(".ni-detail")).not.toContainText("Berry smoothie");
  await lunch.click();
  await expect(reply).toHaveValue("Lunch at the hotel");
  await expect(page.locator(".ni-menu")).toContainText("Berry smoothie");
  expect(requests.writes).toBe(0);
});

test("A collapsed inbox preserves drafts, highlights the published time and keeps older dates accessible", async ({ page }) => {
  const { state, requests, push } = await setup(page);
  const plan = state.data.plans[key];
  plan.live[0][2][0] = "16:00";
  plan.chat = ["2027-01-05", "2027-01-06", "2027-01-07", "2027-01-08"].map(n =>
    ({ n, type: "Question", text: "Pickup on " + n + "?" }));
  plan.chat.push({ type: "Adjustment", n: week, text: "Snack · 15:30 · Berry smoothie\nCould I move it to 16:00?" });
  plan.pending = true;
  await push(++state.version);
  await page.getByRole("button", { name: "Inbox" }).click();
  const row = page.locator(".n-thread");
  await row.click();
  await expect(page.locator(".ni-current")).toContainText("Already in app · 16:00");
  await expect(page.locator(".ni-match")).toContainText("Berry smoothie");
  await expect(page.locator(".ni-compose [name=answerTo]")).toHaveValue("4");
  const reply = page.locator(".ni-compose textarea");
  await reply.fill("Pickup at four");
  await reply.press("Escape");
  await expect(row).toBeFocused();
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await row.press("Enter");
  await expect(page.locator(".ni-topics summary")).toBeVisible();
  const snack = page.locator('.ni-topics [data-key="2027-01-04"]');
  if (!(await snack.isVisible())) await page.locator(".ni-topics summary").click();
  await snack.click();
  await expect(reply).toHaveValue("Pickup at four");
  await expect(page.locator(".ni-detail")).not.toContainText("Pickup on 2027-01-05?");
  expect(requests.writes).toBe(1);
  expect(state.data.plans[key].resolved).toBeUndefined();
});
