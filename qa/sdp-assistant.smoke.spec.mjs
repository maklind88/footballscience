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
  await click("Start listening", dialog);
  await dialog.getByLabel("Spoken language").selectOption("sv-SE");
  await click("Use text instead", dialog);
  await dialog.getByLabel("Temporary transcript").fill(example);
  await click("Finish conversation", dialog);
  await expect(dialog.getByLabel("Suggested summary")).toBeVisible();
  return ui;
}

test("Swedish discussion becomes reviewed notes, approved decision, assigned step and follow-up only", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { click, dialog, field, save, data, errors, root } = await draft(page,
    "Hur gick passet? Spelarna ledde genomgången. Vi bestämde att behålla upplägget. Jag skickar klippen om 2 dagar. " +
    "Vi kanske ska flytta passet. Vi ska boka planen i morgon. Vi ses den " + date + " klockan 14:30.");
  await expect(dialog.locator("[data-suggested-step]")).toHaveCount(2);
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
  await dialog.locator("[data-use-slot]").click();
  await expect(field("nextDate")).toHaveValue(date);
  await expect(field("nextTime")).toHaveValue("14:30");
  await dialog.getByLabel("Suggested summary").fill("Spelarna ledde genomgången.");
  await click("Back to notes", dialog);
  await click("Finish conversation", dialog);
  await expect(step.getByLabel("Agreed action")).toHaveValue("Skicka klippen");
  await expect(dialog.locator("[data-assistant-review], .sd-assistant-review")).toHaveCount(1);
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({path:"/private/tmp/fs-sdp-ai-reviewed.png"});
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
  await expect(root.locator(".sd-recap")).toContainText("Skicka klippen");
  await click("Back to Today");
  await root.getByRole("searchbox", { name: "Find staff" }).fill("QA Assistant");
  await click("Start conversation with QA Assistant");
  await expect(dialog.locator(".sd-live-question")).toContainText("Skicka klippen");
  await dialog.locator(".sd-agreements summary").click();
  await expect(dialog.locator(".sd-agreements")).toContainText("Open · Staff · Due " + due);
  await expect(dialog.locator(".sd-agreements")).toContainText("Vi bestämde att behålla upplägget.");
  await expect(dialog.locator(".sd-agreements")).not.toContainText("boka planen");
  expect(errors).toEqual([]);
});

test("No extra booking, decisions or commitments from proposals without confirmation", async ({page}) => {
  const {dialog,save,data,errors} = await draft(page,
    "How did it go? Players led the review. We agreed on a new routine. I will send video tomorrow. Let's meet again on " +
    date + " at 09:30. <img src=x onerror=alert(1)>.");
  await expect(dialog.locator(".sd-assistant-review img")).toHaveCount(0);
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
  await dialog.locator("[data-use-slot]").click();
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
  await dialog.locator(".sd-assistant-review summary").filter({hasText: "Questions heard"}).click();
  await dialog.getByLabel("Include questions in the notes").check();
  await save("Approve & save");
  const plan = data.plans[staffId];
  expect(plan.meetings).toHaveLength(1);
  expect(plan.meetings[0].notes).toBe("Revised note\n\nAlla var delaktiga.\n\nHur gick passet?");
  expect(plan.commitments).toHaveLength(0);
  expect(errors).toEqual([]);
});
