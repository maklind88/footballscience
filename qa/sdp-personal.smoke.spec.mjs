import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue, parseScheduleDateValue } from "../src/modules/schedule/events.mjs";

test("Private question order carries into Conversation Mode and the close records both owners and Staff Voice", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const { root, click, dialog, field, data, errors } = await setup(page);
  const fitsMobile = async () => {
    await expect.poll(() => dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  };
  await root.getByRole("searchbox", { name: "Find staff" }).fill("QA Ass");
  await click("Open profile for QA Assistant");
  await root.getByLabel("More options", { exact: true }).click();
  await click("Prepare conversation");

  const questions = [
    "How did the winger respond to the pause?",
    "What did you notice before you stepped in?",
    "Which moment would you approach differently?",
  ];
  const priority = dialog.locator("input[data-priority], textarea[data-priority], [data-priority] input, [data-priority] textarea");
  await expect(priority).toHaveCount(3);
  for (const [i, question] of questions.entries()) {
    const input = priority.nth(i);
    await expect(input).toBeVisible();
    await expect(input).toBeEditable();
    expect(await input.getAttribute("name")).toBeNull();
    await input.fill(question);
  }
  await click("Move question 2 up", dialog);
  const ordered = [questions[1], questions[0], questions[2]];
  for (const [i, question] of ordered.entries()) await expect(priority.nth(i)).toHaveValue(question);
  await fitsMobile();
  if (process.env.SDP_VISUAL_CHECK === "1") {
    await priority.nth(1).evaluate(el => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: "/private/tmp/fs-sdp-questions.png" });
  }
  await click("Save privately", dialog);
  await expect(dialog).toContainText("Private guide saved");
  await click("Close", dialog);
  await expect(dialog).toHaveCount(0);
  for (const question of questions) expect(JSON.stringify(data.privateNotes[staffId])).toContain(question);
  expect(data.plans[staffId].version).toBe(0);

  await click("Start conversation");
  const previous = dialog.getByRole("button", { name: "Previous", exact: true });
  const next = dialog.getByRole("button", { name: "Next question", exact: true });
  const primary = dialog.locator("button.primary:visible");
  const agree = dialog.getByRole("button", { name: "Agree next steps", exact: true });
  await expect(previous).toBeDisabled();
  await expect(next).toBeFocused();
  for (const [i, question] of ordered.entries()) {
    if (i) await next.click();
    await expect(primary).toHaveCount(1);
    await expect(primary).toHaveAccessibleName(i < 2 ? "Next question" : "Agree next steps");
    await expect(dialog.locator(".sd-live-question:visible")).toHaveText([question]);
    await expect(dialog.locator("[data-question-count]")).toHaveText("Question " + (i + 1) + " of 3");
  }
  await expect(next).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Finish conversation" })).toHaveCount(0);
  await expect(agree).toBeFocused();
  await previous.click();
  await expect(dialog.locator(".sd-live-question")).toHaveText(ordered[1]);
  await expect(primary).toHaveAccessibleName("Next question");
  await next.click();
  await fitsMobile();
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({ path: "/private/tmp/fs-sdp-question-last.png" });
  await agree.click();
  await expect(dialog.getByRole("heading", { name: "What did you agree?" })).toBeVisible();
  await click("Back to notes", dialog);
  await expect(dialog.locator(".sd-live-question")).toHaveText(ordered[2]);
  await expect(agree).toBeFocused();
  expect(data.plans[staffId].version).toBe(0);
  await agree.press("Enter");
  const discovery = "The group found the solution when given time.";
  const theirStep = "Pause after the first question at training.";
  const myStep = "Bring a clip from the next session.";
  await expect(dialog.getByRole("heading", { name: "What did you agree?" })).toBeVisible();
  await dialog.locator("[data-book-next]").check();
  for (const name of ["theirStep", "myStep", "nextDate", "nextTime"]) await expect(field(name)).toBeVisible();
  await expect(field("discovery")).toBeHidden();
  await field("theirStep").fill(theirStep);
  await field("myStep").fill(myStep);
  const meetingDate = await field("date").inputValue();
  await field("nextDate").fill(meetingDate);
  await click("Complete conversation", dialog);
  await expect(dialog.locator("[data-booking]")).toHaveText("Choose a date after this meeting.");
  await expect(field("nextDate")).toBeFocused();
  expect(data.plans[staffId].version).toBe(0);
  const followUp = parseScheduleDateValue(meetingDate);
  followUp.setDate(followUp.getDate() + 14);
  const nextDate = formatScheduleDateValue(followUp);
  await field("nextDate").fill(nextDate);
  const originalTime = await field("time").inputValue();
  await expect(field("nextTime")).toHaveValue(originalTime);
  await field("nextTime").fill("");
  await click("Complete conversation", dialog);
  await expect(dialog.locator("[data-booking]")).toHaveText("Choose a time for the next conversation.");
  await expect(field("nextTime")).toBeFocused();
  expect(data.plans[staffId].version).toBe(0);
  await field("nextTime").fill("14:35");
  const booking = dialog.getByRole("checkbox", { name: "Book the next conversation" });
  await booking.uncheck();
  await expect(field("nextDate")).toBeHidden();
  await expect(field("nextTime")).toBeDisabled();
  await expect(field("nextTime")).toBeHidden();
  await expect(field("nextDate")).toHaveValue("");
  await expect(field("stepDue")).toBeVisible();
  await booking.check();
  await expect(field("nextDate")).toHaveValue(nextDate);
  await expect(field("nextTime")).toHaveValue("14:35");
  await expect(field("nextTime")).toBeEditable();
  await expect(field("stepDue")).toBeHidden();
  await fitsMobile();
  if (process.env.SDP_VISUAL_CHECK === "1") {
    await field("theirStep").evaluate(el => el.scrollIntoView({ block: "center" }));
    await page.screenshot({ path: "/private/tmp/fs-sdp-close.png" });
  }

  const voice = {
    voiceLearning: "I can give players more time to read the situation.",
    voiceChange: "I gave one cue instead of three.",
    voiceNext: "I want to try this in a small-sided game.",
    voiceSupport: "Help me review the clip after training.",
  };
  await expect(field("voiceLearning")).toBeHidden();
  await dialog.getByText("More details", { exact: true }).click();
  await field("discovery").fill(discovery);
  for (const [name, text] of Object.entries(voice)) await field(name).fill(text);
  await fitsMobile();
  expect(data.plans[staffId].version).toBe(0);
  await click("Complete conversation", dialog);
  await expect(dialog).toHaveCount(0);
  await expect(root.getByRole("button", { name: "Back to Today" })).toBeVisible();
  await expect(root.locator(".sd-recap-facts")).toContainText("14:35");
  for (const step of [theirStep, myStep]) await expect(root).toContainText(step);
  for (const value of [...questions, discovery, ...Object.values(voice)]) {
    await expect(root).not.toContainText(value, { useInnerText: true });
  }
  await click("View profile");

  const plan = data.plans[staffId];
  const completed = plan.meetings.filter(m => m.status === "completed");
  expect(completed).toHaveLength(1);
  expect(completed[0]).toMatchObject({ discovery, ...voice, time: originalTime });
  expect(plan.meetings).toContainEqual(expect.objectContaining({ status: "scheduled", date: nextDate, time: "14:35" }));
  const open = plan.commitments.filter(c => c.status === "open");
  expect(open).toHaveLength(2);
  for (const [owner, action] of [["staff", theirStep], ["manager", myStep]]) {
    expect(open).toContainEqual(expect.objectContaining({ owner, action, meetingId: completed[0].id }));
  }
  for (const question of questions) expect(JSON.stringify(data.plans)).not.toContain(question);
  await root.getByText(/^Development Passport & history/).first().click();
  await click("Season summary");
  await expect(dialog).toContainText(voice.voiceLearning);
  for (const question of questions) await expect(dialog).not.toContainText(question);
  await fitsMobile();
  expect(errors).toEqual([]);
});

