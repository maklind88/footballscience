import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";

const modifier = process.platform === "darwin" ? "Meta" : "Control";
const day = (page, date) => page.locator(`.schedule-planner-day[data-schedule-date="2027-${date}"]`);
const button = (page, date) => day(page, date).locator(".schedule-planner-date");
const chip = (page, id) => page.locator(`[data-planner-event-id="${id}"]`);
const selectedChips = page => page.locator('[data-planner-event-id][aria-pressed="true"]');
const selected = page => page.locator('.schedule-planner-date[aria-pressed="true"]');
const preview = page => page.locator(".schedule-planner-day.is-date-move-target");
const dates = rows => rows.evaluateAll(nodes => nodes.map(node => node.dataset.scheduleDate));
const saved = page => page.evaluate(() => {
  const { events, dayNotes } = JSON.parse(localStorage.getItem("football-schedule-v1"));
  return { events, dayNotes };
});

// Navigation finishes before the workspace loader has mounted the platform.
async function waitForAppReady(page) {
  await page.waitForFunction(() => window.__footballScienceAppReady === true && document.querySelector("#loginScreen")?.hidden);
}

async function reloadPlanner(page) {
  await page.reload();
  await waitForAppReady(page);
}

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1418, height: 754 });
  await enableSelectablePlatformTheme(page);
  await page.addInitScript(() => {
    if (localStorage.getItem("football-schedule-v1")) return;
    localStorage.setItem("football-schedule-v1", JSON.stringify({
      selectedYear: 2027, selectedMonthIndex: 0, selectedDate: "2027-01-01", viewMode: "planner",
      importVersion: "ncc-2026-numbers-v1",
      dayNotes: { "2027-01-06": "Kickoff: 19:00 ET", "2027-01-07": "Bus", "2027-02-03": "Staff" },
      events: [
        { id: "match", date: "2027-01-06", type: "match", title: "NCC - Denver", time: "19:00", note: "Home", plannerOrder: 2 },
        { id: "photos", date: "2027-01-06", type: "other", title: "Photos", color: "rose", plannerOrder: 1 },
        { id: "gym", date: "2027-01-09", type: "training", title: "Lift" },
        { id: "other", date: "2027-02-03", type: "training", title: "Training" },
        { id: "duplicate", date: "2027-01-14", type: "training", title: "Lift" },
      ],
    }));
  });
  await page.goto("/?workspace=schedule");
  await waitForAppReady(page);
  await expect(button(page, "01-06")).toBeVisible();
});

async function mark(page, ...values) {
  await button(page, values[0]).click();
  for (const date of values.slice(1)) await button(page, date).click({ modifiers: [modifier] });
  await expect(selected(page)).toHaveCount(values.length);
}

async function dragTo(page, from, to) {
  await from.hover();
  const target = await to.boundingBox();
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2, { steps: 5 });
}

async function toggleSelection(locator, key) {
  if (key === "Control" && process.platform === "darwin") {
    // Native Ctrl-click opens a context menu on macOS. Deliver the Windows/Linux click.
    await locator.dispatchEvent("click", { ctrlKey: true });
  } else {
    await locator.click({ modifiers: [key] });
  }
}

async function markChips(page, key, ...ids) {
  await chip(page, ids[0]).click();
  for (const id of ids.slice(1)) await toggleSelection(chip(page, id), key);
  await expect(selectedChips(page)).toHaveCount(ids.length);
}

