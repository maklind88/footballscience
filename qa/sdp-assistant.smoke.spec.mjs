import { test, expect } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue } from "../src/modules/schedule/events.mjs";
import { later } from "../src/modules/sdp/retention.mjs";

const today = formatScheduleDateValue(new Date());
const due = later(today, 2), date = later(today, 14);
async function draft(page, example) {
  const ui = await setup(page);
  const { click, dialog, field } = ui;
  await click("Start conversation with QA Assistant");
  await field("notes").fill("Keep this written note.");
  await click("Record", dialog);
  await expect(dialog.getByLabel("Spoken language")).toHaveCount(0);
  await click("Use text instead", dialog);
  await dialog.getByLabel("Temporary transcript").fill(example);
  await click("Finish conversation", dialog);
  await expect(dialog.getByLabel("Suggested summary")).toBeVisible();
  return ui;
}

test("Swedish discussion becomes reviewed notes, approved decision, assigned step and follow-up only", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date(today + "T11:00:00"));
  const { click, dialog, field, save, data, errors, root } = await draft(page,
    "Hur gick passet? Spelarna ledde genomgången. Vi bestämde att behålla upplägget. Jag skickar klippen om 2 dagar. " +
    "Vi kanske ska flytta passet. Vi ska boka planen i morgon. Vi ses den " + date + " klockan 14:30.");
  await expect(dialog.getByRole("heading", {name: "What we agreed"})).toBeVisible();
  await expect(dialog.locator("[data-suggested-step]")).toHaveCount(2);
  await expect(dialog.locator("[data-suggested-step]").first().getByLabel("Responsible")).toBeVisible();
  await expect(dialog.locator("[data-suggested-step]").first().getByLabel("Agreed action")).toBeEditable();
  await expect(dialog.locator("[data-book-label]")).toContainText("14:30");
  await expect(dialog.locator("[data-book-next]")).not.toBeChecked();
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({path:"/private/tmp/fs-sdp-ux-draft.png"});
  await expect(field("myStep")).toBeHidden();
  await dialog.locator("[data-manual-steps] summary").click();
  await expect(field("myStep")).toBeVisible();
  await dialog.locator("[data-manual-steps] summary").click();
  await expect(field("nextDate")).toHaveValue("");
  const step = dialog.locator("[data-suggested-step]").first();
  await step.getByRole("checkbox").check();
  await expect(step.getByLabel("Responsible")).toHaveValue("");
  await expect(step.getByLabel("Due date")).toHaveValue(due);
  await click("Approve & save", dialog);
  await expect(dialog.getByRole("alert")).toContainText("responsible person");
  expect(data.plans[staffId].version).toBe(0);
  await expect(step.getByLabel("Responsible")).toBeFocused();
  await step.getByLabel("Responsible").selectOption("staff");
  await expect(dialog.locator("[data-error]")).toBeEmpty();
  await step.getByLabel("Agreed action").fill("Skicka klippen");
  await dialog.locator("[data-decision]").check();
  await dialog.locator("[data-book-next]").click();
  await expect(field("nextDate")).toHaveValue(date);
  await expect(field("nextTime")).toHaveValue("14:30");
  await dialog.getByLabel("Suggested summary").fill("Spelarna ledde genomgången.");
  await click("Back to notes", dialog);
  await click("Finish conversation", dialog);
  await expect(step.getByLabel("Agreed action")).toHaveValue("Skicka klippen");
  // A textarea retains the initial suggestion in its defaultValue even after editing.
  await expect(step.locator("textarea")).toHaveCount(1);
  await expect(step.getByText("Jag skickar klippen om 2 dagar.").and(step.locator(":not(textarea)"))).toHaveCount(0);
  await expect(dialog.locator("[data-assistant-review], .sd-assistant-review")).toHaveCount(1);
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SDP_VISUAL_CHECK) {
    await page.screenshot({path:"/private/tmp/fs-sdp-ai-reviewed.png"});
    await page.setViewportSize({width:1280, height:860});
    await page.screenshot({path:"/private/tmp/fs-sdp-review-desktop.png"});
    await page.setViewportSize({width:390, height:844});
  }
  await save("Approve & save");
  const plan = data.plans[staffId];
  expect(plan.meetings).toHaveLength(2);
  expect(plan.meetings.find(m => m.status === "scheduled")).toMatchObject({date,time:"14:30"});
  expect(plan.meetings.find(m => m.status === "completed")).toMatchObject({
    notes: "Keep this written note.\n\nSpelarna ledde genomgången.", decisions: "Vi bestämde att behålla upplägget.",
  });
  expect(plan.commitments).toHaveLength(1);
  expect(plan.commitments[0]).toMatchObject({action:"Skicka klippen",dueDate:due,owner:"staff"});
  expect(JSON.stringify(plan)).not.toContain("boka planen");
  expect(JSON.stringify(plan)).not.toContain("Hur gick passet");
  const recap = root.locator(".sd-recap-facts");
  await expect(recap).toContainText("Vi bestämde att behålla upplägget.");
  await expect(recap).toContainText("Skicka klippen");
  await expect(recap).toContainText("14:30");
  await expect(recap).not.toContainText(/Keep this written note|Spelarna ledde|boka planen/);
  await click("Back to Today");
  // The next conversation starts after the saved one, never in the same minute.
  await page.clock.setFixedTime(new Date(today + "T11:15:00"));
  await root.getByRole("searchbox", { name: "Find staff" }).fill("QA Assistant");
  await click("Start conversation with QA Assistant");
  await expect(dialog.locator(".sd-live-question")).toContainText("Skicka klippen");
  const prior = dialog.locator(".sd-last-time");
  await expect(prior).toContainText("QA · Open");
  await expect(prior).toContainText("Skicka klippen");
  await expect(prior).toContainText("Vi bestämde att behålla upplägget.");
  await expect(prior).not.toContainText("boka planen");
  await expect(dialog.locator(".sd-agreements")).toBeHidden();
  await click("Next question", dialog);
  await expect(prior).toBeHidden();
  await dialog.locator(".sd-agreements summary").click();
  await expect(dialog.locator(".sd-agreements")).toContainText("Open · Staff · Due " + due, {useInnerText:true});
  await click("Previous", dialog);
  await expect(prior).toBeVisible();
  expect(errors).toEqual([]);
});

