import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";

test.use({ timezoneId: "America/New_York" });
const date = "2027-01-02";
const entries = [
  { title: "Team training", start: "09:30", end: "10:45", audience: "STAFF", location: "Pitch 1" },
  { title: "Video review", start: "11:00", end: "11:30", audience: "TEAM" },
  { title: "Private event", start: "11:40", end: "12:00", audience: "PRIVATE" },
];
const agenda = (date, entries) => ({ json: { ok: true, enabled: true, date, entries, timeZone: "America/New_York" } });

async function openBooking(page, respond) {
  await page.clock.setFixedTime(new Date(date + "T09:00:00-05:00"));
  await page.route("**/api/schedule-agenda**", route => {
    const request = route.request();
    const params = new URL(request.url()).searchParams;
    expect(request.method()).toBe("GET");
    expect([...params.keys()]).toEqual(["date"]);
    return respond(route, params.get("date"));
  });
  const ui = await setup(page);
  await ui.click("Conversations");
  await ui.click("Schedule meeting");
  await ui.field("staffSelector").selectOption(staffId);
  return { ...ui, day: ui.dialog.getByRole("complementary", { name: "Day schedule", includeHidden: true }) };
}

test("The day stays alongside the booking and using a gap changes only the proposed time until Save", async ({ page }) => {
  await page.setViewportSize({ width: 1467, height: 812 });
  const { day, dialog, field, data, save, errors } = await openBooking(page, (route, d) => route.fulfill(agenda(d, entries)));
  await expect(day).toContainText("Overlaps Team training");
  await expect(day).toContainText("Pitch 1");
  await expect(day).not.toContainText("Private event");
  const selection = day.locator("[data-slot=selected]");
  await expect(selection).toContainText("10:00–10:45");
  const form = dialog.locator("form");
  for (const width of [1467, 1024]) {
    await page.setViewportSize({ width, height: 763 });
    const left = await form.boundingBox(), right = await day.boundingBox();
    expect(left.x + left.width).toBeLessThan(right.x);
    expect(Math.abs(left.y - right.y)).toBeLessThan(2);
    expect(right.x + right.width).toBeLessThan(width);
    await form.evaluate(f => { f.scrollTop = f.scrollHeight; });
    expect((await day.boundingBox()).y).toBe(right.y);
    await form.evaluate(f => { f.scrollTop = 0; });
  }
  await field("templateId").selectOption("monthly");
  await expect(selection).toContainText("10:00–10:15");
  await expect(day.getByRole("button", { name: "Use 10:45" })).toHaveText("10:45");
  await expect(day.getByRole("button", { name: "Use 11:00" })).toHaveCount(0);
  await field("duration").fill("45");
  await expect(day.getByRole("button", { name: "Use 10:45" })).toHaveCount(0);
  await day.getByRole("button", { name: "Use 11:30" }).click();
  await expect(field("time")).toHaveValue("11:30");
  await expect(day.getByRole("button", { name: "Use 11:30" })).toHaveAttribute("aria-pressed", "true");
  await expect(selection).toContainText("11:30–12:15");
  await expect(day).not.toContainText("Overlaps");
  expect(data.plans[staffId].version).toBe(0);
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    expect((await day.boundingBox()).y).toBeGreaterThan((await field("time").boundingBox()).y);
    for (const panel of [dialog, day, day.locator("ol")]) {
      expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
  }
  await save();
  expect(data.plans[staffId].meetings[0]).toMatchObject({ date, time: "11:30", duration: 45, templateId: "monthly" });
  expect(JSON.stringify(data.plans)).not.toMatch(/Team training|Pitch 1|Video review/);
  expect(errors).toEqual([]);
});

test("Changing day, lost calendar access and Conversation Mode clear the previous agenda", async ({ page }) => {
  const { day, dialog, field, click, errors } = await openBooking(page, (route, d) => {
    if (d === "2027-01-04") return route.fulfill({ status: 403, json: {} });
    return route.fulfill(agenda(d, d === date ? entries : []));
  });
  await expect(day).toContainText("Team training");
  await field("date").fill("2027-01-03");
  await expect(day).toContainText("Sunday 3 January");
  await expect(day).toContainText("No other events");
  await expect(day).not.toContainText("Team training");
  await field("date").fill("2027-01-04");
  await expect(day).toContainText("Team agenda unavailable");
  await expect(day.getByRole("button")).toHaveCount(0);
  await field("date").fill("");
  await expect(day).toContainText("Choose a meeting date");
  await field("date").fill(date);
  await expect(day).toContainText("Team training");
  const settings = dialog.locator("[data-booking-settings] > summary");
  await settings.click();
  await expect(day).toBeHidden();
  await expect(day).toBeEmpty();
  await settings.click();
  await expect(day).toContainText("Team training");
  await click("Conversation Mode", dialog);
  await expect(dialog.locator(".sd-live-question")).toBeVisible();
  await expect(day).toBeHidden();
  await expect(day).toBeEmpty();
  expect(errors).toEqual([]);
});