test("Cmd+C and Cmd+V append the entire activity group to each marked date and undo once", async ({ page }) => {
  await markChips(page, "Meta", "gym", "match");
  await page.keyboard.press("Meta+c");
  for (const date of ["02-03", "01-07", "01-14"]) await toggleSelection(button(page, date), "Meta");
  await expect(selected(page)).toHaveCount(3);
  const before = await saved(page);
  await page.keyboard.press("Meta+v");
  const titles = date => day(page, date).locator("[data-planner-event-id] strong");
  await expect(titles("02-03")).toHaveText(["Training", "NCC - Denver", "Lift"]);
  await expect(titles("01-07")).toHaveText(["NCC - Denver", "Lift"]);
  await expect(titles("01-14")).toHaveText(["Lift", "NCC - Denver"]);
  const after = await saved(page);
  expect(after.dayNotes).toEqual(before.dayNotes);
  expect(after.events).toHaveLength(before.events.length + 5);
  expect(new Set(after.events.map(event => event.id)).size).toBe(after.events.length);
  expect(after.events.filter(event => event.title === "Photos")).toHaveLength(1);
  expect(after.events.filter(event => event.time === "19:00" && event.note === "Home")).toHaveLength(4);
  const feedback = page.locator("#schedulePlannerFeedbackPortal");
  await expect(feedback).toContainText("Pasted 5 plans to 3 days (1 skipped)");
  await page.keyboard.press("Meta+v");
  await expect(feedback).toContainText("Already planned on all 3 days");
  await expect(feedback.getByRole("button", { name: "Undo" })).toBeVisible();
  expect(await saved(page)).toEqual(after);
  await page.keyboard.press("Meta+z");
  expect(await saved(page)).toEqual(before);
  await expect(selected(page)).toHaveCount(3);
});

test("Ctrl copies only selected activities to multiple dates by keyboard or menu, including after undo", async ({ page }) => {
  await markChips(page, "Control", "match", "photos");
  await page.keyboard.press("Control+c");
  await button(page, "01-07").click();
  await toggleSelection(button(page, "02-03"), "Control");
  await page.keyboard.press("Control+v");
  const checkTargets = async () => {
    await expect(day(page, "01-07").locator("[data-planner-event-id] strong")).toHaveText(["Photos", "NCC - Denver"]);
    await expect(day(page, "02-03").locator("[data-planner-event-id] strong")).toHaveText(["Training", "Photos", "NCC - Denver"]);
  };
  await checkTargets();
  await page.keyboard.press("Control+z");
  await expect(day(page, "01-07").locator("[data-planner-event-id]")).toHaveCount(0);
  await button(page, "01-07").press("Shift+F10");
  const paste = page.getByRole("menuitem", { name: "Paste 2 plans per day" });
  await paste.focus();
  await page.clock.install();
  await page.evaluate(() => window.dispatchEvent(new Event("resize")));
  await page.clock.fastForward(250);
  await expect(paste).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#schedulePlannerFeedbackPortal")).toContainText("Pasted 4 plans to 2 days");
  await reloadPlanner(page);
  await checkTargets();
  const { events, dayNotes } = await saved(page);
  expect(events.filter(event => event.color === "rose")).toHaveLength(3);
  expect(dayNotes).toEqual({ "2027-01-06": "Kickoff: 19:00 ET", "2027-01-07": "Bus", "2027-02-03": "Staff" });
});

test("Cmd-drag gathers only marked activities onto one day, keeps IDs and notes and undoes together", async ({ page }) => {
  await button(page, "01-14").click();
  await page.keyboard.press(modifier + "+c");
  await markChips(page, "Meta", "gym", "match");
  const before = await saved(page);
  await dragTo(page, chip(page, "gym"), chip(page, "other"));
  await expect(page.locator(".schedule-planner-drag-ghost")).toHaveText("Move 2 activities");
  await expect(page.locator(".schedule-planner-event-chip.is-dragging")).toHaveCount(2);
  expect(await saved(page)).toEqual(before);
  await page.mouse.up();
  const after = await saved(page);
  expect(after.dayNotes).toEqual(before.dayNotes);
  expect(after.events).toHaveLength(before.events.length);
  expect(after.events.filter(event => ["gym", "match"].includes(event.id))).toMatchObject([
    { id: "match", date: "2027-02-03", time: "19:00", note: "Home" },
    { id: "gym", date: "2027-02-03" },
  ]);
  await expect(day(page, "02-03").locator("[data-planner-event-id] strong")).toHaveText(["Training", "NCC - Denver", "Lift"]);
  await expect(selectedChips(page).locator("strong")).toHaveText(["NCC - Denver", "Lift"]);
  await expect(day(page, "01-06").locator("[data-planner-event-id] strong")).toHaveText(["Photos"]);
  await page.keyboard.press(modifier + "+z");
  expect(await saved(page)).toEqual(before);
  await expect(selectedChips(page)).toHaveCount(2);
  await button(page, "01-18").click();
  await page.keyboard.press(modifier + "+v");
  await expect(day(page, "01-18").locator("[data-planner-event-id] strong")).toHaveText(["Lift"]);
});