test("No extra booking, decisions or commitments from proposals without confirmation", async ({page}) => {
  const {dialog,save,data,errors} = await draft(page,
    "How did it go? Players led the review. We agreed on a new routine. I will send video tomorrow. Let's meet again on " +
    date + " at 09:30. <img src=x onerror=alert(1)>.");
  await expect(dialog.locator(".sd-assistant-review img, .sd-review-source img")).toHaveCount(0);
  await dialog.getByLabel("Suggested summary").fill("Agreed text only");
  await save("Approve & save");
  const plan = data.plans[staffId];
  expect(plan.meetings).toHaveLength(1);
  expect(plan.meetings[0]).toMatchObject({nextDate:"",decisions:"",notes:"Keep this written note.\n\nAgreed text only"});
  expect(plan.commitments).toEqual([]);
  expect(errors).toEqual([]);
});

test("Changing the transcript replaces unapproved actions and removes an outdated suggested booking", async ({page}) => {
  const {dialog, click, field, save, data, errors} = await draft(page,
    "Jag skickar klippen i morgon. Vi ses den " + date + " klockan 14:30.");
  await dialog.locator("[data-book-next]").click();
  await dialog.locator("[data-accept-step]").check();
  await click("Back to notes", dialog);
  await field("notes").fill("Revised note");
  await click("Finish conversation", dialog);
  await expect(dialog.locator("[data-manual]")).toContainText("Revised note");
  await expect(dialog.locator("[data-accept-step]")).toBeChecked();
  await click("Back to notes", dialog);
  await dialog.getByLabel("Temporary transcript").fill("Hur gick passet? Alla var delaktiga.");
  await click("Finish conversation", dialog);
  await expect(field("nextDate")).toHaveValue("");
  await expect(dialog.locator("[data-accept-step]")).toHaveCount(0);
  await dialog.locator(".sd-review-source > summary").click();
  await dialog.getByLabel("Include questions in the notes").check();
  await save("Approve & save");
  const plan = data.plans[staffId];
  expect(plan.meetings).toHaveLength(1);
  expect(plan.meetings[0].notes).toBe("Revised note\n\nAlla var delaktiga.\n\nHur gick passet?");
  expect(plan.commitments).toHaveLength(0);
  expect(errors).toEqual([]);
});