test("Editing a booking excludes itself, masks others and discards late results after a date change", async ({ page }) => {
  await page.clock.setFixedTime(new Date(date + "T09:00:00-05:00"));
  let release;
  const delayed = new Promise(resolve => { release = resolve; });
  await page.route("**/api/schedule-agenda**", async route => {
    const d = new URL(route.request().url()).searchParams.get("date");
    if (d === "2027-01-03") await delayed;
    await route.fulfill(agenda(d, d === "2027-01-03" ? entries : []));
  });
  const { data, root, dialog, click, field, errors } = await setup(page);
  const meeting = { id: "existing", date, status: "scheduled", time: "10:00", duration: 45, templateId: "initial" };
  data.plans[staffId] = { version: 1, meetings: [meeting] };
  data.plans[data.actorId] = { version: 1, meetings: [
    { ...meeting, id: "other", time: "11:00", notes: "Personal reminder" },
  ] };
  const old = await root.locator(".sd-content").elementHandle();
  await click("Refresh");
  await old.waitForElementState("hidden");
  await click("Conversations");
  await root.locator('.sd-meeting-link[data-ref="existing"]').click();
  const day = dialog.locator(".sd-booking-day");
  await expect(day.locator("li")).toHaveCount(2);
  await expect(day).toContainText("SDP meeting");
  await expect(day).not.toContainText(/QA Manager|Personal reminder|Overlaps/);
  await expect(day.getByRole("button", { name: "Use 10:00" })).toHaveAttribute("aria-pressed", "true");
  await field("time").fill("10:45");
  await expect(day).toContainText("Overlaps SDP meeting");
  await expect(day.getByRole("button", { name: "Use 11:45" })).toHaveText("11:45");
  await expect(day.getByRole("button", { name: "Use 11:30" })).toHaveCount(0);
  const pending = page.waitForRequest("**/api/schedule-agenda?date=2027-01-03");
  await field("date").fill("2027-01-03");
  await pending;
  await field("date").fill("2027-01-04");
  await expect(day).toContainText("No other events");
  release();
  await expect(day).toContainText("Monday 4 January");
  await expect(day.locator("li")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("The picker works without a conflict, follows duration and opens at the relevant time after a day change", async ({ page }) => {
  const { day, dialog, field, data, errors } = await openBooking(page, (route, d) =>
    route.fulfill(agenda(d, d === date ? entries : [])));
  const grid = day.getByRole("toolbar");
  const choice = time => grid.getByRole("button", { name: "Use " + time, exact: true });
  await field("date").fill("2027-01-03");
  await expect(grid.getByRole("button")).toHaveCount(94);
  await expect(choice("10:00")).toHaveAttribute("aria-pressed", "true");
  await expect(grid.locator('[tabindex="0"]')).toHaveCount(1);
  const initial = await grid.evaluate(node => node.scrollTop);
  await day.getByRole("button", { name: "Later times" }).click();
  await expect.poll(() => grid.evaluate(node => node.scrollTop)).toBeGreaterThan(initial);
  await day.getByRole("button", { name: "Earlier times" }).click();
  await expect.poll(async () => Math.abs(await grid.evaluate(node => node.scrollTop) - initial)).toBeLessThan(2);
  await choice("10:00").focus();
  await page.keyboard.press("ArrowDown");
  await expect(choice("11:00")).toBeFocused();
  await page.keyboard.press("End");
  await expect(choice("23:15")).toBeFocused();
  await expect(field("time")).toHaveValue("10:00");
  await page.keyboard.press("Enter");
  await expect(field("time")).toHaveValue("23:15");
  await expect(day.locator("[data-slot=selected]")).toContainText("23:15–24:00");
  await expect(choice("23:15")).toHaveAttribute("aria-pressed", "true");
  await field("time").fill("10:00");
  await field("date").fill(date);
  await expect(day).toContainText("Overlaps Team training");
  await expect(choice("11:30")).toBeInViewport({ ratio: 0.95 });
  await expect(choice("09:00")).toHaveCount(0);
  await field("duration").fill("15");
  await expect(choice("09:15")).toHaveCount(1);
  await field("duration").fill("");
  await expect(grid).toHaveCount(0);
  await field("duration").fill("30");
  await page.setViewportSize({ width: 375, height: 730 });
  await choice("11:45").click();
  await expect(field("time")).toHaveValue("11:45");
  await expect(dialog).toBeVisible();
  await expect(day.locator("[data-slot=selected]")).toContainText("11:45–12:15");
  await expect(choice("11:45")).toBeFocused();
  expect(data.plans[staffId].version).toBe(0);
  expect(errors).toEqual([]);
});

test("An expired start cannot be picked from a dialog left open", async ({ page }) => {
  const { day, field, data, errors } = await openBooking(page, (route, d) => route.fulfill(agenda(d, [])));
  const expired = day.getByRole("button", { name: "Use 09:15" });
  await expect(expired).toHaveCount(1);
  await page.clock.setFixedTime(new Date(date + "T09:17:00-05:00"));
  await expired.click();
  await expect(expired).toHaveCount(0);
  await expect(field("time")).toHaveValue("10:00");
  await day.getByRole("button", { name: "Use 09:30" }).click();
  await expect(field("time")).toHaveValue("09:30");
  expect(data.plans[staffId].version).toBe(0);
  expect(errors).toEqual([]);
});