test("Ctrl selection with Alt mid-drag copies the marked activities in Planner order and survives reload", async ({ page }) => {
  await markChips(page, "Control", "match", "photos");
  const before = await saved(page);
  await dragTo(page, chip(page, "match"), button(page, "01-07"));
  await page.keyboard.down("Alt");
  await expect(page.locator(".schedule-planner-drag-ghost")).toHaveText("Copy 2 activities");
  await expect(page.locator(".schedule-planner-event-chip.is-copying")).toHaveCount(2);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(day(page, "01-07").locator('[data-planner-event-id][aria-pressed="true"] strong')).toHaveText(["Photos", "NCC - Denver"]);
  await expect(selectedChips(page)).toHaveCount(2);
  await reloadPlanner(page);
  await expect(day(page, "01-07").locator("[data-planner-event-id] strong")).toHaveText(["Photos", "NCC - Denver"]);
  const after = await saved(page);
  expect(after.dayNotes).toEqual(before.dayNotes);
  expect(after.events).toEqual(expect.arrayContaining(before.events));
  expect(after.events).toHaveLength(before.events.length + 2);
  expect(new Set(after.events.map(event => event.id)).size).toBe(after.events.length);
  expect(after.events.filter(event => event.date === "2027-01-07")).toEqual(expect.arrayContaining([
    expect.objectContaining({ title: "Photos", type: "other", color: "rose" }),
    expect.objectContaining({ title: "NCC - Denver", time: "19:00", note: "Home" }),
  ]));
});

test("A blocked group move never drops part of the selection; Alt skips existing plans and undo removes only copies", async ({ page }) => {
  await markChips(page, modifier, "photos", "gym");
  const before = await saved(page);
  await dragTo(page, chip(page, "photos"), button(page, "01-14"));
  await page.mouse.up();
  await expect(page.locator("#schedulePlannerFeedbackPortal")).toContainText("Nothing moved");
  await expect(selectedChips(page)).toHaveCount(2);
  expect(await saved(page)).toEqual(before);
  await page.keyboard.down("Alt");
  await dragTo(page, chip(page, "gym"), button(page, "01-14"));
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(day(page, "01-14").locator("[data-planner-event-id] strong")).toHaveText(["Lift", "Photos"]);
  await expect(selectedChips(page).locator("strong")).toHaveText(["Photos"]);
  await page.keyboard.press(modifier + "+z");
  expect(await saved(page)).toEqual(before);
});

test("Alt held from the start copies a non-contiguous selection without the unmarked sibling", async ({ page }) => {
  await markChips(page, modifier, "gym", "photos");
  const before = await saved(page);
  await page.keyboard.down("Alt");
  await dragTo(page, chip(page, "photos"), button(page, "02-03"));
  await expect(page.locator(".schedule-planner-drag-ghost")).toHaveText("Copy 2 activities");
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect(day(page, "02-03").locator("[data-planner-event-id] strong")).toHaveText(["Training", "Photos", "Lift"]);
  await expect(selectedChips(page).locator("strong")).toHaveText(["Photos", "Lift"]);
  await expect(day(page, "01-06").locator("[data-planner-event-id] strong")).toHaveText(["Photos", "NCC - Denver"]);
  await expect(chip(page, "gym")).toBeVisible();
  expect((await saved(page)).dayNotes).toEqual(before.dayNotes);
  await page.keyboard.press(modifier + "+z");
  expect(await saved(page)).toEqual(before);
});

test("Escape and same-day drops cancel group drags; an unmarked chip still moves independently", async ({ page }) => {
  await markChips(page, modifier, "match", "gym");
  const before = await saved(page);
  await dragTo(page, chip(page, "match"), chip(page, "photos"));
  await expect(page.locator("[data-planner-insert]")).toHaveCount(0);
  await page.mouse.up();
  await dragTo(page, chip(page, "gym"), button(page, "01-08"));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".schedule-planner-event-chip.is-dragging")).toHaveCount(0);
  // Copy flushes any pending click from releasing the pointer after Escape.
  await page.keyboard.press(modifier + "+c");
  await expect(page.locator("#schedulePlannerFeedbackPortal")).toContainText("Copied 2 plans");
  await expect(selectedChips(page)).toHaveCount(2);
  expect(await saved(page)).toEqual(before);
  await dragTo(page, chip(page, "photos"), button(page, "01-08"));
  await expect(page.locator(".schedule-planner-drag-ghost")).toHaveText("Move Photos");
  await page.mouse.up();
  await expect(day(page, "01-08").locator("[data-planner-event-id] strong")).toHaveText(["Photos"]);
  await expect(day(page, "01-06").locator("[data-planner-event-id] strong")).toHaveText(["NCC - Denver"]);
  await expect(day(page, "01-09").locator("[data-planner-event-id] strong")).toHaveText(["Lift"]);
});

