import { expect, test } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";
import contract from "../api/_lib/nutrition-contract.js";
import { weekDays } from "../src/modules/nutrition/nutrition-dates.mjs";
import { dayDraft, newWeek, publicDay } from "../src/modules/nutrition/nutrition-state.mjs";

const roster = [
  { id: "club/77", name: "QA Player", number: "77" },
  { id: "player-2", name: "Test <Player>", number: "12", linked: false },
];
const key = "club/77/2026-12-28";
const today = "2026-12-30";

function populateWeek(data, personal) {
  const lunches = ["Pesto pasta", "Lentil soup", "Lemon chicken", "Beef tacos", "Salmon bowl", "Chicken penne", "Tofu curry"];
  const schedule = () => ({ activity: "", away: false, md: false, game: false, c: -1 });
  weekDays(today).forEach((iso, i) => {
    const day = dayDraft(data, iso, schedule);
    day.c = [0, 2, 3, 1, 0, 3, 0][i];
    day.md = i === 4;
    day.game = i === 5;
    day.m = {
      0: ["07:30", "Club restaurant", "Breakfast buffet", "Oats, eggs, yogurt and fresh fruit", 1],
      1: ["12:15", "Club restaurant", lunches[i], "Seasonal vegetables and a side salad", 1],
      2: ["15:30", "Players’ lounge", "Fruit and yogurt", "Pick up at the counter", i > 2 ? 0 : 1],
      3: ["18:30", "Dining room", "Pasta and vegetables", "Pasta, tomato sauce and roasted vegetables", i === 2 ? 2 : 0],
    };
    day.a = ["Check the menu before leaving for training.", "The team meal is served in the club restaurant."];
    data.d[iso] = day;
    data.p[iso] = publicDay(data, iso, schedule);
  });
  if (personal) {
    const live = newWeek();
    live[2][1] = ["12:45", "Reception", "Personal pickup", "Ask at the front desk", "One box", ""];
    data.plans[key] = { live };
  }
  expect(contract.validDocument(data)).toBe(true);
}

async function setup(page, { populated = false, personal = false } = {}) {
  const { server } = await installSdpAppFixture(page, { role: "admin" });
  const state = {
    data: { d: {}, p: {}, plans: {}, b: null, t: {}, saved: [], foods: [] },
    version: 0, conflict: false, errors: [], writes: 0,
  };
  if (populated) populateWeek(state.data, personal);
  const scope = { ok: true, actorId: server.actor.id, teamId: "22222222-3333-4444-8555-666666666666" };
  await page.route("**/api/nutrition**", async route => {
    const request = route.request();
    if (new URL(request.url()).searchParams.get("view") === "access") return route.fulfill({ json: scope });
    if (request.method() === "POST") {
      state.writes++;
      const { version, data } = request.postDataJSON();
      if (state.conflict || version !== state.version) return route.fulfill({ status: 409, json: { ok: false } });
      if (!contract.validDocument(data) || !contract.validChanges(state.data, data, roster)) {
        state.errors.push(data);
        return route.fulfill({ status: 422, json: { ok: false } });
      }
      state.version++;
      state.data = data;
    }
    return route.fulfill({ json: { ...scope, today, version: state.version, roster, data: state.data } });
  });
  await page.goto("/?workspace=nutrition");
  await waitForStorageHealthApp(page);
  const pane = page.locator("#fs-nutrition-suite");
  await expect(pane).toBeVisible();
  const b = name => pane.getByRole("button", { name, exact: typeof name === "string" });
  const field = name => pane.locator(`[name="${name}"]`);
  const click = async name => {
    await b(name).click();
    await expect(pane).not.toHaveAttribute("aria-busy", "true");
    expect(state.errors).toEqual([]);
  };
  return { state, pane, click, b, field };
}

test("Nutrition settings retain the planner and save only defaults for new meals", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const { pane, state, field, b, click } = await setup(page, { populated: true });
  const before = structuredClone(state.data);
  await click("Next period");
  const selected = pane.locator("button.date[aria-pressed=true]");
  const date = await selected.getAttribute("data-key");
  const dialog = pane.getByRole("dialog", { name: "Nutrition settings" });
  await click("Settings");
  await expect(dialog).toBeVisible();
  await expect(b("Meal defaults")).toHaveAttribute("aria-pressed", "true");
  await expect(b("Save changes")).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("settings.png") });
  await field("defaultTime0").fill("08:30");
  await field("defaultPlace0").selectOption("Hotel");
  await field("defaultPlace1").selectOption("custom");
  await field("customPlace1").fill("Team café");
  await click("Save changes");
  await expect(dialog).toHaveCount(0);
  await expect(b("Settings")).toBeFocused();
  await expect(b("Month")).toHaveAttribute("aria-pressed", "true");
  await expect(selected).toHaveAttribute("data-key", date);
  expect(state.data.d).toEqual(before.d);
  expect(state.data.p).toEqual(before.p);
  expect(state.data.b).toBeNull();
  await click("Settings");
  await expect(field("customPlace1")).toHaveValue("Team café");
  await page.setViewportSize({ width: 375, height: 650 });
  await expect(dialog.locator(".ns-scroll")).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("settings-phone.png") });
  for (const tab of ["Templates", "Education", "Meal defaults"]) {
    await click(tab);
    expect(await dialog.evaluate(el => Math.max(...[el, ...el.querySelectorAll(".ns-scroll, .ns-content")]
      .map(node => node.scrollWidth - node.clientWidth)))).toBeLessThanOrEqual(1);
  }
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await click(/Add meal/);
  await expect(field("time")).toHaveValue("08:30");
  await expect(field("place")).toHaveValue("Hotel");
  await expect(field("title")).toHaveValue("");
  await field("title").fill("Unsent meal");
  await click("Settings");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(field("title")).toHaveValue("Unsent meal");
  expect(state.writes).toBe(1);
});