test("A single review saves only the edited, checked items and keeps the meeting optional", async ({page}) => {
  const {dialog, field, save, data, errors} = await draft(page,
    "Vi bestämde att ändra schemat. Jag skickar video i morgon. Vi ses den " + date + " klockan 09:30.");
  const card = dialog.locator("[data-suggested-step]");
  await card.getByLabel("Agreed action").fill("Unchecked edit");
  await card.getByLabel("Responsible").selectOption("manager");
  await dialog.getByLabel("Decision 1", {exact:true}).fill("Behåll schemat fram till fredag.");
  await dialog.locator("[data-decision]").check();
  await dialog.locator("[data-book-next]").check();
  await expect(field("nextTime")).toHaveValue("09:30");
  await dialog.locator("[data-book-next]").uncheck();
  await expect(field("nextDate")).toHaveValue("");
  await save("Approve & save");
  expect(data.plans[staffId].meetings).toHaveLength(1);
  expect(data.plans[staffId].meetings[0].decisions).toBe("Behåll schemat fram till fredag.");
  expect(data.plans[staffId].commitments).toEqual([]);
  expect(JSON.stringify(data.plans[staffId])).not.toContain("Unchecked edit");
  expect(errors).toEqual([]);
});

test("Last time pairs a completed step with an open one while earlier actions stay in history", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  const { root, click, dialog, data, errors } = await setup(page);
  const previous = later(today, -7);
  const meeting = {status:"completed", templateId:"monthly", time:"11:00", areaId:"", notes:"PRIVATE NOTES"};
  const step = {status:"open", meetingId:"last", areaId:"", dueDate:today, owner:"staff"};
  data.plans[staffId] = {version:1, meetings:[
    {...meeting, id:"first", date:later(today,-15)},
    {...meeting, id:"last", date:previous},
  ], commitments:[
    {...step, id:"old", meetingId:"first", action:"Earlier promise", managerId:data.actorId, owner:"manager"},
    {...step, id:"one", action:"Lead the next review"},
    {...step, id:"two", owner:"manager", managerId:data.actorId, action:"Share three video clips",
      status:"completed", completedDate:later(today,-2)},
  ]};
  await click("Refresh");
  await expect(root.locator(".sd-welcome")).toHaveCount(0);
  await root.getByRole("searchbox",{name:"Find staff"}).fill("QA Assistant");
  await click("Start conversation with QA Assistant");
  const prior = dialog.locator(".sd-last-time");
  await expect(prior).toContainText("Last time");
  await expect(prior).toContainText("You · Completed");
  await expect(prior).toContainText("Share three video clips");
  await expect(prior).toContainText("QA · Open");
  await expect(prior).toContainText("Lead the next review");
  await expect(prior).not.toContainText("Earlier promise");
  await expect(prior).not.toContainText("PRIVATE NOTES");
  await expect(dialog.locator(".sd-live-question")).toContainText("Lead the next review");
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({path:"/private/tmp/fs-sdp-last-time.png"});
  await dialog.locator(".sd-agreements summary").click();
  await expect(dialog.locator(".sd-agreements")).toContainText("Earlier promise");
  await expect(dialog.locator(".sd-agreements")).not.toContainText("Lead the next review", {useInnerText:true});
  expect(errors).toEqual([]);
});

test("A spoken correction stays reviewable without preselecting a replacement or booking", async ({page}) => {
  const {dialog} = await draft(page, "Anna ska skicka klippen. Nej, vi stryker det. Vi ses om två veckor klockan 15:00 och Alex ska förbereda klippen.");
  await dialog.getByText("Check a possible correction").click();
  await expect(dialog.getByText("Anna ska skicka klippen. Nej, vi stryker det.", {exact:true})).toBeVisible();
  const step = dialog.locator("[data-suggested-step]");
  await expect(step).toHaveCount(1);
  await expect(step.getByLabel("Agreed action")).toHaveValue(/Alex/);
  await expect(step.getByRole("checkbox")).not.toBeChecked();
  await expect(dialog.locator("[data-book-label]")).toContainText("15:00");
  await expect(dialog.locator("[data-book-next]")).not.toBeChecked();
});

