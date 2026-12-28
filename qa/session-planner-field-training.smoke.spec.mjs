import { expect, test } from "@playwright/test";

const scheduleKey = "football-schedule-v1";
const plannerKey = "football-session-planner-v3";

test("Lift stays out of the field session title, week markers and printed coach sheet", async ({ page }) => {
  const liftDay = "2027-01-07";
  const twoEvents = "2027-01-08";
  const combined = "2027-01-09";
  const savedDay = "2027-01-10";
  const block = { id: "press", title: "Press after losing the ball", label: "Block 1", minutes: 15, diagram: "empty" };
  const events = [
    [liftDay, "Lift", "08:00"],
    [twoEvents, "Lift", "08:00"],
    [twoEvents, "Team training", "10:00"],
    [combined, "Training/IDP + Lift", "11:00"],
    [savedDay, "Lift", "08:00"],
    [savedDay, "Training", "10:30"],
    ["2027-01-14", "Lift (Home)", "08:00"],
  ].map(([date, title, time], index) => ({ id: "activity-" + index, date, title, time, type: "training" }));
  const session = { id: "saved", date: savedDay, title: "Lift", selectedBlockId: block.id, blocks: [block] };
  const entries = {
    [scheduleKey]: JSON.stringify({ selectedDate: liftDay, events }),
    [plannerKey]: JSON.stringify({ selectedDate: liftDay, sessions: { [savedDay]: session } }),
  };
  await page.clock.setFixedTime(new Date("2027-01-07T16:00:00Z"));
  await page.addInitScript(data => {
    for (const [key, value] of Object.entries(data)) localStorage.setItem(key, value);
  }, entries);
  await page.goto("/?workspace=session-planner");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.body.dataset.appReady === "true");
  // The Schedule boot migration adds calendar preferences and default fields.
  const readStorage = () => page.evaluate(keys =>
    Object.fromEntries(keys.map(key => [key, localStorage.getItem(key)])), Object.keys(entries));
  const before = await readStorage();
  expect(JSON.parse(before[scheduleKey]).events).toEqual(expect.arrayContaining(events.map(event => expect.objectContaining(event))));
  expect(before[plannerKey]).toBe(entries[plannerKey]);
  const root = page.locator("#sessionPlannerWorkspace");
  const dateButton = date => page.locator('[data-session-date="' + date + '"]');
  const title = root.locator(".session-overview-title");
  const empty = root.locator(".session-block-empty");
  await expect(dateButton(liftDay)).toHaveClass(/is-active/);
  await expect(dateButton(liftDay)).not.toHaveClass(/has-session/);
  await expect(title).toHaveText("Session");
  await expect(empty).toHaveText("No exercises planned");

  await page.getByRole("button", { name: "Next week", exact: true }).click();
  await expect(dateButton("2027-01-14")).toBeVisible();
  await expect(dateButton("2027-01-14")).not.toHaveClass(/has-session/);
  await page.getByRole("button", { name: "Previous week", exact: true }).click();
  await expect(dateButton(liftDay)).toBeVisible();
  await expect(dateButton(liftDay)).not.toHaveClass(/has-session/);
  await expect(dateButton(twoEvents)).toHaveClass(/has-session/);
  await dateButton(twoEvents).click();
  await expect(title).toHaveText("Team training");
  await expect(empty).toContainText("Scheduled");
  await expect(dateButton(combined)).toHaveClass(/has-session/);
  await dateButton(combined).click();
  await expect(title).toHaveText("Training/IDP");

  await dateButton(savedDay).click();
  await expect(title).toHaveText("Training");
  await expect(root.locator(".session-block-button")).toContainText(block.title);
  await root.locator("[data-session-open-print]").click();
  const sheet = page.getByRole("dialog", { name: "Print session", exact: true });
  await expect(sheet.locator(".sheet-heading").first()).toBeVisible();
  await expect(sheet.locator(".sheet-heading").first()).toContainText("Training");
  await expect(sheet).not.toContainText("Lift");
  await expect(sheet).toContainText(block.title);
  expect(await readStorage()).toEqual(before);
});