test("Questions prepared before booking follow only that appointment through the Today shortcut", async ({ page }) => {
  const { root, dialog, click, field, save, data, errors } = await setup(page);
  await root.getByRole("searchbox", { name: "Find staff" }).fill("QA Ass");
  await click("Open profile for QA Assistant");
  for (const name of ["Communication", "Review"]) {
    if (name === "Review") await root.getByText("Focus & experiments", { exact: true }).click();
    await root.getByRole("button", { name: "Add focus" }).first().click();
    await field("name").fill(name);
    await save();
  }
  const area = data.plans[staffId].areas[1];
  const question = "Which review would you run again?";
  await root.getByLabel("More options", { exact: true }).click();
  await click("Schedule meeting");
  await field("areaId").selectOption(area.id);
  await dialog.getByText("Prepare Conversation", { exact: true }).click();
  await dialog.getByLabel("Question 1", { exact: true }).fill(question);
  await click("Save", dialog);
  await expect(dialog).toContainText("Choose Save privately");
  await click("Save privately", dialog);
  await expect(dialog).toContainText("Private guide saved");
  await save();
  const plan = data.plans[staffId];
  expect(plan.meetings).toHaveLength(1);
  expect(plan.meetings[0].id).toEqual(data.privateNotes[staffId].notes.at(-1).bookingId);
  expect(JSON.stringify(plan)).not.toContain(question);
  await click("Today");
  await click("Start conversation");
  await expect(dialog.locator(".sd-live-question")).toContainText(question);
  await click("Finish conversation", dialog);
  await click("Back to notes", dialog);
  await click("Back to preparation", dialog);
  await expect(field("areaId")).toHaveValue(area.id);
  await click("Conversation Mode", dialog);
  await expect(dialog.locator(".sd-live-question")).toContainText(question);
  await click("Back to preparation", dialog);
  await click("Close", dialog);
  await click("Schedule meeting");
  await field("staffSelector").selectOption(staffId);
  await dialog.getByText("Prepare Conversation", { exact: true }).click();
  await field("areaId").selectOption(area.id);
  await expect(dialog.getByLabel("Question 1", { exact: true })).not.toHaveValue(question);
  expect(errors).toEqual([]);
});
