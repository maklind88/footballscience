import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue, parseScheduleDateValue } from "../src/modules/schedule/events.mjs";
import { later } from "../src/modules/sdp/retention.mjs";

test.use({ viewport: { width: 390, height: 844 } });

async function checkMobile(page, dialog, name) {
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SDP_VISUAL_CHECK === "1") {
    await page.screenshot({ path: "/private/tmp/fs-sdp-five-" + name + ".png" });
  }
}

test("A one-line observation defaults to today and can be linked later without retyping", async ({ page }) => {
  const { root, click, dialog, field, save, data, errors } = await setup(page);
  const today = formatScheduleDateValue(new Date());
  const observation = "He let the players find the solution before stepping in.";
  await click("Add observation");
  await field("staffSelector").selectOption(staffId);
  await expect(field("observation")).toBeFocused();
  await expect(dialog.locator("textarea:visible")).toHaveCount(1);
  await expect(field("date")).toHaveValue(today);
  for (const key of ["date", "areaId", "reflection", "question", "attachment"]) await expect(field(key)).toBeHidden();
  await field("observation").fill(observation);
  await checkMobile(page, dialog, "quick");

  const details = dialog.getByText("More details", { exact: true });
  await details.click();
  for (const key of ["date", "areaId", "reflection", "question", "attachment"]) await expect(field(key)).toBeVisible();
  await details.click();
  await expect(field("observation")).toHaveValue(observation);
  expect(data.plans[staffId].version).toBe(0);
  await save("Save observation");
  const [saved] = data.plans[staffId].observations;
  expect(saved).toMatchObject({ observation, date: today, areaId: "", reflection: "", question: "" });
  expect(data.plans[data.actorId].version).toBe(0);

  await root.getByRole("searchbox", { name: "Find staff" }).fill("QA Ass");
  await click("Open profile for QA Assistant");
  await click("Add focus");
  await field("name").fill("Player ownership");
  await save();
  const areaId = data.plans[staffId].areas[0].id;
  await root.getByText(/^Development Passport & history/).first().click();
  await click("Link to focus");
  await expect(dialog).toContainText(observation);
  await field("areaId").selectOption(areaId);
  await save("Link to focus");
  expect(data.plans[staffId].observations).toEqual([{ ...saved, areaId }]);
  expect(errors).toEqual([]);
});

test("The follow-up date and time fit on mobile and clearing the date saves a step without booking", async ({ page }) => {
  const { root, click, dialog, field, data, errors } = await setup(page);
  await root.getByRole("searchbox", { name: "Find staff" }).fill("QA Ass");
  await click("Open profile for QA Assistant");
  await click("Start conversation");
  await click("Finish conversation", dialog);

  const meeting = parseScheduleDateValue(await field("date").inputValue());
  const nextYear = meeting.getFullYear() + 1;
  const next = nextYear + "-01-15";
  const step = "Show one example at training.";
  await field("myStep").fill(step);
  await dialog.locator("[data-book-next]").check();
  await field("nextDate").fill(next);
  const date = dialog.getByLabel("Next conversation date");
  const time = dialog.getByLabel("Next conversation time");
  await expect(date).toHaveValue(next);
  await time.fill("14:00");
  await expect(time).toHaveValue("14:00");
  expect((await time.boundingBox()).y).toBe((await date.boundingBox()).y);
  const booked = dialog.getByRole("button", { name: "Complete conversation", exact: true });
  await expect(booked).toBeVisible();
  await expect(field("stepDue")).toBeHidden();
  await checkMobile(page, dialog, "finish");

  await page.setViewportSize({ width: 320, height: 640 });
  await checkMobile(page, dialog, "narrow");
  await field("nextDate").fill("");
  await expect(time).toBeHidden();
  await expect(booked).toHaveCount(0);
  const finish = dialog.getByRole("button", { name: "Complete without booking", exact: true });
  await expect(finish).toBeVisible();
  await expect(field("stepDue")).toBeVisible();
  await field("stepDue").fill(next);
  expect(data.plans[staffId].version).toBe(0);
  await finish.click();
  await expect(dialog).toHaveCount(0);
  await expect(root.locator(".sd-recap-saved")).toHaveText("Conversation saved");
  await expect(root.locator(".sd-recap-facts")).toContainText(step);
  const plan = data.plans[staffId];
  expect(plan.version).toBe(1);
  expect(plan.meetings).toHaveLength(1);
  expect(plan.meetings[0]).toMatchObject({ status: "completed", nextDate: "" });
  expect(plan.commitments).toHaveLength(1);
  expect(plan.commitments[0]).toMatchObject({ action: step, owner: "manager", dueDate: next, meetingId: plan.meetings[0].id });
  expect(errors).toEqual([]);
});

