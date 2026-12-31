import { test, expect } from "@playwright/test";

const monday = "2026-12-28";
const today = "2026-12-30";
const meal = (type, title, overrides = {}) => ({
  type, title, place: "Club restaurant", time: "12:15", personal: false, ...overrides,
});
const day = { date: today, color: "yellow", activity: "Training · 10:30", why: "A note from your team.",
  learnMore: "Check the bus departure on your schedule.",
  meals: [meal("Breakfast", "Breakfast buffet", { time: "07:30" }), meal("Lunch", "Lemon chicken")] };
const privateMeal = meal("Snack", "Fruit and yogurt", {
  time: "15:30", personal: true, details: "Collect at the desk.", portion: "One pot", alternative: "Fresh fruit",
});

function fixture(personal) {
  return {
    ok: true, week: monday, awayDate: "2027-01-02",
    days: [
      { ...day, meals: personal ? [...day.meals, privateMeal] : day.meals },
      { date: "2026-12-31", mdMinusOne: true, meals: [meal("Lunch", "Rice bowl")] },
      { date: "2027-01-02", activity: "Away game · 16:00", matchDay: true,
        meals: [meal("Dinner", "Team dinner", { time: "19:30", place: "Hotel" })] },
    ],
    plan: personal ? { version: "pub-01", ack: false, messages: [
      { type: "Reply", date: today, text: "Yes, bring the snack." },
    ] } : null,
  };
}

async function signIn(page, handler, demo = false) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date(today + "T15:00:00Z"));
  await page.route("**/api/client-config", route => route.fulfill({ json: { ok: true, session: { access_token: "fixture" } } }));
  await page.route("**/api/performance-rpe**", route => route.fulfill({ json: {
    ok: true, week: monday, profile: { id: "player-id", name: "Example Player" }, demo, rpe: [], gps: [], wellness: [],
  } }));
  await page.route("**/api/player-app?operation=nutrition**", async route => {
    expect(route.request().headers().authorization).toBe("Bearer fixture");
    return handler(route);
  });
  await page.goto("/src/modules/performance/rpe-response.html");
  await page.getByLabel("Email").fill("player@example.test");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "My Development" })).toBeVisible();
  if (!demo) await page.getByRole("button", { name: "Nutrition" }).click();
  return page.locator("#nutrition-view");
}

test("Player Nutrition shows published team meals and navigates club days and weeks without plan controls", async ({ page }, testInfo) => {
  const queried = [];
  const panel = await signIn(page, route => {
    const params = new URL(route.request().url()).searchParams;
    expect([...params.keys()]).toEqual(["operation", "week"]);
    const week = params.get("week");
    queried.push(week);
    return route.fulfill({ json: week === monday ? fixture(false) : { ok: true, week, days: [], plan: null, awayDate: "" } });
  });
  await expect(panel.getByText("Why today?")).toBeVisible();
  await expect(panel.getByText(day.learnMore)).toBeHidden();
  await panel.getByText("Learn more").click();
  await expect(panel.getByText(day.learnMore)).toBeVisible();
  await expect(panel).not.toContainText(/For you|My plan|Ask nutritionist|Request adjustment|Got it|Messages|Preview as/);
  await panel.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await expect(panel.getByText("Rice bowl")).toBeVisible();
  await panel.getByRole("button", { name: "Away game" }).click();
  await expect(panel.getByText("Team dinner")).toBeVisible();
  await panel.getByRole("button", { name: "Next day" }).click();
  await expect(panel.getByText("No menu posted for this day.")).toBeVisible();
  await panel.getByRole("button", { name: "Next day" }).click();
  await expect(panel.getByText("Monday, Jan 4")).toBeVisible();
  await expect(panel.getByRole("button", { name: "Away game" })).toBeDisabled();
  await panel.getByRole("button", { name: "Week", exact: true }).click();
  await panel.getByRole("button", { name: "This week" }).click();
  await expect(panel.getByText("Team dinner", { exact: false })).toBeVisible();
  await expect(panel.locator(".pn-week-row")).toHaveCount(7);
  await page.screenshot({ path: testInfo.outputPath("nutrition-week.png"), fullPage: true });
  await panel.getByRole("button", { name: /Wed, Dec 30/ }).click();
  await expect(panel.getByText("Why today?")).toBeVisible();
  expect(queried).toEqual([monday, "2027-01-04", monday]);
});