test("Changing one serving time preserves the standard meal, catering and the underlying draft", async ({ page }) => {
  const { click, state, field } = await setup(page);
  await click("Settings");
  await click("Breakfast");
  await field("defaultMeal0").fill("Oats");
  await field("defaultDetails0").fill("With fruit");
  await field("defaultPlace0").selectOption("Club");
  await field("defaultCount0").fill("30");
  await field("defaultSupplier0").fill("Kitchen");
  await field("defaultDeadline0").fill("14:00");
  await click("Save changes");
  await click(/Add meal/);
  await expect(field("title")).toHaveValue("Oats");
  await field("title").fill("Unsent meal");
  await click("Settings");
  await field("defaultTime0").fill("09:00");
  await click("Save changes");
  await expect(field("title")).toHaveValue("Unsent meal");
  expect(state.data.b).toEqual(["09:00", "Club", "Oats", "With fruit", 0]);
  expect(state.data.serviceDefaults[0]).toEqual({ count: 30, supplier: "Kitchen", deadline: "14:00" });
  expect(state.data.d).toEqual({});
  expect(state.writes).toBe(2);
});

test("Nutrition settings keep edits on conflicts and protect the underlying menu", async ({ page }) => {
  const { pane, state, click, field } = await setup(page);
  await click("Settings");
  await click("Breakfast");
  await field("defaultMeal0").fill("Oats");
  await field("defaultPlace0").selectOption("Club");
  state.conflict = true;
  await click("Save changes");
  await expect(pane.locator("dialog [role=alert]")).toContainText("Another version");
  await expect(field("defaultMeal0")).toHaveValue("Oats");
  page.once("dialog", prompt => prompt.accept());
  await click("Close settings");
  await expect(pane.locator(".nflash")).toContainText("newer version");
  expect(state.data.b).toBeNull();
  expect(state.writes).toBe(1);
});

test("Private profiles and repeated meals require deliberate review, sharing and expiry", async ({ page }) => {
  const { pane, state, click, field } = await setup(page);
  await click("Player Plans");
  await click("Profile");
  await field("allergy").fill("Example restriction");
  await field("notes").fill("Private profile text");
  await click("Save profile");
  await expect(pane.locator(".error")).toContainText("source");
  await field("source").fill("Private conversation");
  await field("verified").check();
  await click("Save profile");
  expect(state.data.plans).toEqual({});
  expect(state.data.profiles[roster[0].id].source).toBe("Private conversation");
  await click("Create plan");
  await field("to").fill("2027-01-17");
  await click("Create draft");
  await click("Add meal");
  await field("ptitle").fill("Special pickup");
  await field("pplace").fill("Kitchen");
  await expect(field("repeat")).not.toBeChecked();
  await field("repeat").check();
  await click("Save to draft");
  const last = "club/77/2027-01-11";
  expect(state.data.plans[last].draft[2][0][2]).toBe("Special pickup");
  await click("Review & share");
  expect(state.data.plans[last].live).toBeUndefined();
  await click("Share with QA Player");
  await expect(pane.locator(".error")).toContainText("profile");
  await field("reviewed").check();
  await click("Share with QA Player");
  expect(state.data.plans[last].live[2][0][2]).toBe("Special pickup");
  await click("Published view");
  await expect(pane.locator(".phone")).not.toContainText("Example restriction");
  await expect(pane.locator(".phone")).not.toContainText("Private profile text");
  await click("Back to plans");
  await click("Edit plan dates");
  await field("to").fill("2027-01-10");
  await click("Review dates");
  await click("Save dates to draft");
  expect(state.data.plans[last].live).toBeTruthy();
  await click("Review & share");
  await expect(pane.locator(".review-week")).toContainText(["Dec 28", "Jan 4", "Return to club menu"]);
  await field("reviewed").check();
  await click("Share with QA Player");
  expect(state.data.plans[last]).toBeUndefined();
  await click("End plan");
  await click("End plan");
  expect(state.data.plans).toEqual({});
});