test("A busy Today keeps the booking visible and reuses the next appointment", async ({ page }) => {
  const { root, click, dialog, field, data, save, errors } = await setup(page);
  const now = new Date();
  const day = offset => {
    const date = new Date(now);
    date.setDate(date.getDate() + offset);
    return formatScheduleDateValue(date);
  };
  const booking = (id, offset) => ({ id, date: day(offset), templateId: "monthly", status: "scheduled",
    time: offset ? "16:30" : "10:00", duration: 15, areaId: "" });
  data.plans[staffId] = { version: 1, meetings: [booking("today", 0), booking("later", 7)],
    commitments: Array.from({ length: 4 }, (_, i) => ({ id: "step" + i, status: "open", owner: "staff",
      dueDate: day(-i - 1), action: "Watch clip " + i })) };
  await click("Refresh");
  await expect(root.locator(".sd-day-card").getByRole("button", { name: "Start conversation", exact: true })).toBeVisible();
  await click("Today (5)");
  await expect(root.getByText("Show 2 more", { exact: true })).toBeVisible();
  await root.getByRole("searchbox", { name: "Find staff" }).fill("QA Ass");
  await click("Open profile for QA Assistant");
  await expect(root.locator(".sd-portrait dt")).toHaveText(["Ambition", "Super Strength", "Current Focus", "Next Step"]);
  const more = root.getByLabel("More options", { exact: true });
  await more.click();
  await expect(root.getByRole("button", { name: "Open meeting" })).toBeVisible();
  await checkMobile(page, root, "options");
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
  await expect(root.getByRole("button", { name: "Open meeting" })).toBeHidden();
  await click("Start conversation");
  await click("Finish conversation", dialog);
  await dialog.locator("[data-book-next]").check();
  await expect(field("nextDate")).toHaveValue(day(7));
  await expect(dialog.getByText(/Already scheduled/)).toBeVisible();
  const time = field("nextTime");
  await expect(time).toHaveValue("16:30");
  await expect(time).toBeDisabled();
  await field("nextDate").fill(day(8));
  await expect(time).toHaveValue("10:00");
  await time.fill("13:45");
  await field("nextDate").fill(day(7));
  await expect(time).toBeDisabled();
  await expect(time).toHaveValue("16:30");
  await field("nextDate").fill(day(9));
  await expect(time).toHaveValue("13:45");
  await field("nextDate").fill(day(7));
  await checkMobile(page, dialog, "booked");
  await save("Complete conversation");
  await expect(root.locator(".sd-recap-facts")).toContainText("16:30");
  expect(data.plans[staffId].meetings).toHaveLength(2);
  expect(data.plans[staffId].meetings.find(m => m.id === "later")).toEqual(booking("later", 7));
  await click("View profile");
  await click("Follow up");
  await expect(dialog).toContainText("Watch clip 3");
  expect(errors).toEqual([]);
});

