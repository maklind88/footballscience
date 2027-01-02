import { test, expect } from "@playwright/test";

const first = "2027-01-04";
const date = "2027-01-03";
const stage = page => page.locator(".presentation-stage .presentation-week");
const menu = page => page.locator("[data-presentation-slide-actions-menu] > summary").click();
const event = (title, start = "08:30", end = "09:00") => ({ title, start, end, audience: "STAFF" });
const day = (page, n) => stage(page).locator(".presentation-week-day").nth(n);
const visibleDays = page => stage(page).locator(".presentation-week-day:visible h2 time");
const animate = page => page.locator("[data-presentation-motion-menu] > summary").click();
async function enableDaily(page) {
  await animate(page);
  await page.getByRole("button", { name: "One day per click" }).click();
}

async function openWeek(page, { linked = true, viewer = false, type = "technical", entries = {} } = {}) {
  const agenda = { calls: [], entries: {
    [first]: [event("Room A & B <briefing>")],
    "2027-01-06": [event("Day off", null, null)],
    ...entries,
  }, status: {} };
  const access = { mode: viewer ? "viewer" : "owner", userId: "coach", version: "ver-1" };
  const deck = { access, overviewHidden: true, slideOrder: ["cover", "blank"],
    infoSlides: [{ id: "blank", layout: "blank", canvasOnly: true, title: "Blank" }],
    textOverrides: { blank: { "slide.name": "First week", ...(linked && { "slide.weekStart": first }) } },
    slideStyles: { blank: { theme: "custom", glowColor: "#F2F6FA", textColor: "#10283F",
        accentColor: "#098673", backgroundColor: "#F2F6FA" } },
  };
  await page.route("**/weekly-meeting", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/presentation-mode.css"><body></body>',
  }));
  await page.route("**/api/app-state?*", route => route.fulfill({ json: {
    ok: true, revision: 4, ...access, ...(viewer && { deck, readOnly: true }),
  } }));
  await page.route("**/api/schedule-agenda?*", async route => {
    const req = route.request();
    const params = new URL(req.url()).searchParams;
    expect([...params.keys()]).toEqual(["date"]);
    expect(req.method()).toBe("GET");
    expect(req.headers().authorization).toBe("Bearer test-coach");
    expect(req.headers()["x-agenda-display"]).toBe("delayed-v1");
    const d = params.get("date");
    agenda.calls.push(d);
    await route.fulfill({ status: agenda.status[d] || 200, json: {
      ok: true, enabled: true, date: d, timeZone: "America/New_York",
      entries: agenda.entries[d] || [], ...agenda.extra,
    } });
  });
  await page.goto("/weekly-meeting");
  await page.evaluate(async ({ date, type, deck }) => {
    const { createPresentationModeController, createPresentationModeRenderer, dashboardPresentationStorageKey: key } =
      await import("/src/modules/presentation-mode/index.mjs");
    const user = { id: "coach", role: "admin", teamId: "team-1" };
    const bucket = { [date]: deck.access.mode === "viewer" ? { access: deck.access } : deck };
    window.saved = type === "technical" ? { meetingDecks: { technical: bucket } } : { decks: bucket };
    window.writes = 0;
    const controller = window.controller = createPresentationModeController({
      documentRef: document, win: window, renderer: createPresentationModeRenderer(),
      getTodayValue: () => date, getDraftScope: () => user.id,
      readJson: (name, fallback) => name === key ? structuredClone(window.saved) : fallback,
      writeJson: (name, value) => { if (name === key) { window.saved = structuredClone(value); window.writes++; } },
      accessServices: {
        getUser: () => user, canManage: () => true, getTeamId: () => user.teamId,
        getToken: async () => "test-coach", pending: () => false, flush: async () => {},
        bridge: () => ({ getStatus: () => ({ metadata: { [key]: { revision: 4 } } }), getReadScope: () => user.id }),
      },
    });
    controller.bindInteractions();
    window.openMeeting = () => controller.open(date, type, { slideId: "blank" });
    window.openMeeting();
  }, { date, deck, type });
  await expect(page.locator('[data-presentation-stage] > [data-presentation-slide-id="blank"]')).toBeVisible();
  return agenda;
}