test("Nutrition staff calendar separates ordering and sharing, reviews edits and preserves saved menus", async ({ page }) => {
  const { pane, state, click, field, b } = await setup(page);
  await expect(pane.locator(".menurow")).toHaveCount(0);
  await expect(b("Month")).toHaveAttribute("aria-pressed", "true");
  await expect(pane.locator(".period")).toHaveText("December 2026");
  await click("Next period");
  await expect(pane.locator(".period")).toHaveText("January 2027");
  await click("Today");
  await click("Week");
  await expect(pane.locator(".date")).toHaveCount(7);
  await click("Month");
  await click(/Add meal/);
  await field("title").fill("Test <eggs>");
  await field("place").fill("Kitchen");
  await field("regular").check();
  await click("Save meal");
  await click("Breakfast · To order");
  expect(state.data.d[today].m[0][4]).toBe(0);
  await field("caSupplier").fill("Club kitchen");
  await field("caCount").fill("30");
  await click("Mark ordered");
  await click("Undo");
  expect(state.data.d[today].m[0][4]).toBe(0);
  await click("Breakfast · To order");
  expect(state.data.p).toEqual({});
  await click("Settings");
  await click("Education");
  await field("shortText").fill("Team education");
  await click("Save message");
  await click("Review day in calendar");
  await click("Green");
  await field("one").fill("Check pickup time");
  await field("long").fill("Collect your meal at the club");
  await click("Save day");
  await click(/Learn more/);
  await expect(pane.locator(".long")).toBeVisible();
  await click("Preview");
  await expect(pane.locator(".phone")).toContainText("Test <eggs>");
  await click("Share day");
  expect(state.data.p[today]).toBeUndefined();
  await click("Share selected");
  expect(state.data.p["2026-12-30"].m[0]).toEqual(["07:30", "Kitchen", "Test <eggs>", ""]);
  await click("Edit Breakfast");
  await field("title").fill("New breakfast");
  await click("Save meal");
  await click("Breakfast · Review order");
  await click("Mark ordered");
  expect(state.data.p["2026-12-30"].m[0][2]).toBe("Test <eggs>");
  await click("Copy & repeat");
  await click("Single meal");
  await field("to").fill("2026-12-31");
  await click("Preview copies");
  await click("Add to drafts");
  expect(state.data.d["2026-12-30"].m[0][2]).toBe("New breakfast");
  expect(state.data.d["2026-12-31"].m[0][4]).toBe(0);
  await click("Import menu");
  await field("menuTable").fill("Date | Lunch\n2026-12-31 | Pasta\n2026-12-31 | Duplicate\n2027-01-01 | Soup");
  await field("menuPlace").fill("Club");
  await click("Preview import");
  await click("Add to drafts");
  expect(state.data.d["2026-12-31"].m[1][2]).toBe("Pasta");
  await click("Share changes");
  await field("publish2026-12-30").uncheck();
  await click("Share selected");
  expect(state.data.p["2026-12-30"].m[0][2]).toBe("Test <eggs>");
  expect(state.data.p["2027-01-01"].m[1][2]).toBe("Soup");
  await click("Settings");
  await click("Templates");
  await click("Club meals");
  await click(/New meal template/);
  await field("foodTitle").fill("Club meal");
  await field("foodPlace").fill("Hotel");
  await click("Save meal template");
  await click(/Use meal/);
  await click("Add to calendar");
  await expect(pane.locator(".error")).toContainText("already exists");
  await field("target").fill("2027-01-02");
  await click("Add to calendar");
  await expect(b("Edit Lunch")).toBeVisible();
});

async function inspectCalendar(page, pane, width, mode) {
  const metrics = pane.locator(".n-metrics");
  await expect(metrics.locator(".n-scope")).toHaveCount(0);
  await expect(metrics.getByRole("button")).toHaveCount(3);
  await expect(pane.locator(".headbar .period")).toBeVisible();
  const boxes = await metrics.getByRole("button").evaluateAll(buttons => buttons.map(b => {
    const { top, right } = b.getBoundingClientRect();
    return { top, right };
  }));
  const bar = await metrics.boundingBox();
  expect(boxes[2].right).toBeCloseTo(bar.x + bar.width, 0);
  expect(Math.abs(boxes[0].top - boxes[2].top)).toBeLessThan(1);
  const heading = page.locator("#nutritionWorkspace .workspace-top-card h1");
  await expect(heading).toBeVisible();
  await expect(heading).toHaveText("Nutrition");
  await expect(pane.locator(".days." + mode + " button.date")).toHaveCount(mode === "week" ? 7 : 31);
  await expect(pane.locator('button.date[aria-current="date"]')).toHaveAttribute("data-key", today);
  await expect(pane.locator('button.date[aria-pressed="true"]')).toHaveAttribute("data-key", today);
  await expect(pane.locator(".daytitle")).toContainText("Dec 30");
  await expect(pane.locator(".menurow")).toHaveCount(4);
  await expect(pane.locator("aside")).toContainText("Lemon chicken");
  if (mode === "week") {
    const columns = pane.locator(".calendar .columns");
    if (width === 390) await expect(columns).toBeHidden();
    else {
      await expect(columns).toBeVisible();
      await expect(pane.locator(".days.week .service")).toHaveCount(28);
    }
  }
  await page.evaluate(() => document.fonts.ready);
  await expect.poll(() => pane.evaluate(root => {
    const page = document.documentElement;
    return Math.max(page.scrollWidth - page.clientWidth, root.scrollWidth - root.clientWidth,
      root.getBoundingClientRect().right - page.clientWidth);
  })).toBeLessThanOrEqual(1);
}

for (const width of [1440, 1024, 390]) {
  test("Nutrition staff populated week and month stay usable at " + width + "px", async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 });
    const { pane, state, click, b, field } = await setup(page, { populated: true, personal: true });
    await expect(b("Month")).toHaveAttribute("aria-pressed", "true");
    await inspectCalendar(page, pane, width, "month");
    await click("Week");
    await expect(b("Week")).toHaveAttribute("aria-pressed", "true");
    await inspectCalendar(page, pane, width, "week");
    const selectDay = iso => pane.locator('button.date[data-key="' + iso + '"]');
    await selectDay("2027-01-01").click();
    await expect(selectDay("2027-01-01")).toHaveAttribute("aria-pressed", "true");
    await expect(selectDay(today)).toHaveAttribute("aria-current", "date");
    await expect(pane.locator(".daytitle")).toContainText("Jan 1");
    await expect(pane.locator("aside")).toContainText("Salmon bowl");
    if (width > 620) {
      await click("Edit lunch · Dec 30 · Lemon chicken · 12:15");
      await expect(field("title")).toHaveValue("Lemon chicken");
      await expect(field("title")).toBeFocused();
      await click("Cancel");
    }
    await selectDay(today).click();
    await click("Preview");
    await expect(pane.locator(".phone")).toContainText("Lemon chicken");
    await expect(pane.locator(".phone")).not.toContainText("Personal pickup");
    await click("Back to planner");
    await click("Edit Lunch");
    await expect(field("title")).toHaveValue("Lemon chicken");
    await field("title").fill("Edited lunch");
    await click("Save meal");
    await expect(pane.locator("aside")).toContainText("Edited lunch");
    expect(state.data.p[today].m[1][2]).toBe("Lemon chicken");
    expect(state.data.plans[key].live[2][1][2]).toBe("Personal pickup");
    await click("Player Plans");
    const heading = page.locator("#nutritionWorkspace .workspace-top-card h1");
    await expect(heading).toHaveText("Nutrition");
    await click("Choose player, QA Player");
    const search = pane.getByRole("searchbox", { name: "Find a player" });
    await search.fill("77");
    await expect(pane.locator(".person:visible")).toHaveCount(1);
    await expect(pane.locator(".person:visible")).toContainText("QA Player");
    await search.fill("nonexistent");
    await expect(pane.locator(".no-match")).toBeVisible();
    await search.clear();
    await expect(pane.locator(".person:visible")).toHaveCount(2);
    await click("Meal Planner");
    await expect(heading).toBeVisible();
    await expect(heading).toHaveText("Nutrition");
    await expect(pane.locator("aside")).toContainText("Edited lunch");
  });
}