test("Player Nutrition lets a player acknowledge their plan and send private questions and adjustments", async ({ page }, testInfo) => {
  const current = fixture(true);
  const writes = [];
  const panel = await signIn(page, route => {
    if (route.request().method() === "POST") {
      const { week, change } = route.request().postDataJSON();
      writes.push({ week, change });
      expect(new URL(route.request().url()).search).toBe("?operation=nutrition");
      if (change.action === "ack") current.plan.ack = true;
      else current.plan.messages.push({ date: today, text: change.text, type: change.action === "question" ? "Question" : "Adjustment" });
    }
    return route.fulfill({ json: current });
  });
  await expect(panel.getByText("For you", { exact: true })).toBeVisible();
  await expect(panel.getByText("Alternative · Fresh fruit")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("nutrition-meals.png"), fullPage: true });
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await panel.getByRole("button", { name: "Got it" }).click();
  await expect(panel.getByText("✓ Received")).toBeVisible();
  const question = "Can I bring this? <img src=x onerror=alert(1)>";
  for (const [button, message] of [["Ask nutritionist", question], ["Request adjustment", "Please change the time."]]) {
    await panel.getByRole("button", { name: /Private conversation/ }).click();
    await panel.getByRole("button", { name: button }).click();
    await panel.getByLabel("Private message to the nutritionist").fill(message);
    await panel.getByRole("button", { name: "Send" }).click();
    await expect(panel.getByText("Message sent.")).toBeVisible();
    await expect(panel).toContainText("Yes, bring the snack.");
    await expect(panel).toContainText(message);
    await expect(panel.locator("img")).toHaveCount(0);
    await panel.getByRole("button", { name: "Back" }).click();
  }
  expect(writes).toEqual([
    { week: monday, change: { action: "ack", version: "pub-01", date: today } },
    { week: monday, change: { action: "question", version: "pub-01", date: today, text: question } },
    { week: monday, change: { action: "adjustment", version: "pub-01", date: today, text: "Please change the time." } },
  ]);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(panel).toBeEmpty();
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);
});