test("Alt-drag copies just the grabbed event, leaves day notes and clipboard intact and undoes once", async ({ page }) => {
  await button(page, "01-14").click();
  await page.keyboard.press(modifier + "+c");
  const before = await saved(page);
  await page.keyboard.down("Alt");
  await dragTo(page, chip(page, "match"), chip(page, "other"));
  await expect(page.locator(".schedule-planner-drag-ghost")).toHaveText("Copy NCC - Denver");
  await expect(chip(page, "match")).toHaveCSS("cursor", "copy");
  expect(await saved(page)).toEqual(before);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  const { events, dayNotes } = await saved(page);
  expect(dayNotes).toEqual(before.dayNotes);
  expect(events).toHaveLength(before.events.length + 1);
  expect(events).toEqual(expect.arrayContaining(before.events));
  const copy = events.find(event => !before.events.some(original => original.id === event.id));
  expect(copy).toEqual({
    id: expect.any(String), type: "match", date: "2027-02-03", title: "NCC - Denver", time: "19:00", note: "Home",
  });
  await expect(chip(page, copy.id)).toHaveAttribute("aria-pressed", "true");
  await expect(chip(page, copy.id)).toBeFocused();
  await expect(day(page, "02-03").locator("[data-planner-event-id]")).toHaveCount(2);
  await page.keyboard.press(modifier + "+z");
  expect(await saved(page)).toEqual(before);
  await button(page, "01-18").click();
  await page.keyboard.press(modifier + "+v");
  await expect(day(page, "01-18")).toContainText("Lift");
});

test("Switching on Alt mid-drag copies only the custom event and preserves its color after reload", async ({ page }) => {
  await dragTo(page, chip(page, "photos"), button(page, "01-07"));
  const ghost = page.locator(".schedule-planner-drag-ghost");
  await expect(ghost).toHaveText("Move Photos");
  await page.keyboard.down("Alt");
  await expect(ghost).toHaveText("Copy Photos");
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await reloadPlanner(page);
  await expect(day(page, "01-07").locator("[data-planner-event-id] strong")).toHaveText(["Photos"]);
  await expect(day(page, "01-06").locator("[data-planner-event-id] strong")).toHaveText(["Photos", "NCC - Denver"]);
  const { events, dayNotes } = await saved(page);
  expect(events.find(event => event.date === "2027-01-07")).toMatchObject({ type: "other", color: "rose" });
  expect(dayNotes["2027-01-07"]).toBe("Bus");
  expect(dayNotes["2027-01-06"]).toBe("Kickoff: 19:00 ET");
});

test("Single-event Alt drag skips duplicates, same-day drops and Escape, and releasing Alt restores move", async ({ page }) => {
  await button(page, "01-06").click();
  // A single click redraws the grid once the double-click window closes.
  await expect(button(page, "01-06")).toHaveAttribute("aria-pressed", "true");
  const before = await saved(page);
  await page.keyboard.down("Alt");
  await dragTo(page, chip(page, "gym"), button(page, "01-14"));
  await page.mouse.up();
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(page.locator("#schedulePlannerFeedbackPortal")).toContainText("Already planned");
  await dragTo(page, chip(page, "photos"), chip(page, "match"));
  await expect(page.locator("[data-planner-insert]")).toHaveCount(0);
  await page.mouse.up();
  await dragTo(page, chip(page, "match"), button(page, "01-08"));
  await page.keyboard.press("Escape");
  await expect(page.locator(".schedule-planner-drag-ghost")).toHaveCount(0);
  await page.mouse.up();
  expect(await saved(page)).toEqual(before);
  await dragTo(page, chip(page, "match"), button(page, "01-08"));
  await page.keyboard.up("Alt");
  await expect(page.locator(".schedule-planner-drag-ghost")).toHaveText("Move NCC - Denver");
  await page.mouse.up();
  await expect(day(page, "01-08").locator('[data-planner-event-id="match"]')).toHaveCount(1);
  await expect(day(page, "01-06").locator("[data-planner-event-id] strong")).toHaveText(["Photos"]);
  const after = await saved(page);
  expect(after.events).toHaveLength(before.events.length);
  expect(after.dayNotes).toEqual(before.dayNotes);
});