test("Nutrition staff shares optional private weeks and preserves changes and feedback on plan end", async ({ page }) => {
  const { pane, state, click, field } = await setup(page);
  await click(/Add meal/);
  await field("kind").selectOption("1");
  await field("title").fill("Team main");
  await field("place").fill("Buffet");
  await click("Save meal");
  await click("Share day");
  await click("Share selected");
  await click("Player Plans");
  expect(state.data.plans).toEqual({});
  await click(/Create plan/);
  await click("Create draft");
  await click("Adapt");
  await field("ptitle").fill("Private meal");
  await field("pnote").fill("For one player only");
  await click("Save to draft");
  await click("Save as template");
  await field("tplName").fill("Custom week");
  await click("Save template");
  expect(state.data.saved[0].week[2][1][3]).toBe("");
  await click("Preview");
  await click("Day");
  await expect(pane.locator(".phone")).toContainText("For one player only");
  await click(/Review & share with/);
  expect(state.data.plans[key].live).toBeUndefined();
  await click("Share with QA Player");
  expect(state.data.plans[key].live[2][1][2]).toBe("Private meal");
  await click("Choose player, QA Player");
  await click(/Test <Player>/);
  await expect(pane.locator(".pbody")).toContainText("No linked FS Player account");
  await expect(pane.locator(".pbody")).not.toContainText("Private meal");
  await expect(pane.locator(".pbody")).toContainText("Team main");
  await click("Meal Planner");
  await click("Edit Lunch");
  await field("time").fill("14:00");
  await click("Save meal");
  await click("Share day");
  expect(state.data.plans[key].alerts).toBeUndefined();
  await click("Share selected");
  expect(state.data.plans[key].alerts).toEqual(["2026-12-30"]);
  await click(/Review player updates/);
  await click("Review");
  await click("Keep personal entries");
  Object.assign(state.data.plans[key], { pending: true, ack: true, chat: [{ type: "Question", text: "Where?", n: "2027-01-01" }] });
  state.version++;
  await click("Refresh");
  await click("Conversation");
  await field("msg").fill("Lobby");
  await click("Send reply");
  expect(state.data.plans[key].chat.at(-1).n).toBe("2027-01-01");
  await click("Back to plan");
  await click("End plan");
  await click("End plan");
  expect(state.data.plans[key].live).toBeUndefined();
  expect(state.data.plans[key].chat.map(m => m.text)).toEqual(["Where?", "Lobby"]);
  await expect(pane.locator(".pbody")).toContainText("Team main");
  await click("Settings");
  await click("Templates");
  await pane.locator(".librarycards section").filter({ hasText: "Custom week" }).getByRole("button").click();
  await field("recipient").selectOption("player-2");
  await click("Review in Player Plans");
  await click("Create draft");
  expect(state.data.plans["player-2/2026-12-28"].draft[2][1][3]).toBe("");
  await page.setViewportSize({ width: 390, height: 850 });
  await expect.poll(() => pane.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
});

test("A receipt during an edit keeps both the player receipt and private unsent meal", async ({ page }) => {
  const { click, state, field } = await setup(page, { populated: true, personal: true });
  await click("Player Plans");
  await click(/Edit personal Lunch for Wednesday/);
  await field("ptitle").fill("Updated meal");
  state.version++;
  state.data.plans[key].ack = true;
  await click("Save to draft");
  expect(state.data.plans[key].live[2][1][2]).toBe("Personal pickup");
  expect(state.data.plans[key].draft[2][1][2]).toBe("Updated meal");
  expect(state.data.plans[key].ack).toBe(true);
  expect(state.writes).toBe(2);
});

test("Due profiles stay visible in both staff queues on a phone", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { pane, click, field } = await setup(page, { populated: true, personal: true });
  await click("Player Plans");
  await click("Profile");
  await field("review").fill(today);
  await click("Save profile");
  await click("Choose player, QA Player");
  await click("Follow up 1");
  await expect(pane.locator(".person:visible")).toHaveCount(1);
  await expect(pane.locator(".person:visible")).toContainText("Review due");
  await click("Meal Planner");
  await click("Needs review · 2");
  await expect(pane.locator(".n-queue")).toContainText("Profile review due");
});