test("Uncertain revisions appear beside the affected step and booking and do not create records", async ({page}) => {
  const {dialog, field, save, data, errors} = await draft(page,
    "Jag skickar klippen på fredag. Nej, det blir på torsdag istället. Vi ses om två veckor klockan 15. Nej, vi flyttar mötet.");
  const step = dialog.locator("[data-suggested-step]");
  await expect(step.locator(".sd-correction")).toContainText("torsdag istället");
  await expect(step.locator("[data-accept-step]")).not.toBeChecked();
  await expect(dialog.locator(".sd-booking-correction")).toContainText("flyttar mötet");
  await expect(dialog.locator("[data-book-label]")).not.toContainText("15:00");
  await expect(dialog.locator("[data-book-next]")).not.toBeChecked();
  await expect(field("nextDate")).toHaveValue("");
  await save("Approve & save");
  const plan = data.plans[staffId];
  expect(plan.meetings).toHaveLength(1);
  expect(plan.meetings[0]).toMatchObject({nextDate:"", decisions:"", notes:"Keep this written note."});
  expect(plan.commitments).toEqual([]);
  expect(errors).toEqual([]);
});

test("A correction after Bra clears the earlier slot and requires a fresh choice", async ({page})=>{
  const spoken = "Vi ses om två veckor kl. 15.";
  const {click,dialog,field,save,data,errors}=await draft(page, spoken);
  const book=dialog.locator("[data-book-next]");
  await expect(dialog.locator("[data-book-label]")).toContainText("15:00");
  await book.check();
  await expect(field("nextDate")).toHaveValue(date);
  await click("Back to notes",dialog);
  await dialog.getByLabel("Temporary transcript").fill(spoken+" Bra. Nej, det blir torsdag istället.");
  await click("Finish conversation",dialog);
  await expect(dialog.locator(".sd-booking-correction")).toContainText("torsdag istället");
  await expect(dialog.locator("[data-book-label]")).not.toContainText("15:00");
  await expect(dialog.getByLabel("Suggested summary")).toHaveValue("");
  await expect(book).not.toBeChecked();
  await expect(field("nextDate")).toHaveValue("");
  await book.check();
  await expect(field("nextDate")).toHaveValue("");
  await expect(field("nextTime")).toHaveValue("");
  await click("Approve & save",dialog);
  await expect(dialog).toBeVisible();
  await field("nextDate").fill(due);
  await field("nextTime").fill("15:45");
  await click("Back to notes",dialog);
  await dialog.getByLabel("Temporary transcript").fill(spoken+" Bra. Nej, det blir torsdag istället. Alla spelare deltog.");
  await click("Finish conversation",dialog);
  await expect(field("nextDate")).toHaveValue(due);
  await expect(field("nextTime")).toHaveValue("15:45");
  await save("Approve & save");
  expect(data.plans[staffId].meetings.filter(m=>m.status==="scheduled")).toEqual([
    expect.objectContaining({date:due,time:"15:45"})
  ]);
  expect(errors).toEqual([]);
});

test("Monday corrected to Thursday is flagged, never silently booked or saved as notes",async({page})=>{
  const {dialog,field,save,data,errors}=await draft(page,"Vi ses på måndag klockan 15:00. Bra. Nej, det blir torsdag istället.");
  await expect(dialog.locator(".sd-booking-correction")).toContainText("torsdag");
  await expect(dialog.locator("[data-book-label]")).not.toContainText("15:00");
  await expect(field("nextDate")).toHaveValue("");
  await save("Approve & save");
  expect(data.plans[staffId].meetings).toEqual([expect.objectContaining({status:"completed",nextDate:"",notes:"Keep this written note."})]);
  expect(errors).toEqual([]);
});
