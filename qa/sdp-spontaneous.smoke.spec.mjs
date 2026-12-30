import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue } from "../src/modules/schedule/events.mjs";

// Match the fixture server's local calendar day and control the browser clock separately.
test.use({ timezoneId: "UTC" });
const today = formatScheduleDateValue(new Date());
const at = time => new Date(today + "T" + time + ":00Z");

test("A spontaneous Today conversation uses the actual start and finish without booking another meeting", async ({ page }) => {
  await page.clock.setFixedTime(at("16:40"));
  const { click, dialog, save, data, errors } = await setup(page);
  await click("Start conversation with QA Assistant");
  await expect(dialog.locator(".sd-live-question")).toBeVisible();
  await page.clock.setFixedTime(at("17:03"));
  await click("Finish conversation", dialog);
  await expect(dialog.locator("[data-book-next]")).not.toBeChecked();
  await expect(dialog.locator("[data-next-slot]")).toBeHidden();
  // Reviewing the agreement should not extend the time spent in conversation.
  await page.clock.setFixedTime(at("17:06"));
  await save("Complete without booking");
  expect(data.plans[staffId].meetings).toEqual([
    expect.objectContaining({ date: today, time: "16:40", duration: 23, status: "completed", nextDate: "" }),
  ]);
  expect(errors).toEqual([]);
});

test("Scheduling from Today waits for an explicit recipient and saves only to that person's plan", async ({ page }) => {
  const { click, dialog, field, save, data, errors } = await setup(page);
  await click("Schedule meeting");
  await expect(field("staffSelector")).toHaveValue("");
  await expect(field("date")).toBeHidden();
  await expect(dialog.getByRole("button", { name: "Save", exact: true })).toBeHidden();
  await field("staffSelector").selectOption(data.actorId);
  await expect(field("date")).toBeVisible();
  await field("time").fill("15:25");
  await save();
  expect(data.plans[data.actorId].meetings).toEqual([
    expect.objectContaining({ time: "15:25", status: "scheduled" }),
  ]);
  expect(data.plans[staffId]).toEqual({ version: 0 });
  expect(errors).toEqual([]);
});

test("Starting from a booked Today card preserves the appointment time and duration", async ({ page }) => {
  await page.clock.setFixedTime(at("16:40"));
  const { click, root, dialog, save, data, errors } = await setup(page);
  const booking = { id: "booked", date: today, time: "16:35", duration: 30, templateId: "monthly", status: "scheduled" };
  data.plans[staffId] = { version: 1, meetings: [booking] };
  await click("Refresh");
  await click("Start conversation", root.locator(".sd-day-card"));
  await expect(dialog.locator(".sd-live-question")).toBeVisible();
  await page.clock.setFixedTime(at("17:03"));
  await click("Finish conversation", dialog);
  await expect(dialog.locator("[data-book-next]")).not.toBeChecked();
  await save("Complete without booking");
  expect(data.plans[staffId].meetings).toEqual([
    expect.objectContaining({ ...booking, status: "completed", nextDate: "" }),
  ]);
  expect(errors).toEqual([]);
});

test("Pauses and review time stay out of short conversations", async ({page}) => {
  await page.clock.setFixedTime(at("16:00"));
  const {click, dialog, data, save} = await setup(page);
  await click("Start conversation with QA Assistant");
  await page.clock.setFixedTime(at("16:01"));
  await click("Pause", dialog);
  await page.clock.setFixedTime(at("16:30"));
  await click("Resume conversation");
  await page.clock.setFixedTime(at("16:31"));
  await click("Finish conversation", dialog);
  await page.clock.setFixedTime(at("16:45"));
  await click("Back to notes", dialog);
  await page.clock.setFixedTime(at("16:46"));
  await click("Finish conversation", dialog);
  await save("Complete without booking");
  expect(data.plans[staffId].meetings[0]).toMatchObject({time:"16:00",duration:3});
});