test("Grabbing a chip in the last marked row moves the entire selection across months and keeps the copy buffer", async ({ page }) => {
  await button(page, "01-14").click();
  await page.keyboard.press(modifier + "+c");
  await mark(page, "01-09", "01-06");
  const before = await saved(page);
  await dragTo(page, day(page, "01-09").locator("[data-planner-event-id]"), button(page, "02-03"));
  await expect(page.locator(".schedule-planner-drag-ghost")).toContainText("3 Feb");
  expect(await dates(preview(page))).toEqual(["2027-01-31", "2027-02-03"]);
  expect(await saved(page)).toEqual(before);
  await page.mouse.up();
  await expect(preview(page)).toHaveCount(0);
  expect(await dates(selected(page))).toEqual(["2027-01-31", "2027-02-03"]);
  const { events, dayNotes } = await saved(page);
  expect(events).toHaveLength(before.events.length);
  expect(events).toEqual(expect.arrayContaining([
    { ...before.events.find(event => event.id === "match"), date: "2027-01-31" },
    { ...before.events.find(event => event.id === "photos"), date: "2027-01-31" },
    expect.objectContaining({ id: "gym", date: "2027-02-03" }),
  ]));
  expect(dayNotes).toEqual({ "2027-01-31": "Kickoff: 19:00 ET", "2027-01-07": "Bus", "2027-02-03": "Staff" });
  await expect(day(page, "02-03").locator("[data-planner-event-id] strong")).toHaveText(["Training", "Lift"]);
  await page.keyboard.press(modifier + "+z");
  expect(await saved(page)).toEqual(before);
  expect(await dates(selected(page))).toEqual(["2027-01-06", "2027-01-09"]);
  await button(page, "01-18").click();
  await page.keyboard.press(modifier + "+v");
  await expect(day(page, "01-18")).toContainText("Lift");
});

test("Moving an overlapping selection shifts a note-only day and survives reload", async ({ page }) => {
  await mark(page, "01-06", "01-07");
  await dragTo(page, button(page, "01-06"), button(page, "01-07"));
  await page.mouse.up();
  await expect(day(page, "01-08").locator("[data-note-preview]")).toHaveAttribute("data-note-preview", "Bus");
  await reloadPlanner(page);
  await expect(day(page, "01-07").locator("[data-note-preview]")).toHaveAttribute("data-note-preview", "Kickoff: 19:00 ET");
  await expect(day(page, "01-07").locator("[data-planner-event-id] strong")).toHaveText(["Photos", "NCC - Denver"]);
  await expect(day(page, "01-06").locator("[data-note-preview], [data-planner-event-id]")).toHaveCount(0);
});

test("Escape, outside drop and a duplicate in the last destination never move a partial selection", async ({ page }) => {
  await mark(page, "01-06", "01-09");
  const before = await saved(page);
  for (const action of ["escape", "outside", "duplicate"]) {
    await dragTo(page, button(page, "01-06"), button(page, "01-11"));
    await expect(preview(page)).toHaveCount(2);
    if (action === "escape") await page.keyboard.press("Escape");
    if (action === "outside") await page.mouse.move(1, 1);
    await page.mouse.up();
    await expect(preview(page)).toHaveCount(0);
    await expect(page.locator(".schedule-planner-drag-ghost")).toHaveCount(0);
    expect(await saved(page)).toEqual(before);
    await expect(selected(page)).toHaveCount(2);
  }
  await expect(page.locator("#schedulePlannerFeedbackPortal")).toContainText("Nothing moved");
});

