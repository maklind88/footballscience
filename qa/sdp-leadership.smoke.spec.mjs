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
  await click("Staff");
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

test("My leadership puts one unbooked colleague and my earliest promise before the details", async ({page}) => {
  await page.setViewportSize({width:390, height:844});
  const {root, click, dialog, data, errors} = await setup(page);
  const today = formatScheduleDateValue(new Date());
  const task = (id, action, offset) => ({id, action, dueDate:later(today,offset), owner:"manager", managerId:data.actorId, status:"open"});
  const booked = "33333333-3333-4333-8333-333333333333";
  data.staff.unshift({...data.staff[0], id:booked, name:"Already booked"});
  data.plans[booked] = { version:1, meetings:[
    {id:"booked", date:later(today,2), time:"10:00", templateId:"monthly", status:"scheduled", duration:15},
  ] };
  data.plans[staffId] = { version:1, commitments:[task("b","Watch training",1),task("a","Send the clips",-2)] };
  await click("Refresh");
  await expect(root.getByText("Nothing due today")).toHaveCount(0);
  await expect(root.locator(".sd-day")).toBeVisible();
  await click("Staff");
  const open = () => root.getByRole("button", {name:/My leadership/}).click();
  await open();
  const first = dialog.getByRole("region", {name:"My next steps"});
  await expect(first).toContainText("Check in with QA Assistant");
  await expect(first).toContainText("Send the clips");
  await expect(first).not.toContainText("Watch training");
  await expect(dialog.getByText("Where did I spend my time?")).toBeHidden();
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({path:"/private/tmp/fs-sdp-new-leadership.png"});
  await dialog.getByText("Contact & promise details").click();
  await expect(dialog.getByText("Where did I spend my time?")).toBeVisible();
  await click("Follow up", first);
  await expect(dialog).toContainText("Send the clips");
  await click("Close", dialog);
  await open();
  await click("Schedule meeting", first);
  await expect(dialog).toContainText("QA Assistant");
  await expect(dialog).not.toContainText("Already booked");
  expect(errors).toEqual([]);
});

test("An older open promise stays actionable until completion and then yields to the next one", async ({page}) => {
  const {root, click, dialog, data, errors, save} = await setup(page);
  const today = formatScheduleDateValue(new Date());
  const task = {id:"earlier", action:"Previous season promise", dueDate:"2019-12-29", owner:"manager", managerId:data.actorId, status:"open"};
  data.plans[staffId] = {version:1, commitments:[task, {...task, id:"recent", action:"This season promise", dueDate:today}]};
  await click("Refresh");
  await expect(root.getByText("Nothing due today")).toHaveCount(0);
  await click("Staff");
  const open = () => root.getByRole("button", {name:/My leadership/}).click();
  await open();
  const next = dialog.getByRole("region", {name:"My next steps"});
  await expect(next).toContainText("Previous season promise");
  await expect(next).toContainText("Overdue 29 Dec 2019");
  await click("Follow up", next);
  await expect(dialog).toContainText("Previous season promise");
  await save();
  expect(data.plans[staffId].commitments.find(c => c.id === "earlier").status).toBe("completed");
  await open();
  await expect(next).toContainText("This season promise");
  await expect(next).not.toContainText("Previous season promise");
  expect(errors).toEqual([]);
});