test("Resolving one adjustment never closes a second request after an unrelated reply", async ({ page }) => {
  const { pane, state, click, field } = await setup(page, { populated: true, personal: true });
  state.data.plans[key].chat = [
    { n: today, type: "Adjustment", text: "Change lunch" },
    { n: "2026-12-31", type: "Adjustment", text: "Change snack" },
    { n: today, type: "Question", text: "Where is breakfast?" },
  ];
  state.data.plans[key].pending = true;
  state.version++;
  await click("Refresh");
  await click("Inbox");
  await click(/QA Player/);
  const detail = pane.locator(".ni-detail");
  const summary = pane.locator(".ni-title h3 + *");
  const inbox = pane.getByRole("button", { name: "Inbox", exact: true });
  const badge = inbox.locator(".ni-count");
  await expect(summary).toHaveText("(3 outstanding requests)");
  await expect(badge).toHaveText("3");
  await expect(detail.locator(".ni-topics [data-act=threadDate]")).toHaveCount(2);
  await expect(detail.locator(".ni-history")).not.toContainText("Change snack");
  await field("msg").fill("Breakfast at the club");
  await click("Send reply");
  await expect(pane.locator(".n-thread")).toContainText("2 requests");
  await expect(summary).toHaveText("(2 outstanding requests)");
  await expect(badge).toHaveText("2");
  await expect(inbox).toHaveAccessibleDescription("2 outstanding requests across all weeks");
  await click("Mark resolved");
  await expect(summary).toHaveText("(1 outstanding request)");
  await expect(badge).toHaveText("1");
  await expect(inbox).toHaveAccessibleDescription("1 outstanding request across all weeks");
  await expect(pane.locator(".n-thread")).toContainText("1 request");
  expect(state.data.plans[key].resolved).toEqual([0]);
  await detail.locator('.ni-topics [data-act=threadDate][data-key="2026-12-31"]').click();
  await expect(detail.locator(".ni-history")).not.toContainText("Change lunch");
  await expect(detail.locator(".bubble")).toContainText("Change snack");
  await expect(detail.locator(".ni-menu")).toContainText("Beef tacos");
  await click("Mark resolved");
  await expect(badge).toHaveCount(0);
  await expect(inbox).toHaveAccessibleDescription("No outstanding requests across all weeks");
  await expect(summary).toHaveText("(No outstanding requests)");
  expect(state.data.plans[key].resolved).toEqual([0, 1]);
  await click("Reopen");
  await expect(summary).toHaveText("(1 outstanding request)");
  await expect(badge).toHaveText("1");
  expect(state.data.plans[key].resolved).toEqual([0]);
  expect(state.data.plans[key].chat).toHaveLength(4);
});