test("Alt-dragging a chip copies all marked days across months, preserves the clipboard and undoes once", async ({ page }) => {
  await button(page, "01-14").click();
  await page.keyboard.press(modifier + "+c");
  await mark(page, "01-09", "01-06", "01-07");
  const before = await saved(page);
  await page.keyboard.down("Alt");
  await dragTo(page, day(page, "01-09").locator("[data-planner-event-id]"), button(page, "02-03"));
  await expect(page.locator(".schedule-planner-drag-ghost")).toContainText("Copy 3 days");
  await expect(page.locator("#schedulePlannerGrid")).toHaveCSS("cursor", "copy");
  const targets = ["2027-01-31", "2027-02-01", "2027-02-03"];
  expect(await dates(preview(page))).toEqual(targets);
  expect(await saved(page)).toEqual(before);
  await page.mouse.up();
  await page.keyboard.up("Alt");
  expect(await dates(selected(page))).toEqual(targets);
  const { events, dayNotes } = await saved(page);
  expect(events).toHaveLength(before.events.length + 3);
  expect(new Set(events.map(event => event.id)).size).toBe(events.length);
  for (const id of ["match", "photos", "gym"]) {
    const original = before.events.find(event => event.id === id);
    expect(events).toContainEqual(original);
    const destination = id === "gym" ? { date: targets[2], plannerOrder: 2 } : { date: targets[0] };
    expect(events).toContainEqual({ ...original, ...destination, id: expect.any(String) });
  }
  expect(dayNotes).toEqual({ ...before.dayNotes, "2027-01-31": "Kickoff: 19:00 ET", "2027-02-01": "Bus" });
  await expect(day(page, "01-31").locator("[data-planner-event-id] strong")).toHaveText(["Photos", "NCC - Denver"]);
  await expect(day(page, "02-03").locator("[data-planner-event-id] strong")).toHaveText(["Training", "Lift"]);
  await page.keyboard.press(modifier + "+z");
  expect(await saved(page)).toEqual(before);
  expect(await dates(selected(page))).toEqual(["2027-01-06", "2027-01-07", "2027-01-09"]);
  await button(page, "01-18").click();
  await page.keyboard.press(modifier + "+v");
  await expect(day(page, "01-18")).toContainText("Lift");
});

test("Alt pressed mid-drag copies overlapping days from the original snapshot and merges notes", async ({ page }) => {
  await mark(page, "01-06", "01-07");
  await dragTo(page, button(page, "01-06"), button(page, "01-07"));
  const ghost = page.locator(".schedule-planner-drag-ghost");
  await expect(ghost).toContainText("Move 2 days");
  await page.keyboard.down("Alt");
  await expect(ghost).toContainText("Copy 2 days");
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await reloadPlanner(page);
  await expect(day(page, "01-07").locator("[data-note-preview]")).toHaveAttribute("data-note-preview", "Bus Kickoff: 19:00 ET");
  expect((await saved(page)).dayNotes["2027-01-07"]).toBe("Bus\nKickoff: 19:00 ET");
  await expect(day(page, "01-08").locator("[data-note-preview]")).toHaveAttribute("data-note-preview", "Bus");
  await expect(day(page, "01-08").locator("[data-planner-event-id]")).toHaveCount(0);
  for (const date of ["01-06", "01-07"]) {
    await expect(day(page, date).locator("[data-planner-event-id] strong")).toHaveText(["Photos", "NCC - Denver"]);
  }
});

test("Alt-drag cancels with Escape, skips duplicates and switches back to move on Alt release", async ({ page }) => {
  await mark(page, "01-06", "01-09");
  const before = await saved(page);
  await page.keyboard.down("Alt");
  await dragTo(page, button(page, "01-06"), button(page, "01-11"));
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(preview(page)).toHaveCount(0);
  expect(await saved(page)).toEqual(before);
  await dragTo(page, button(page, "01-06"), button(page, "01-11"));
  await page.mouse.up();
  await expect(day(page, "01-14").locator("[data-planner-event-id]")).toHaveCount(1);
  await expect(day(page, "01-11").locator("[data-planner-event-id]")).toHaveCount(2);
  await dragTo(page, button(page, "01-11"), button(page, "01-15"));
  await page.keyboard.up("Alt");
  await expect(page.locator(".schedule-planner-drag-ghost")).toContainText("Move 2 days");
  await page.mouse.up();
  await expect(day(page, "01-11").locator("[data-planner-event-id], [data-note-preview]")).toHaveCount(0);
  await expect(day(page, "01-15").locator("[data-planner-event-id]")).toHaveCount(2);
  await expect(day(page, "01-18")).toContainText("Lift");
});
