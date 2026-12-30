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

const morning = {id:"am",templateId:"monthly",date:today,time:"09:30",duration:25,status:"completed",notes:"Earlier notes"};
async function withMeetings(page, meetings, time="16:40") {
  await page.clock.setFixedTime(at(time));
  const ui=await setup(page);
  ui.data.plans[staffId]={version:1, meetings};
  await ui.click("Refresh");
  await expect(ui.root.locator(".sd-dashboard")).toBeVisible();
  return ui;
}

test("A second conversation on the same day saves independently with its own recap",async({page})=>{
  const {root, click, dialog, field, save, data, errors}=await withMeetings(page,[morning]);
  await root.getByRole("searchbox",{name:"Find staff"}).fill("Assistant");
  await click("Start conversation with QA Assistant");
  await field("notes").fill("After training");
  await page.clock.setFixedTime(at("16:58"));
  await click("Finish conversation",dialog);
  await dialog.locator("[data-more-outcome] > summary").click();
  await field("decisions").fill("Keep the warm-up.");
  await save("Complete without booking");
  await expect(root.locator(".sd-recap-facts dd")).toHaveText(["Keep the warm-up."]);
  expect(data.plans[staffId].meetings).toEqual([morning,expect.objectContaining({
    date:today,templateId:"monthly",time:"16:40",duration:18,notes:"After training",status:"completed"
  })]);
  expect(errors).toEqual([]);
});

test("Existing slot is visible before save and opens the actual booking from Today",async({page})=>{
  const next = new Date(today+"T12:00:00Z");
  next.setUTCDate(next.getUTCDate()+14);
  const booked={...morning,status:"scheduled",date:next.toISOString().slice(0,10),time:"15:30"};
  const {click, dialog, field, data, errors}=await withMeetings(page,[booked]);
  await click("Schedule meeting");
  await field("staffSelector").selectOption(staffId);
  await expect(dialog.locator("[data-slot-warning]")).toContainText("15:30");
  await click("Save",dialog);
  expect(data.plans[staffId].version).toBe(1);
  await click("Open meeting",dialog);
  await expect(field("time")).toHaveValue("15:30");
  await expect(field("notes")).toHaveValue("Earlier notes");
  await expect(dialog.locator("[data-slot-warning]")).toBeHidden();
  expect(errors).toEqual([]);
});

test("A real overlap is caught before starting and a manual correction retains notes",async({page})=>{
  const {root,click,dialog,field,save,data,errors}=await withMeetings(page,[morning],"09:40");
  await root.getByRole("searchbox",{name:"Find staff"}).fill("Assistant");
  await click("Start conversation with QA Assistant");
  await expect(dialog.locator("[data-slot-warning]")).toContainText("09:30");
  await expect(dialog.locator("[data-live-view]")).toBeHidden();
  await field("notes").fill("Keep this");
  await field("time").fill("09:55");
  await field("time").blur();
  await expect(dialog.locator("[data-slot-warning]")).toBeHidden();
  await click("Conversation Mode",dialog);
  await expect(field("notes")).toHaveValue("Keep this");
  await click("Finish conversation",dialog);
  await save("Complete without booking");
  expect(data.plans[staffId].meetings[1]).toMatchObject({time:"09:55",notes:"Keep this"});
  expect(errors).toEqual([]);
});

test("A later appointment today stays next when a morning booking is still open",async({page})=>{
  const earlier={...morning,status:"scheduled"};
  const later={...earlier,id:"pm",templateId:"initial",time:"15:30"};
  const {root,click,dialog,field}=await withMeetings(page,[earlier,later],"13:20");
  await expect(root.locator(".sd-day-card")).toContainText("15:30");
  await expect(root.locator(".sd-day")).toContainText("09:30");
  await click("Staff");
  const row=root.getByRole("button",{name:/QA Assistant/});
  await expect(row).toContainText("15:30");
  await row.click();
  await root.getByLabel("More options",{exact:true}).click();
  await click("Prepare conversation");
  await expect(field("time")).toHaveValue("15:30");
  await click("Close",dialog);
});