test("link the Monday after a Sunday meeting, retain the name, and save only the link", async ({ page }) => {
  const agenda = await openWeek(page, { linked: false });
  expect(agenda.calls).toEqual([]);
  await menu(page);
  const input = page.getByLabel("Week starting Monday", { exact: true });
  await expect(input).toHaveValue(first);
  await input.fill("2027-01-05");
  await page.getByRole("button", { name: "Link week", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Select a Monday");
  expect(agenda.calls).toEqual([]);
  await input.fill(first);
  await page.getByRole("button", { name: "Link week", exact: true }).click();
  await expect(stage(page).locator("h1")).toHaveText("First week");
  await expect(day(page, 0)).toContainText("Room A & B <briefing>");
  await expect(stage(page).locator(".presentation-week-heading")).not.toContainText("All times");
  await expect(day(page, 0).locator("li time")).toHaveText("08:30–09:00");
  await expect(day(page, 1)).toContainText("No events scheduled");
  await expect(day(page, 2)).toContainText("Day off");
  await expect(day(page, 6)).toContainText("Sunday");
  expect(agenda.calls.sort()).toEqual(Array.from({ length: 7 }, (_, i) => "2027-01-" + String(i + 4).padStart(2,"0")));
  const saved = await page.evaluate(() => window.saved);
  expect(JSON.stringify(saved)).not.toContain("briefing");
  expect(saved.meetingDecks.technical[date].textOverrides.blank).toEqual({ "slide.name": "First week", "slide.weekStart": first });
  await page.evaluate(() => { controller.close(); openMeeting(); });
  await expect(day(page, 0)).toContainText("Room A");
  await menu(page);
  await page.getByRole("button", { name: "Unlink schedule" }).click();
  await expect(stage(page)).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(day(page, 0)).toContainText("Room A");
});

test("calendar edits, cancellations and loss of access update an open weekly slide without a save", async ({ page }) => {
  await page.clock.install();
  const agenda = await openWeek(page);
  await expect(day(page, 0)).toContainText("Room A");
  agenda.entries[first] = [event("Revised time", "10:45", "11:15")];
  agenda.entries["2027-01-06"] = [];
  agenda.status["2027-01-07"] = 503;
  await page.clock.fastForward(301000);
  await expect(day(page, 0)).toContainText("10:45–11:15");
  await expect(day(page, 0)).toContainText("Revised time");
  await expect(day(page, 2)).toContainText("No events scheduled");
  await expect(day(page, 3)).toContainText("Schedule unavailable");
  await expect(stage(page)).not.toContainText("Room A");
  agenda.status[first] = 403;
  await page.clock.fastForward(301000);
  await expect(stage(page)).toContainText("Team schedule unavailable");
  await expect(stage(page)).not.toContainText("Revised time");
  expect(await page.evaluate(() => window.writes)).toBe(0);
});

test("reordering, returning to the tab and changing weeks retain a live agenda", async ({ page }) => {
  const agenda = await openWeek(page);
  await expect(day(page, 0)).toContainText("Room A");
  await page.getByRole("button", { name: "Go to First week" }).click({ button: "right" });
  await page.getByRole("menuitem", { name: "Move to beginning" }).click();
  await expect(page.locator(".presentation-slide-tabs button").first()).toContainText("First week");
  expect(agenda.calls).toHaveLength(7);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(stage(page)).not.toContainText("Room A");
  agenda.entries[first] = [event("New room")];
  await page.evaluate(() => {
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(day(page, 0)).toContainText("New room");
  agenda.entries["2027-01-11"] = [event("Following week")];
  await menu(page);
  await page.getByLabel("Week starting Monday", { exact: true }).fill("2027-01-11");
  await page.getByRole("button", { name: "Update week" }).click();
  await expect(day(page, 0)).toContainText("Following week");
  await expect(stage(page)).not.toContainText("New room");
  await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
  await expect(day(page, 0)).toContainText("Following week");
});

test("a restricted viewer can read approved days only until the snapshot expires", async ({ page }) => {
  await page.clock.install();
  const agenda = await openWeek(page, { viewer: true });
  await expect(day(page, 0)).toContainText("Room A");
  await expect(page.locator("[data-link-week]")).toHaveCount(0);
  agenda.extra = { remainingMs: 10000, freshForMs: 0, capturedMs: Date.now() - 960000 };
  await page.clock.fastForward(301000);
  await expect(stage(page)).toContainText("Sync delayed");
  await page.clock.fastForward(11000);
  await expect(day(page, 0)).toContainText("Schedule unavailable");
  await expect(stage(page)).not.toContainText("Room A");
  expect(await page.evaluate(() => window.writes)).toBe(0);
});

test("team meetings never load a staff week even if copied", async ({ page }) => {
  const agenda = await openWeek(page, { type: "team" });
  await menu(page);
  await expect(page.locator("[data-link-week]")).toHaveCount(0);
  await expect(stage(page)).toHaveCount(0);
  expect(agenda.calls).toEqual([]);
});

test("First week has seven editable clicks, including days off, and backs up one day", async ({ page }) => {
  const agenda = await openWeek(page);
  await expect(day(page, 0)).toContainText("Room A");
  const dates = ["4 Jan", "5 Jan", "6 Jan", "7 Jan", "8 Jan", "9 Jan", "10 Jan"];
  await enableDaily(page);
  await expect(visibleDays(page)).toHaveText(dates);
  await page.evaluate(() => { controller.close(); openMeeting(); });
  await expect(day(page, 0)).toContainText("Room A");
  await animate(page);
  await expect(page.locator("[data-motion-step] .presentation-motion-step-copy > span")).toHaveText(
    ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((d, i) => d + " · " + dates[i])
  );
  await expect(page.locator("[data-motion-step-duration='0']")).toHaveValue("0.26");
  await page.locator("[data-motion-preview]").click();
  await expect(visibleDays(page)).toHaveText(dates.slice(0, 1));
  await page.locator("[data-motion-next]").click();
  await expect(visibleDays(page)).toHaveText(dates.slice(0, 2));
  await page.locator("[data-motion-stop]").click();
  await expect(visibleDays(page)).toHaveCount(7);
  await page.locator("[data-presentation-start]").click();
  await expect(stage(page).locator("h1")).toBeVisible();
  await expect(visibleDays(page)).toHaveCount(0);
  const canvas = page.locator("[data-presentation-stage] > .presentation-slide");
  const sunday = await day(page, 6).boundingBox();
  for (let n = 1; n <= 7; n++) {
    await canvas.click({ position: { x: 28, y: 135 } });
    await expect(visibleDays(page)).toHaveText(dates.slice(0, n));
  }
  expect(await day(page, 6).boundingBox()).toEqual(sunday);
  await page.keyboard.press("ArrowLeft");
  await expect(visibleDays(page)).toHaveText(dates.slice(0, 6));
  await page.keyboard.press("ArrowRight");
  await expect(visibleDays(page)).toHaveText(dates);
  expect(agenda.calls).toHaveLength(14);
  expect(await page.evaluate(() => window.writes)).toBe(1);
});

test("a calendar update during playback keeps the reached day and conceals later edits", async ({ page }) => {
  await page.clock.install();
  const agenda = await openWeek(page);
  await expect(day(page, 0)).toContainText("Room A");
  await enableDaily(page);
  await page.locator("[data-presentation-start]").click();
  await page.keyboard.press("ArrowRight");
  await expect(visibleDays(page)).toHaveText(["4 Jan"]);
  agenda.entries[first] = [event("Monday revised")];
  agenda.entries["2027-01-05"] = [event("Tuesday revised")];
  await page.clock.fastForward(301000);
  await expect(day(page, 0)).toContainText("Monday revised");
  await expect(day(page, 1)).toContainText("Tuesday revised");
  await expect(visibleDays(page)).toHaveText(["4 Jan"]);
  await page.keyboard.press("Space");
  await expect(visibleDays(page)).toHaveText(["4 Jan", "5 Jan"]);
  agenda.entries[first] = [event("After recheck")];
  await page.evaluate(() => window.dispatchEvent(new Event("platform:user-change")));
  await expect(day(page, 0)).toContainText("After recheck");
  await expect(visibleDays(page)).toHaveText(["4 Jan", "5 Jan"]);
  await page.keyboard.press("ArrowLeft");
  await expect(visibleDays(page)).toHaveText(["4 Jan"]);
});

test("a click during initial loading reveals only Monday when all seven responses arrive", async ({ page }) => {
  await openWeek(page);
  await expect(day(page, 0)).toContainText("Room A");
  await enableDaily(page);
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route("**/api/schedule-agenda?*", async route => {
    await hold;
    await route.fallback();
  });
  await page.evaluate(() => { controller.close(); openMeeting(); });
  await page.locator("[data-presentation-start]").click();
  await page.keyboard.press("ArrowRight");
  await expect(visibleDays(page)).toHaveText(["4 Jan"]);
  release();
  await expect(day(page, 0)).toContainText("Room A");
  await expect(visibleDays(page)).toHaveText(["4 Jan"]);
  await page.keyboard.press("ArrowRight");
  await expect(visibleDays(page)).toHaveText(["4 Jan", "5 Jan"]);
});

test("full week and unlink each undo cleanly without stale day steps", async ({ page }) => {
  await openWeek(page);
  await expect(day(page, 0)).toContainText("Room A");
  await enableDaily(page);
  await animate(page);
  await page.getByRole("button", { name: "All at once" }).click();
  await animate(page);
  await expect(page.locator("[data-motion-step]")).toHaveCount(0);
  await animate(page);
  await page.keyboard.press("ControlOrMeta+z");
  await menu(page);
  await page.getByRole("button", { name: "Unlink schedule" }).click();
  await expect(stage(page)).toHaveCount(0);
  await animate(page);
  await expect(page.locator("[data-motion-week], [data-motion-step]")).toHaveCount(0);
  await animate(page);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(day(page, 0)).toContainText("Room A");
  await animate(page);
  await expect(page.locator("[data-motion-step]")).toHaveCount(7);
});

test("two screens follow the same live schedule and reached day without sending other slides", async ({ page }) => {
  // Fire only the agenda refresh. Jumping both clocks would also simulate
  // losing five minutes of presenter/audience heartbeats.
  await page.addInitScript(() => {
    const later = window.setTimeout.bind(window);
    const jobs = new Set();
    window.setTimeout = (fn, delay, ...args) => {
      const handle = later(fn, delay, ...args);
      if (delay === 300000) jobs.add(() => { clearTimeout(handle); fn(...args); });
      return handle;
    };
    window.refreshDays = () => { for (const job of jobs) job(); jobs.clear(); };
  });
  const agenda = await openWeek(page);
  await expect(day(page, 0)).toContainText("Room A");
  await enableDaily(page);
  await page.locator("[data-presentation-display]").click();
  const created = page.context().waitForEvent("page");
  await page.locator('[data-mode="display"]').click();
  const audience = await created;
  await expect(day(audience, 0)).toContainText("Room A");
  await expect(visibleDays(audience)).toHaveCount(0);
  await page.keyboard.press("ArrowRight");
  await expect(visibleDays(audience)).toHaveText(["4 Jan"]);
  agenda.entries[first] = [event("New event")];
  await page.evaluate(() => window.refreshDays());
  await expect(day(page, 0)).toContainText("New event");
  await expect(day(audience, 0)).toContainText("New event");
  await expect(visibleDays(audience)).toHaveText(["4 Jan"]);
  await page.keyboard.press("ArrowRight");
  await expect(visibleDays(audience)).toHaveText(["4 Jan", "5 Jan"]);
  await page.keyboard.press("ArrowLeft");
  await expect(visibleDays(audience)).toHaveText(["4 Jan"]);
  await stage(page).locator("[data-week-open='0']").click();
  await expect(stage(audience).locator(".presentation-week-focus")).toContainText("New event");
  await expect(stage(page).locator(".presentation-week-focus [data-week-open='1']")).toBeDisabled();
  await stage(page).getByRole("button", { name: "Week overview" }).click();
  await expect(visibleDays(audience)).toHaveText(["4 Jan"]);
  await page.keyboard.press("ArrowRight");
  await expect(visibleDays(audience)).toHaveText(["4 Jan", "5 Jan"]);
  await page.evaluate(() => controller.close());
  await expect(page.locator(".presentation-week")).toHaveCount(0);
});

const routine = [
  event("Preparation", "08:00", "08:15"), event("Briefing", "08:30", "08:45"),
  event("Unit Meeting", "09:00", "09:15"), event("Warm-up", "09:15", "09:30"),
  event("Team Training", "09:30", "11:30"), event("Lunch", "12:00", "13:00"),
];
const staffWeek = {
  [first]: [event("Welcome"), event("Facility tour", "09:30", "10:15")],
  "2027-01-05": [event("Staff meeting"), event("Training", "10:00", "11:30")],
  "2027-01-06": [event("OFF DAY", null, null)],
  "2027-01-07": [...routine, event("Team Lift", "13:15", "14:00")],
  "2027-01-08": [...routine, event("Afternoon video review", "14:15", "15:00")],
  "2027-01-09": routine,
  "2027-01-10": [event("OFF DAY", null, null)],
};
const focusView = page => stage(page).locator(".presentation-week-focus");
const openDay = (page, index) => stage(page).locator(`[data-week-open="${index}"]:visible`).click();

test("a light grouped overview keeps each exception on its day and opens a readable schedule without saving", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  const agenda = await openWeek(page, { entries: staffWeek });
  const group = stage(page).locator(".presentation-week-group");
  await expect(group).toContainText("Thursday");
  await expect(group.locator("h2 button")).toHaveCount(3);
  await expect(group.getByText("Team Training", { exact: true })).toHaveCount(1);
  await expect(group.locator(".week-extras b")).toHaveText(["Thu", "Fri"]);
  await expect(stage(page).locator(".week-rest strong")).toHaveText(["OFF DAY", "OFF DAY"]);
  await expect(stage(page)).toHaveCSS("background-color", "rgb(255, 255, 255)");
  await openDay(page, 4);
  await expect(focusView(page)).toContainText("Afternoon video review");
  await expect(focusView(page)).not.toContainText("Team Lift");
  await page.keyboard.press("ArrowLeft");
  await expect(focusView(page)).toContainText("Team Lift");
  await page.keyboard.press("Escape");
  await expect(group).toBeVisible();
  await expect(group.locator('[data-week-open="3"]')).toBeFocused();
  await page.locator("[data-presentation-start]").click();
  await expect(group).toContainText("Thursday");
  const reads = agenda.calls.length;
  await openDay(page, 5);
  await expect(focusView(page).locator("li")).toHaveCount(6);
  await expect(focusView(page)).not.toContainText("Team Lift");
  await page.getByRole("button", { name: "Next day", exact: true }).click();
  await expect(focusView(page).locator(".week-free")).toContainText("OFF DAY");
  await focusView(page).getByRole("button", { name: "Week overview" }).click();
  await expect(group).toBeVisible();
  await expect(stage(page).locator("[data-week-open]")).toHaveCount(7);
  await expect(page.locator("[data-presentation-next]")).toBeDisabled();
  expect(agenda.calls).toHaveLength(reads);
  expect(await page.evaluate(() => window.writes)).toBe(0);
});

test("one day per click keeps shared sessions together and reveals exceptions only on their day", async ({ page }) => {
  await openWeek(page, { entries: staffWeek });
  const group = stage(page).locator(".presentation-week-group");
  await expect(group).toContainText("Thursday");
  await enableDaily(page);
  await expect(group.getByText("Team Training")).toHaveCount(1);
  await page.locator("[data-presentation-start]").click();
  await expect(visibleDays(page)).toHaveCount(0);
  for (let n = 1; n <= 3; ++n) {
    await page.keyboard.press("ArrowRight");
    await expect(visibleDays(page)).toHaveCount(n);
    await expect(group.getByText("Team Training")).toBeHidden();
  }
  await page.keyboard.press("ArrowRight");
  await expect(group.getByText("Team Training")).toBeVisible();
  await expect(group.getByText("Team Lift")).toBeVisible();
  await expect(group.getByText("Afternoon video review")).toBeHidden();
  await openDay(page, 3);
  await expect(focusView(page).locator('[data-week-open="4"]')).toBeDisabled();
  await focusView(page).getByRole("button", { name: "Week overview" }).click();
  await expect(visibleDays(page)).toHaveCount(4);
  await page.keyboard.press("ArrowRight");
  await expect(group.getByText("Afternoon video review")).toBeVisible();
  await expect(group.locator('[data-week-open="5"]')).toBeHidden();
  await page.keyboard.press("ArrowLeft");
  await expect(group.getByText("Afternoon video review")).toBeHidden();
  for (let n = 5; n <= 7; ++n) {
    await page.keyboard.press("ArrowRight");
    await expect(visibleDays(page)).toHaveCount(n);
  }
  const [thu, fri] = await group.locator(".week-extras").evaluateAll(rows =>
    rows.map(row => row.getBoundingClientRect().toJSON()));
  expect(fri.top).toBeGreaterThanOrEqual(thu.bottom - 1);
  expect(await page.evaluate(() => window.writes)).toBe(1);
});

test("a focused restricted view refreshes and clears immediately on loss of access", async ({ page }) => {
  await page.clock.install();
  const agenda = await openWeek(page, { viewer: true, entries: staffWeek });
  await expect(stage(page)).toContainText("Team Lift");
  await openDay(page, 3);
  agenda.entries["2027-01-07"] = [event("Revised briefing")];
  await page.clock.fastForward(301000);
  await expect(focusView(page)).toContainText("Revised briefing");
  await expect(focusView(page)).not.toContainText("Team Lift");
  agenda.status[first] = 403;
  await page.clock.fastForward(301000);
  await expect(stage(page)).toContainText("Team schedule unavailable");
  await expect(stage(page)).not.toContainText("Revised briefing");
  await expect(focusView(page)).toHaveCount(0);
  expect(await page.evaluate(() => window.writes)).toBe(0);
});

test("different venues and all-day events stay distinct and a busy day has all its pages", async ({ page }) => {
  const entries = Array.from({ length: 16 }, (_, n) => event("Briefing " + (n + 1)));
  const at = location => [{ ...routine[0], location }, routine[1]];
  await openWeek(page, { entries: {
    [first]: entries, "2027-01-07": at("Pitch 1"), "2027-01-08": at("Pitch 2"),
    "2027-01-09": [event("Day off", null, null), event("Evening departure")],
  } });
  await expect(stage(page)).toContainText("Briefing 1");
  await expect(stage(page).locator(".presentation-week-group")).toHaveCount(0);
  await expect(day(page, 5)).toContainText("Evening departure");
  await stage(page).locator(".week-overflow button").click();
  await expect(focusView(page)).toContainText("Briefing 10");
  await focusView(page).getByRole("button", { name: "Later events" }).click();
  await expect(focusView(page)).toContainText("Briefing 16");
  await focusView(page).getByRole("button", { name: "Earlier events" }).click();
  await expect(focusView(page)).toContainText("Briefing 8");
  await openDay(page, 1);
  await expect(focusView(page)).toContainText("No events scheduled");
  expect(await page.evaluate(() => window.writes)).toBe(0);
});

test("a full seven-day agenda fits the slide and every omitted event is reachable", async ({ page }) => {
  const entries = Object.fromEntries(Array.from({ length: 7 }, (_, d) => [
    "2027-01-" + String(4 + d).padStart(2, "0"),
    Array.from({ length: 12 }, (_, n) => event("Day " + d + " activity " + (n + 1))),
  ]));
  await openWeek(page, { entries });
  await expect(stage(page).locator(".week-overflow")).toHaveCount(7);
  for (const [width, height] of [[1180,763], [1920,1080]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => stage(page).evaluate(el => {
      const bottom = el.querySelector(".presentation-week-columns").getBoundingClientRect().bottom;
      return [...el.querySelectorAll(".presentation-week-day")].every(item => item.getBoundingClientRect().bottom <= bottom + 1);
    })).toBe(true);
  }
  await day(page, 6).locator(".week-overflow button").click();
  await expect(focusView(page)).toContainText("Day 6 activity 4");
  await focusView(page).getByRole("button", { name: "Later events" }).click();
  await expect(focusView(page)).toContainText("Day 6 activity 12");
});

test("Linked weeks and focused days follow the selected slide theme and undo", async ({ page }) => {
  await openWeek(page, { entries: {
    [first]: [event("Staff meeting"), event("Training", "10:00", "11:30")],
  } });
  await page.getByLabel("Open slide theme picker", { exact: true }).click();
  await page.locator('[data-theme-family="dark"]').click();
  await page.locator('[data-presentation-theme-preset="blueprint"]').click();
  await page.keyboard.press("Escape");
  const week = stage(page);
  await expect(week).toHaveCSS("background-color", "rgb(16, 45, 85)");
  await expect(week.locator("h1")).toHaveCSS("color", "rgb(244, 248, 255)");
  await expect(week.locator(".is-week-training")).toHaveCSS("color", "rgb(144, 202, 255)");
  await expect(week.locator(".is-week-off")).toHaveCSS("color", "rgb(192, 201, 216)");
  await week.locator('[data-week-open="0"]').click();
  await expect(week.locator(".presentation-week-focus h2")).toHaveCSS("color", "rgb(244, 248, 255)");
  await expect(week.locator(".presentation-week-focus .is-week-training")).toHaveCSS("color", "rgb(144, 202, 255)");
  await week.locator("[data-week-back]").click();
  await page.getByLabel("Undo", { exact: true }).click();
  await expect(week).toHaveCSS("background-color", "rgb(255, 255, 255)");
});