test("Player Nutrition clears revoked plans on a conflict and clears the view when access expires", async ({ page }) => {
  let reads = 0;
  const panel = await signIn(page, route => {
    if (route.request().method() === "POST") return route.fulfill({ status: 409, json: { ok: false } });
    reads++;
    if (reads === 1) return route.fulfill({ status: 503, json: { ok: false } });
    if (reads === 4) return route.fulfill({ status: 403, json: { ok: false, reason: "Account unavailable." } });
    return route.fulfill({ json: fixture(reads === 2) });
  });
  await panel.getByRole("button", { name: "Try again" }).click();
  await panel.getByRole("button", { name: "Got it" }).click();
  await expect(panel).toContainText("Your plan changed.");
  await expect(panel).not.toContainText("Fruit and yogurt");
  await expect(panel).not.toContainText("Got it");
  await panel.getByRole("button", { name: "Week", exact: true }).click();
  await panel.getByRole("button", { name: "Next week" }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
  await expect(panel).toBeEmpty();
});

test("practice accounts cannot open Nutrition", async ({ page }) => {
  await signIn(page, () => { throw new Error("Unexpected Nutrition request"); }, true);
  await expect(page.getByRole("button", { name: "Nutrition" })).toHaveCount(0);
});

test("signing out during a read discards the pending private response", async ({ page }) => {
  let finish;
  const hold = new Promise(resolve => { finish = resolve; });
  const pending = page.waitForRequest("**/api/player-app?operation=nutrition**");
  const panel = await signIn(page, async route => {
    await hold;
    return route.fulfill({ json: fixture(true) });
  });
  const request = await pending;
  await expect(panel.getByText("Loading meals…")).toBeVisible();
  const aborted = page.waitForEvent("requestfailed", { predicate: target => target === request });
  await page.getByRole("button", { name: "Sign out" }).click();
  finish();
  await aborted;
  await expect(panel).toBeEmpty();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("Player Nutrition keeps private meals in chronological order and separates them on demand", async ({ page }) => {
  const data = fixture(true);
  data.focus = ["Travel week", "Lunch is packed for the bus."];
  data.days[2].meals.unshift(meal("Travel snack", "Banana", { time: "14:00", place: "Bus" }));
  data.days[2].meals.push(meal("Evening snack", "Smoothie", { time: "21:00", place: "Hotel", personal: true }));
  const panel = await signIn(page, route => route.fulfill({ json: data }));
  await expect(panel.locator(".pn-name")).toHaveText(["Breakfast buffet", "Lemon chicken", "Fruit and yogurt"]);
  await expect(panel.locator(".pn-own")).toContainText("Your portion · One pot");
  await panel.getByRole("button", { name: "Week", exact: true }).click();
  await expect(panel.getByText("Travel week")).toBeVisible();
  await expect(panel.locator(".pn-week-item time")).toHaveText(["07:30", "12:15", "15:30", "12:15", "14:00", "19:30", "21:00"]);
  await panel.getByRole("button", { name: "Personal only" }).click();
  await expect(panel.locator(".pn-week-item b")).toHaveText(["Fruit and yogurt", "Smoothie"]);
  await expect(panel.locator(".pn-week-row")).toHaveCount(2);
  await expect(panel.getByText("1 other day follows the team menu.")).toBeVisible();
  await panel.getByRole("button", { name: "Full menu" }).click();
  await page.emulateMedia({ colorScheme: "dark" });
  for (const width of [320, 375, 768]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await panel.evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(await panel.evaluate(el => el.clientWidth));
  }
  await panel.getByRole("button", { name: /Sat, Jan 2/ }).click();
  await expect(panel.locator(".pn-name")).toHaveText(["Banana", "Team dinner", "Smoothie"]);
  await expect(panel.locator(".pn-own")).toContainText("Smoothie");
});

test("a player on the team menu can ask privately about a published day without receiving plan actions", async ({ page }) => {
  const data = { ...fixture(false), messages: [] };
  const requests = [];
  const panel = await signIn(page, route => {
    if (route.request().method() === "POST") {
      const { change, week } = route.request().postDataJSON();
      requests.push({ change, week });
      data.messages.push({ type: "Question", date: change.date, text: change.text });
    }
    return route.fulfill({ json: data });
  });
  await panel.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await panel.getByRole("button", { name: "Ask about this menu" }).click();
  await expect(panel.locator(".pn-reference")).toContainText("Thursday, Dec 31");
  await expect(panel.locator(".pn-reference")).toContainText("Rice bowl");
  await panel.getByLabel("Private message to the nutritionist").fill("Can I collect lunch early?");
  await panel.getByRole("button", { name: "Send" }).click();
  await expect(panel).toContainText("Message sent.");
  expect(requests).toEqual([{ week: monday, change: {
    action: "question", version: "menu", date: "2026-12-31", text: "Can I collect lunch early?",
  } }]);
  await panel.getByRole("button", { name: /View meals/ }).click();
  await expect(panel).not.toContainText(/For you|My plan|Request adjustment|Got it/);
  await panel.getByRole("button", { name: "Next day", exact: true }).click();
  await expect(panel.getByText("Ask about this menu")).toHaveCount(0);
  await panel.getByRole("button", { name: /Private conversation/ }).click();
  await expect(panel).toContainText("Can I collect lunch early?");
});

test("a meal request keeps the selected day, pickup context and draft across a revision conflict", async ({ page }) => {
  const data = fixture(true);
  const writes = [];
  const panel = await signIn(page, route => {
    if (route.request().method() === "POST") {
      const { change } = route.request().postDataJSON();
      writes.push(change);
      if (writes.length === 1) {
        data.plan.version = "pub-02";
        return route.fulfill({ status: 409, json: { ok: false } });
      }
      data.plan.messages.push({ date: today, type: "Adjustment", text: change.text });
    }
    return route.fulfill({ json: data });
  });
  await panel.getByRole("button", { name: /Private conversation/ }).click();
  await panel.getByRole("button", { name: "Request adjustment" }).click();
  const select = panel.getByRole("combobox", { name: "Meal" });
  await select.selectOption({ label: "Snack · 15:30 · Fruit and yogurt" });
  await expect(panel.getByText("Pickup · Club restaurant")).toBeVisible();
  const message = panel.getByLabel("Private message to the nutritionist");
  await message.fill("Can I pick it up at reception?");
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel).toContainText("Your plan changed.");
  await expect(message).toHaveValue("Can I pick it up at reception?");
  await expect(select.locator("option:checked")).toHaveText("Snack · 15:30 · Fruit and yogurt");
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel).toContainText("Message sent.");
  await panel.getByRole("button", { name: "Back" }).click();
  await expect(panel).toContainText("Awaiting response");
  expect(writes).toEqual(["pub-01", "pub-02"].map(version => ({
    action: "adjustment", version, date: today, text: "Snack · 15:30 · Fruit and yogurt\nCan I pick it up at reception?",
  })));
});

test("today opens at the upcoming meal with pickup, preselected subject and week context", async ({ page }) => {
  const data = fixture(true);
  data.days[0].extra = 9;
  const panel = await signIn(page, route => route.fulfill({ json: data }));
  const upcoming = panel.locator(".pn-upcoming");
  await expect(upcoming).toContainText("Next meal");
  await expect(upcoming).toContainText("Lemon chicken");
  await expect(upcoming.getByText("Club restaurant")).toBeVisible();
  await expect(panel.getByText("Recovery")).toBeVisible();
  await expect(panel.getByText("Breakfast buffet")).toBeHidden();
  await panel.getByText("Earlier today · 1").click();
  await expect(panel.getByText("Breakfast buffet")).toBeVisible();
  await upcoming.getByRole("button", { name: "Ask about this meal" }).click();
  await expect(panel.getByRole("combobox", { name: "Day", exact: true })).toHaveValue(today);
  await expect(panel.getByRole("combobox", { name: "Meal", exact: true }).locator("option:checked")).toHaveText("Lunch · 12:15 · Lemon chicken");
  await panel.getByRole("button", { name: "Back" }).click();
  await panel.getByRole("button", { name: "Week", exact: true }).click();
  await expect(panel.getByText("Mon, Dec 28")).toBeHidden();
  await panel.getByText("Earlier this week · 2 days").click();
  await expect(panel.getByText("Mon, Dec 28")).toBeVisible();
});

test("a revised plan shows the live meal, never a removed title, and clears its preview on receipt", async ({ page }) => {
  const data = fixture(true);
  data.plan.updated = true;
  data.plan.changes = [
    { date: today, type: "Snack", beforeTime: "15:00", time: "15:30" },
    { date: today, type: "Lunch", removed: true, title: "Withdrawn meal" },
  ];
  const panel = await signIn(page, route => {
    if (route.request().method() === "POST") data.plan.ack = true;
    return route.fulfill({ json: data });
  });
  const list = panel.locator(".pn-change-list");
  await expect(list).toContainText("15:30");
  await expect(list).toContainText("Previously 15:00");
  await expect(list).toContainText("Lemon chicken · Back to team menu");
  await expect(panel).not.toContainText("Withdrawn meal");
  await panel.getByRole("button", { name: "Got it" }).click();
  await expect(list).toHaveCount(0);
  await expect(panel.getByText("✓ Received")).toBeVisible();
});

test("unrelated replies leave requests open and reply to the precise meal and day", async ({ page }) => {
  const data = fixture(true);
  data.plan.messages = [
    { type: "Adjustment", date: today, text: "Move snack?", resolved: false },
    { type: "Question", date: "2026-12-31", text: "Lunch · 11:30 · Rice bowl\nAt the club?", answered: true },
    { type: "Adjustment", date: today, text: "A different dinner?", resolved: true, declined: true },
    { type: "Adjustment", date: today, text: "A different time?", resolved: true },
    { type: "Reply", date: "2026-12-31", text: "Yes, at the club.", replyTo: 1 },
  ];
  const writes = [];
  const panel = await signIn(page, route => {
    if (route.request().method() === "POST") writes.push(route.request().postDataJSON().change);
    return route.fulfill({ json: data });
  });
  await panel.getByRole("button", { name: /Private conversation.*Open request.*Dec 30/ }).click();
  await expect(panel.getByText("Move snack?")).toBeVisible();
  await expect(panel.getByText(/· Declined/)).toBeVisible();
  await expect(panel.getByText(/· Resolved/)).toBeVisible();
  await panel.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(panel.getByRole("combobox", { name: "Day", exact: true })).toHaveValue("2026-12-31");
  await expect(panel.getByRole("combobox", { name: "Meal", exact: true }).locator("option:checked")).toHaveText("Lunch · 12:15 · Rice bowl");
  await panel.getByLabel("Private message to the nutritionist").fill("Thank you!");
  await panel.getByRole("button", { name: "Send", exact: true }).click();
  await expect(panel).toContainText("Message sent.");
  expect(writes).toEqual([{ action: "question", version: "pub-01", date: "2026-12-31", text: "Lunch · 12:15 · Rice bowl\nThank you!" }]);
});

test("a withdrawn team day requires explicit reselection before sending", async ({ page }) => {
  const data = { ...fixture(false), messages: [{ type: "Reply", date: "2027-01-01", text: "Check the revised date." }] };
  const panel = await signIn(page, route => route.fulfill({ json: data }));
  await panel.getByRole("button", { name: /Private conversation/ }).click();
  await panel.getByRole("button", { name: "Ask nutritionist" }).click();
  const day = panel.getByRole("combobox", { name: "Day", exact: true });
  await expect(day).toHaveValue("");
  await panel.getByLabel("Private message to the nutritionist").fill("New timing?");
  await expect(panel.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await day.selectOption(today);
  await expect(panel.getByRole("button", { name: "Send", exact: true })).toBeEnabled();
});

test("after the last meal the first meal tomorrow shows once with its pickup", async ({ page }) => {
  const data = { ...fixture(false), messages: [] };
  data.days[0].meals = [day.meals[0]];
  const panel = await signIn(page, route => route.fulfill({ json: data }));
  await expect(panel.locator(".pn-upcoming")).toContainText("Next meal · Tomorrow · 12:15");
  await expect(panel.locator(".pn-upcoming")).toContainText("Club restaurant");
  await expect(panel.getByText("Rice bowl")).toHaveCount(1);
  await panel.locator(".pn-upcoming").click();
  await expect(panel.getByText("Thursday, Dec 31")).toBeVisible();
});