test("Today shows my work once and becomes quiet after the last follow-up", async ({ page }) => {
  const { root, click, data, dialog, save, errors } = await setup(page);
  const agenda = root.locator(".sd-day");
  const caughtUp = agenda.getByRole("heading", { name: "Nothing due today" });
  const filter = agenda.getByRole("combobox", { name: "Filter agenda" });
  await expect(root.locator(".sd-welcome")).toBeVisible();
  await expect(agenda.locator(".sd-empty, details, .sd-row")).toHaveCount(0);
  await expect(root.getByRole("searchbox", { name: "Find staff" })).toHaveCount(1);
  await expect(root.getByRole("combobox", { name: "Open a profile" })).toHaveCount(0);
  await expect(root.getByText(/Staff without a plan|Team summary|My leadership/)).toHaveCount(0);

  const today = formatScheduleDateValue(new Date());
  const task = (id, offset, owner = "manager") => ({ id, status: "open", owner, managerId: data.actorId,
    action: id, dueDate: later(today, offset) });
  data.plans[staffId] = { version: 1, commitments: [
    task("Bring video", 0), task("Review notes", -1, "shared"), task("Watch training", 1), task("Meet again", 12),
  ] };
  await click("Refresh");
  await click("Today (2)");
  await expect(agenda.locator(".sd-row:visible")).toHaveCount(2);
  await expect(agenda.locator(".sd-row").first()).toContainText("Overdue");
  await expect(agenda.getByText(/My commitment · Review notes/)).toHaveCount(1);
  await expect(agenda.getByText("My commitment · Bring video", { exact: true })).toHaveCount(1);
  await checkMobile(page, root, "today");
  await filter.selectOption("review");
  await expect(agenda).toContainText("Nothing matches this filter.");
  await expect(caughtUp).toHaveCount(0);
  await expect(filter).toBeFocused();
  await filter.selectOption("mine");
  await expect(agenda.locator(".sd-row:visible")).toHaveCount(4);
  await filter.selectOption({ label: "All" });
  for (const action of ["Review notes", "Bring video"]) {
    await expect(caughtUp).toHaveCount(0);
    const toggle = agenda.locator('[data-action="toggleDay"]');
    if (await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
    await agenda.locator(".sd-row").filter({ hasText: "My commitment · " + action }).click();
    await expect(root.locator(".sd-day-card h2").last()).toHaveText(action);
    await click("Follow up");
    await expect(dialog).toHaveAccessibleName("Follow up");
    await expect(dialog).toContainText(action);
    await save();
  }
  await expect(caughtUp).toBeVisible();
  await expect(agenda.locator(".sd-row:visible")).toHaveCount(0);
  await expect(agenda.locator("summary")).toHaveText(["Next 7 days · 1", "Later · 1"]);
  await checkMobile(page, root, "clear");
  await agenda.getByText("Next 7 days · 1").click();
  await expect(agenda.getByText("My commitment · Watch training")).toBeVisible();
  expect(data.plans[staffId].commitments.map(c => c.status)).toEqual(["completed", "completed", "open", "open"]);
  expect(errors).toEqual([]);
});

test("Today links to staff missing a first conversation and restores the list after a profile", async ({ page }) => {
  const {root, click, data, errors} = await setup(page);
  const today = formatScheduleDateValue(new Date());
  const booked = "33333333-3333-4333-8333-333333333333";
  data.staff.push({ ...data.staff[0], id: booked, name: "Already booked" });
  data.plans[booked] = { version: 1, meetings: [
    { id: "later", date: later(today, 2), time: "10:00", templateId: "monthly", duration: 30, status: "scheduled" },
  ] };
  await click("Refresh");
  await expect(root.getByText("Nothing due today")).toBeVisible();
  await click("1 waiting for a first conversation");
  const rows = root.locator('button.sd-columns[data-action="person"]');
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("QA Assistant");
  const search = root.getByRole("searchbox", {name:"Find staff"});
  await search.fill("Ass");
  await rows.click();
  await click("‹ Staff");
  await expect(search).toHaveValue("Ass");
  await expect(root.locator('[name="follow"]')).toHaveValue("first");
  await expect(rows).toHaveCount(1);
  await click("Today");
  await click("Staff");
  await expect(search).toHaveValue("");
  await expect(rows).toHaveCount(3);
  expect(errors).toEqual([]);
});
