import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue } from "../src/modules/schedule/events.mjs";
import { applyCommand } from "../src/modules/sdp/domain.mjs";
import { later } from "../src/modules/sdp/retention.mjs";

test("Monthly leadership focus is private to the current manager and stays off profiles and reports", async ({ page }) => {
  const { root, dialog, click, save, data, errors } = await setup(page);
  await click("Staff");
  await root.getByRole("button", { name: /QA Assistant/ }).click();
  await root.getByText("Professional Profile & settings", { exact: true }).click();
  await click("Assign manager");
  await dialog.getByRole("combobox", { name: "Manager" }).selectOption(data.actorId);
  await save();
  expect(data.plans[staffId].managerId).toBe(data.actorId);

  const plansBefore = structuredClone(data.plans);
  const assistantBefore = structuredClone(data.privateNotes[staffId]);
  const body = "Let the group speak before I give my opinion.";
  const review = "Two quieter voices joined the conversation.";
  await click("Today");
  await root.getByRole("button", { name: /My leadership/ }).click();
  await click("Set focus", dialog);
  await expect(dialog).toHaveAccessibleName("My Leadership Focus");
  await dialog.getByRole("textbox", { name: "One behaviour to practise" }).fill(body);
  await dialog.getByRole("textbox", { name: /What changed in my leadership/ }).fill(review);
  // This save reopens the private summary automatically.
  await click("Save privately", dialog);
  await expect(dialog).toHaveAccessibleName("My leadership");
  await expect(dialog.locator("[name=leadershipSeason]")).toHaveValue("season");
  await expect(dialog.getByText(body, { exact: true })).toBeVisible();
  await expect(dialog.getByText(review, { exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Review focus" })).toBeVisible();
  expect(data.privateNotes[data.actorId].notes).toEqual([
    expect.objectContaining({ kind: "leadershipFocus", body, review, month: formatScheduleDateValue(new Date()).slice(0, 7) }),
  ]);
  expect(data.privateNotes[staffId]).toEqual(assistantBefore);
  expect(data.plans).toEqual(plansBefore);
  await click("Close", dialog);

  for (const name of [/QA Manager/, /QA Assistant/]) {
    await click("Staff");
    await root.getByRole("button", { name }).click();
    await expect(root.getByRole("heading", { name })).toBeVisible();
    for (const text of [body, review]) await expect(root).not.toContainText(text);
    await root.getByText(/^Development Passport & history/).first().click();
    await click("Season summary");
    await expect(dialog).toHaveAccessibleName("Season summary");
    for (const text of [body, review]) await expect(dialog).not.toContainText(text);
    await click("Close", dialog);
  }
  expect(errors).toEqual([]);
});

test("A due experiment opens from Today and compares the first example with the new setting", async ({ page }) => {
  const { root, dialog, click, save, data, errors } = await setup(page);
  const today = formatScheduleDateValue(new Date());
  const start = later(today, -45), reviewDate = later(today, -30);
  const first = "The coach answered before the player could respond.";
  const second = "The winger identified the free player without prompting.";
  const record = (date, command) => {
    const document = data.plans[staffId];
    const result = applyCommand({ document, command, actorId: data.actorId, now: date + "T12:00:00.000Z" });
    data.plans[staffId] = { ...result, version: document.version + 1 };
  };
  record(start, { type: "area", name: "Interventions", slot: "primary", status: "Working on it",
    startDate: start, reviewDate: later(today, 30) });
  const areaId = data.plans[staffId].areas[0].id;
  record(start, { type: "experiment", areaId, title: "Allow thinking time", activity: "training",
    behaviour: "Wait before explaining.", evidence: "A player suggests a solution.", startDate: start, reviewDate });
  const experimentId = data.plans[staffId].experiments[0].id;
  record(start, { type: "observation", areaId, experimentId, date: start, observation: first });
  record(reviewDate, { type: "reviewExperiment", id: experimentId, retentionDate: today,
    happened: "Players offered their own ideas.", learned: "A pause gave them time." });

  await click("Refresh");
  const reminder = root.getByRole("button", { name: /QA Assistant.*Observe again · Allow thinking time/ });
  await reminder.click();
  await click("Observe again");
  await expect(dialog).toHaveAccessibleName("Has the change lasted?");
  await expect(dialog.getByText(first, { exact: true })).toBeVisible();
  await dialog.getByRole("textbox", { name: "Setting" }).fill("Match");
  await dialog.getByRole("textbox", { name: "What happened this time?" }).fill(second);
  await save();
  await expect(reminder).toHaveCount(0);

  const plan = data.plans[staffId];
  expect(plan.observations.filter(o => o.retention)).toEqual([
    expect.objectContaining({ experimentId, areaId, context: "Match", date: today, observation: second }),
  ]);
  expect(plan.areas[0].status).toBe("Working on it");
  await click("Staff");
  await root.getByRole("button", { name: /QA Assistant/ }).click();
  await root.getByText(/^Development Passport & history/).first().click();
  const comparison = root.locator(".sd-comparison");
  await expect(comparison.getByRole("heading", { name: "Has it lasted? · Allow thinking time" })).toBeVisible();
  await expect(comparison.getByText(first, { exact: true })).toBeVisible();
  await expect(comparison.getByText(second, { exact: true })).toBeVisible();
  await expect(comparison).toContainText("Match");
  await expect(root.getByRole("button", { name: "Observe again", exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