test("The outstanding count filters players, dates and messages without losing the reply draft", async ({ page }) => {
  const { pane, state, click, field } = await setup(page, { populated: true, personal: true });
  Object.assign(state.data.plans[key], { chat: [
    { n: "2026-12-29", type: "Adjustment", text: "Earlier request" },
    { n: today, type: "Adjustment", text: "Already resolved" },
    { n: today, type: "Question", text: "When is lunch?" },
  ], resolved: [0, 1] });
  state.data.plans["player-2/2026-12-28"] = { chat: [
    { n: today, type: "Question", text: "Where is lunch?" },
    { n: today, type: "Reply", text: "Club", replyTo: 0 },
  ] };
  state.version++;
  await click("Refresh");
  await click("Inbox");
  const toggle = pane.getByRole("button", { name: "(1 outstanding request)", exact: true });
  const rows = pane.locator(".n-thread");
  await expect(rows).toHaveCount(2);
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.press("Enter");
  await expect(toggle).toBeFocused();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await expect(rows).toHaveCount(1);
  await click(/QA Player/);
  await expect(pane.locator(".ni-topics")).toHaveCount(0);
  await expect(pane.locator(".bubble")).toHaveCount(1);
  await expect(pane.locator(".bubble")).toContainText("When is lunch?");
  await field("msg").fill("At 12:15");
  await toggle.click();
  await expect(rows).toHaveCount(2);
  await expect(pane.locator(".ni-topics button")).toHaveCount(2);
  await expect(pane.locator(".ni-history")).toContainText("Already resolved");
  await page.setViewportSize({ width: 320, height: 824 });
  await toggle.click();
  await expect(field("msg")).toHaveValue("At 12:15");
  expect(await pane.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(state.writes).toBe(0);
  await click("Send reply");
  expect(state.data.plans[key].chat.at(-1).replyTo).toBe(2);
  await expect(rows).toHaveCount(0);
  await expect(pane.locator(".ni-clear")).toHaveText("(No outstanding requests)");
  await click("Show all conversations");
  await expect(rows).toHaveCount(2);
});

test("Nutrition conflicts keep unsaved form fields without silently replacing another save", async ({ page }) => {
  const { state, pane, click, field, b } = await setup(page);
  await click(/Add meal/);
  await field("title").fill("Changed");
  await field("place").fill("Restaurant");
  state.conflict = true;
  await click("Save meal");
  await expect(field("title")).toHaveValue("Changed");
  await expect(b("Save meal")).toBeDisabled();
  await expect(pane.locator(".nflash")).toContainText("refresh Nutrition");
  expect(state.writes).toBe(1);
  page.once("dialog", dialog => dialog.accept());
  state.conflict = false;
  await click("Refresh");
  await expect(pane.locator(".menurow")).toHaveCount(0);
});

test("A staff member can create and reuse a private day before sharing any player plans", async ({ page }) => {
  const { click, state, pane, field } = await setup(page);
  await click("Settings");
  await click("Templates");
  await expect(pane.locator(".librarycards section")).toHaveCount(0);
  await click(/Open Player Plans/);
  await click(/Create plan/);
  await click("Create draft");
  await click(/Add meal/);
  await field("personalSlot").selectOption("3");
  await field("ptitle").fill("Collection box");
  await field("pplace").fill("Reception");
  await field("pnote").fill("This stays private");
  await click("Save to draft");
  await click("Save as template");
  await field("tplName").fill("Travel");
  await click("Save template");
  await click("Settings");
  await click("Templates");
  await pane.getByRole("dialog").getByRole("button", { name: "Use template" }).click();
  await field("recipient").selectOption("player-2");
  await click("Review in Player Plans");
  await field("sourceDay").selectOption("2");
  await field("targetDay").selectOption("2027-01-02");
  await click("Create draft");
  const recipient = state.data.plans["player-2/2026-12-28"];
  expect(recipient.draft[5][3]).toEqual(["18:30", "Reception", "Collection box", "", "", ""]);
  expect(recipient.draft[2]).toEqual({});
  expect(recipient.live).toBeUndefined();
  expect(state.data.plans[key].live).toBeUndefined();
  expect(state.data.p).toEqual({});
  await click("Use template");
  await field("sourceDay").selectOption("2");
  await click("Add to draft");
  await expect(pane.locator(".error")).toContainText("No new slots");
  await click("Cancel");
  await click("Discard draft");
  await click("Discard draft");
  expect(state.data.plans["player-2/2026-12-28"]).toBeUndefined();
  expect(state.data.plans[key].draft[2][3][3]).toBe("This stays private");
});

test("Plan all four meals in one draft and compare the team menu before sharing", async ({ page }) => {
  const { pane, state, field, click, b } = await setup(page);
  await click("Plan day");
  await field("defaultVenue").fill("Club");
  for (const [slot, title] of ["Porridge", "Grain bowl", "Banana", "Tacos"].entries()) {
    await field("dish" + slot).fill(title);
  }
  await field("venue3").fill("Hotel");
  await click("Save draft");
  expect(state.writes).toBe(1);
  expect(state.data.p).toEqual({});
  expect(state.data.d[today].m[1][1]).toBe("Club");
  expect(state.data.d[today].m[3][1]).toBe("Hotel");
  await click("Share day");
  await click("Share selected");
  await click("Lunch · To order");
  await field("caSupplier").fill("Club kitchen");
  await field("caCount").fill("30");
  await click("Mark ordered");
  await click("Edit day");
  await field("at1").fill("14:00");
  await click("Save draft");
  expect(state.data.d[today].m[1][4]).toBe(2);
  await click("Preview");
  await expect(pane.locator(".phone")).toContainText("14:00");
  await click("Players see now");
  await expect(pane.locator(".phone")).toContainText("12:15");
  await expect(pane.locator(".phone")).not.toContainText("14:00");
  await expect(b("Share day")).toHaveCount(0);
  await click("Draft");
  await click("Back to planner");
  await click("Week");
  await click(/of 4 ordered/);
  await expect(pane.locator(".order-list")).toContainText("Grain bowl");
  await click("Back");
  await click("Share changes");
  await expect(pane.locator(".publish-choice")).toContainText("14:00");
  expect(state.data.p[today].m[1][0]).toBe("12:15");
  await click("Share selected");
  expect(state.data.p[today].m[1][0]).toBe("14:00");
});

test("A removed ordered meal stays visible to players pending deliberate unpublish", async ({ page }) => {
  const { pane, field, state, click } = await setup(page);
  await click(/Add meal/);
  await field("title").fill("Toast");
  await field("place").fill("Club");
  await click("Save meal");
  await click("Share day");
  await click("Share selected");
  await click("Breakfast · To order");
  await field("caSupplier").fill("Club kitchen");
  await field("caCount").fill("30");
  await click("Mark ordered");
  await click("Edit Breakfast");
  await click("Remove");
  await click("Remove meal");
  await expect(pane.locator(".error")).toContainText("caterer");
  expect(state.data.d[today].m[0][4]).toBe(1);
  await field("catering").check();
  await click("Remove meal");
  expect(state.data.p[today].m[0][2]).toBe("Toast");
  await expect(pane.locator("aside")).toContainText("Players still see");
  await click("Week");
  await click("Review removals");
  await expect(pane.locator("aside")).toContainText("Still visible to players");
  await click("Dec 30");
  await click("Unpublish day");
  await click("Unpublish");
  expect(state.data.p).toEqual({});
});

test("A personal slot opens directly from the week and plan impact is shown before publishing", async ({ page }) => {
  const { pane, state, field, click } = await setup(page, { populated: true, personal: true });
  await click("Edit Lunch");
  await field("place").fill("Team hotel");
  await click("Save meal");
  await expect(pane.locator("aside")).toContainText("1 personal plan");
  expect(state.data.plans[key].alerts).toBeUndefined();
  await click("Player Plans");
  await click("Choose player, QA Player");
  await click("Plans");
  await expect(pane.locator(".person:visible")).toHaveCount(1);
  await pane.locator('[data-act="openPersonal"][data-key="2026-12-30/1"]').click();
  await expect(field("ptitle")).toHaveValue("Personal pickup");
  await click("Cancel");
  expect(state.writes).toBe(1);
  await click("Next week");
  await click("Copy week");
  await click("Use previous week");
  const next = state.data.plans["club/77/2027-01-04"];
  expect(next.draft[2][1]).toEqual(["12:45", "Reception", "Personal pickup", "", "One box", ""]);
  expect(next.live).toBeUndefined();
  expect(state.data.plans[key].live[2][1][3]).toBe("Ask at the front desk");
});

test("Importing and ordering meals leaves the player menu untouched until sharing", async ({ page }) => {
  const { pane, state, click, field } = await setup(page);
  await click("Import menu");
  await field("menuTable").fill("Date | Breakfast | Lunch | Snack | Dinner\n2026-12-30 | Porridge | Bean bowl | Banana | Pasta");
  await field("menuPlace").fill("Club");
  await click("Preview import");
  await expect(pane).toContainText("Bean bowl");
  expect(state.writes).toBe(0);
  await click("Add to drafts");
  expect(Object.keys(state.data.d[today].m)).toHaveLength(4);
  await click("Breakfast catering");
  await field("caSupplier").fill("Fixture catering");
  await field("caCount").fill("32");
  await field("caDate").fill("2026-12-29");
  await field("caTime").fill("14:30");
  await click("Mark ordered");
  expect(state.data.catering[today][0]).toEqual({
    supplier: "Fixture catering", count: 32, deadlineDate: "2026-12-29", deadline: "14:30",
  });
  expect(state.data.d[today].m[0][4]).toBe(1);
  expect(state.data.p).toEqual({});
  await click("Back");
  await click("Share day");
  await click("Share selected");
  expect(state.data.p[today].m[0]).toEqual(["07:30", "Club", "Porridge", ""]);
  expect(JSON.stringify(state.data.p)).not.toContain("Fixture catering");
});

test("Staff can answer a club meal question without creating a player plan", async ({ page }) => {
  const { click, state, pane, field } = await setup(page);
  state.data.plans[key] = { pending: true, chat: [{ type: "Question", n: today, text: "When is lunch?" }] };
  state.version++;
  await click("Refresh");
  await click("Inbox");
  await click(/QA Player/);
  await expect(pane.locator(".bubble")).toContainText("When is lunch?");
  await expect(pane.locator(".ni-clear")).toHaveCount(0);
  await field("msg").fill("At 12:15");
  await click("Send reply");
  const clear = pane.locator(".ni-heading h3 + .ni-clear");
  await expect(clear).toHaveText("(No outstanding requests)");
  await expect(pane.locator(".ni-list > .ni-clear")).toHaveCount(0);
  const title = await pane.locator(".ni-heading h3").boundingBox();
  const status = await clear.boundingBox();
  expect(status.x).toBeGreaterThan(title.x + title.width);
  expect(status.y).toBeLessThan(title.y + title.height);
  await page.setViewportSize({ width: 320, height: 824 });
  await expect(clear).toBeVisible();
  expect(await pane.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  expect(state.data.plans[key].chat.at(-1)).toEqual({ type: "Reply", n: today, text: "At 12:15", replyTo: 0 });
  expect(state.data.plans[key].live).toBeUndefined();
  expect(state.data.plans[key].draft).toBeUndefined();
});

test("Individual questions, a declined request and explicit resolution when publishing a changed meal", async ({ page }) => {
  const { state, pane, field, click } = await setup(page, { populated: true, personal: true });
  state.data.plans[key].chat = [
    { type: "Question", n: today, text: "Where is breakfast?" },
    { type: "Question", n: today, text: "Where is lunch?" },
    { type: "Adjustment", n: today, text: "Lunch · 12:45 · Personal pickup\nCan we move to 13:00?" },
    { type: "Adjustment", n: today, text: "Later dinner?" },
  ];
  state.version++;
  await click("Refresh");
  await click("Inbox");
  await click(/QA Player/);
  await expect(pane.locator(".ni-history .bubble")).toHaveCount(4);
  const action = (text, name) => pane.locator(".bubble").filter({ hasText: text }).getByRole("button", { name, exact: true }).click();
  await action("Where is lunch", "Reply");
  await expect(field("answerTo")).toHaveValue("1");
  await action("Where is breakfast", "Reply");
  await expect(pane.locator('.ni-history [data-act=answer][aria-pressed=true]')).toHaveAttribute("data-key", "0");
  await expect(pane.locator(".ni-compose .ni-reply-target")).toHaveCount(0);
  await expect(pane.locator(".ni-compose")).not.toContainText("Replying to");
  await field("msg").fill("In the clubhouse");
  await click("Send reply");
  await expect(pane.locator(".ni-count")).toHaveText("3");
  expect(state.data.plans[key].chat.at(-1).replyTo).toBe(0);
  await action("Later dinner", "Decline");
  await expect(pane.locator(".ni-compose .ni-reply-target")).toContainText("Declining · Later dinner?");
  await field("msg").fill("Kitchen closes at 7.");
  await click("Decline & send");
  expect(state.data.plans[key].chat.at(-1)).toMatchObject({ declined: true, replyTo: 3 });
  await expect(pane.locator(".ni-count")).toHaveText("2");
  await action("Can we move", "Change meal");
  await field("ptime").fill("13:00");
  await click("Save to draft");
  await expect(pane.locator(".ni-menu")).toContainText("12:45");
  await click("Review & share");
  const finish = pane.locator(".ni-resolve input");
  await expect(finish).not.toBeChecked();
  await finish.check();
  await click("Share with QA Player");
  expect(state.data.plans[key].resolved).toEqual([3, 2]);
  expect(state.data.plans[key].live[2][1][0]).toBe("13:00");
  await expect(pane.locator(".n-thread")).toHaveAttribute("aria-expanded", "true");
  await expect(pane.locator(".ni-inbox .ni-menu")).toContainText("13:00");
  await expect(pane.locator(".ni-history")).toContainText("Where is lunch?");
  await expect(pane.locator(".ni-count")).toHaveText("1");
});

test("One expandable row per player keeps drafts, meals and read receipts scoped across weeks", async ({ page }) => {
  const { state, pane, field, click, b } = await setup(page, { populated: true, personal: true });
  const other = "player-2/2026-12-28";
  const previous = "club/77/2026-12-21";
  const request = { type: "Adjustment", n: today, text: "Lunch · 12:45 · Personal pickup\nCan I collect lunch at the front desk?" };
  Object.assign(state.data.plans[key], { pending: true, chat: [request] });
  state.data.plans[other] = { pending: true, chat: [{ type: "Question", n: "2026-12-29", text: "Where is the team snack?" }] };
  state.data.plans[previous] = { pending: true, chat: [{ type: "Question", n: "2026-12-24", text: "Previous week?" }] };
  state.version++;
  await click("Refresh");
  const count = pane.locator(".ni-count");
  await expect(count).toHaveText("3");
  await expect(pane.locator(".ntabs")).not.toContainText("Messages");
  await click("Inbox");
  const rows = pane.locator(".ni-inbox .n-thread");
  const first = rows.filter({ hasText: "QA Player" });
  const second = rows.filter({ hasText: "Test <Player>" });
  const detail = pane.locator(".ni-detail");
  const topic = date => detail.locator('.ni-topics [data-act=threadDate][data-key="' + date + '"]');
  await expect(rows).toHaveCount(2);
  await expect(pane.locator(".ni-heading h3 + button")).toHaveText("(3 outstanding requests)");
  await expect(first).toHaveAttribute("aria-expanded", "false");
  await expect(second).toHaveAttribute("aria-expanded", "false");
  await expect(detail).toHaveCount(0);
  await expect(pane.locator(".ni-compose, .ni-menu")).toHaveCount(0);
  expect(state.writes).toBe(0);
  const badge = await first.locator(".ni-avatar").boundingBox();
  expect(badge.width).toBe(badge.height);
  await first.press("Enter");
  await expect.poll(() => state.data.plans[key].pending).toBe(false);
  expect(state.data.plans[previous].pending).toBe(true);
  expect(state.data.plans[other].pending).toBe(true);
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await expect(detail).toHaveCount(1);
  await expect(topic(today)).toHaveAttribute("aria-pressed", "true");
  await expect(detail.locator(".ni-history")).not.toContainText("Previous week?");
  await expect(pane.locator(".ni-menu")).toContainText("Personal pickup");
  await expect(pane.locator(".ni-menu")).not.toContainText("Lemon chicken");
  await expect(b("Send reply")).toBeDisabled();
  await field("msg").fill("Yes, at reception.");
  for (const width of [1440, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 824 });
    await expect(field("msg")).toBeVisible();
    expect(await pane.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  }
  const visibleMeals = detail.locator(".ni-meal:visible");
  await expect(visibleMeals).toHaveCount(1);
  await expect(visibleMeals).toContainText("Personal pickup");
  await click(/Show all meals/i);
  await expect(visibleMeals).toHaveCount(4);
  await topic("2026-12-24").click();
  await expect.poll(() => state.data.plans[previous].pending).toBe(false);
  await expect(topic("2026-12-24")).toHaveAttribute("aria-pressed", "true");
  await expect(detail.locator(".ni-history")).toContainText("Previous week?");
  await expect(detail.locator(".ni-menu .ni-meal")).toHaveCount(0);
  await expect(field("msg")).toHaveValue("");
  await field("msg").fill("Reply for last week");
  await topic(today).click();
  await expect(topic(today)).toHaveAttribute("aria-pressed", "true");
  await expect(field("msg")).toHaveValue("Yes, at reception.");
  await first.click();
  await expect(first).toHaveAttribute("aria-expanded", "false");
  await expect(detail).toHaveCount(0);
  await first.click();
  await expect(field("msg")).toHaveValue("Yes, at reception.");
  expect(state.writes).toBe(2);
  await second.click();
  await expect.poll(() => state.data.plans[other].pending).toBe(false);
  await expect(first).toHaveAttribute("aria-expanded", "false");
  await expect(second).toHaveAttribute("aria-expanded", "true");
  await expect(detail).toHaveCount(1);
  await expect(detail).not.toContainText("Personal pickup");
  await expect(detail.locator(".ni-history")).toContainText("Where is the team snack?");
  await expect(field("msg")).toHaveValue("");
  await expect(field("msg")).toHaveAccessibleName(/Test <Player>.*Dec 29/);
  await first.click();
  await expect(topic(today)).toHaveAttribute("aria-pressed", "true");
  expect(state.writes).toBe(3);
  await expect(field("msg")).toHaveValue("Yes, at reception.");
  await click("Edit Lunch, Personal pickup");
  await expect(field("ptitle")).toHaveValue("Personal pickup");
  await click("Cancel");
  await expect(pane.locator(".ni-inbox .ni-menu")).toContainText("Reception");
  await expect(field("msg")).toHaveValue("Yes, at reception.");
  await click("Send reply");
  await expect(field("msg")).toHaveValue("");
  await expect(count).toHaveText("3");
  await click("Mark resolved");
  await expect(count).toHaveText("2");
  expect(state.data.plans[key].chat.at(-1)).toEqual({ type: "Reply", n: today, text: "Yes, at reception.", replyTo: 0 });
  expect(state.data.plans[previous].chat).toHaveLength(1);
  expect(state.data.plans[other].chat).toHaveLength(1);
  await topic("2026-12-24").click();
  await expect(field("msg")).toHaveValue("Reply for last week");
  await click("Send reply");
  expect(state.data.plans[previous].chat.at(-1)).toMatchObject({ text: "Reply for last week", n: "2026-12-24", replyTo: 0 });
  await expect(count).toHaveText("1");
  await topic(today).click();
  await click("Reopen");
  await expect(count).toHaveText("2");
});
