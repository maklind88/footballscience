import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue, parseScheduleDateValue } from "../src/modules/schedule/events.mjs";

async function startExperiment(page) {
  const fixture = await setup(page);
  const { root, click, field, save, data } = fixture;
  const plan = () => data.plans[staffId];
  const openProfile = async () => {
    await click("Staff");
    await root.getByRole("button", { name: /QA Assistant/ }).click();
  };

  await openProfile();
  await root.getByRole("button", { name: "Add focus", exact: true }).first().click();
  await field("name").fill("Coach interventions");
  await field("status").selectOption("Working on it");
  await save();
  await root.getByText("Focus & experiments", { exact: true }).click();
  await expect(root.getByRole("button", { name: "Edit focus" })).toBeVisible();
  const [focus] = plan().areas;
  const review = parseScheduleDateValue(focus.startDate);
  review.setDate(review.getDate() + 7);
  const experiment = {
    title: "Wait before stepping in",
    behaviour: "Pause for five seconds after a question.",
    evidence: "A player proposes the next adjustment.",
    support: "Review a clip together.",
    startDate: focus.startDate,
    reviewDate: formatScheduleDateValue(review),
  };
  await click("New experiment");
  await fixture.dialog.getByText("More options", {exact:true}).click();
  for (const [name, value] of Object.entries(experiment)) await field(name).fill(value);
  await field("activity").selectOption("any");
  await save("Save experiment");
  expect(plan().experiments).toHaveLength(1);
  const [saved] = plan().experiments;
  expect(saved).toMatchObject({ ...experiment, status: "active", activity: "any", areaId: focus.id });
  expect(saved.id).toBeTruthy();

  await expect(root.getByRole("button", { name: "Review experiment", exact: true })).toBeVisible();
  return { ...fixture, plan, openProfile, saved, focus };
}

test("A manager observes an experiment from Today and completes it without changing the focus status", async ({ page }) => {
  const { root, click, dialog, field, save, plan, openProfile, saved, focus, errors } = await startExperiment(page);
  await click("Today");
  const watch = root.locator(".sd-watch");
  await expect(watch).toContainText("What to observe today");
  await expect(watch).toContainText("QA Assistant");
  await click("Add observation", watch);
  await expect(field("staffSelector")).toHaveCount(0);
  await expect(dialog).toContainText(saved.title);
  const observation = "The winger suggested switching play before the coach replied.";
  await field("observation").fill(observation);
  await save("Save observation");
  await expect(root.locator(".sd-message")).toHaveText("Saved.");
  expect(plan().observations).toHaveLength(1);
  expect(plan().observations[0]).toMatchObject({ observation, areaId: focus.id, experimentId: saved.id });

  await openProfile();
  await root.getByText("Focus & experiments", { exact: true }).click();
  await click("Review experiment");
  await expect(dialog).toContainText(observation);
  const findings = {
    happened: "The player offered an adjustment.",
    learned: "Waiting gave the player time to decide.",
    keep: "Leave room for a first answer.",
    change: "Invite a second perspective.",
  };
  for (const [name, value] of Object.entries(findings)) await field(name).fill(value);
  await save("Complete experiment");
  expect(plan().areas[0]).toMatchObject({ id: focus.id, status: "Working on it" });
  expect(plan().experiments[0]).toMatchObject({ id: saved.id, status: "completed", ...findings });
  expect(plan().history).toContainEqual(expect.objectContaining({
    type: "Experiment review", reference: saved.id, areaId: focus.id, details: expect.stringContaining(findings.learned),
  }));
  await root.getByText(/^Development Passport & history/).first().click();
  const passport = root.locator(".sd-passport");
  await expect(passport).toContainText(saved.title);
  await expect(passport).toContainText(findings.learned);
  await click("Season summary", passport);
  await expect(field("passportSeason")).toHaveValue("season");
  await expect(dialog).toContainText(findings.change);
  if (process.env.SDP_VISUAL_CHECK === "1") await page.screenshot({ path: "/private/tmp/fs-sdp-passport.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await field("passportSeason").selectOption(focus.startDate.slice(0, 4));
  await expect(dialog).toContainText(findings.learned);
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await click("Close", dialog);
  expect(errors).toEqual([]);
});

test("Access denied while submitting another staff member's review clears the confidential draft", async ({ page }) => {
  const { root, click, dialog, field, data, plan, saved, errors } = await startExperiment(page);
  const before = structuredClone(data.plans);
  await click("Review experiment");
  await field("happened").fill("Coach waited for one reply.");
  await field("learned").fill("Confidential review in progress");
  const attempts = [];
  await page.route("**/api/sdp**", route => {
    if (route.request().method() !== "POST") return route.fallback();
    const { staffId: subject, command, version } = route.request().postDataJSON();
    attempts.push({ subject, type: command.type, id: command.id, version });
    return route.fulfill({ status: 403, json: { ok: false, reason: "Access revoked." } });
  });
  await click("Complete experiment", dialog);
  await expect(root.getByRole("alert")).toHaveText("Access revoked.");
  await expect(dialog).toHaveCount(0);
  await expect(root).not.toContainText(saved.title);
  expect(attempts).toEqual([{ subject: staffId, type: "reviewExperiment", id: saved.id, version: plan().version }]);
  expect(data.plans).toEqual(before);
  expect(errors).toEqual([]);
});

test("A new experiment reuses editable focus text and needs only three fields on mobile", async ({page}) => {
  await page.setViewportSize({ width:390, height:844 });
  const {root, dialog, click, field, save, data, errors} = await setup(page);
  const title = "Allow a pause after each question.";
  const evidence = "A player explains the choice.";
  await click("Staff");
  await root.getByRole("button", {name:/QA Assistant/}).click();
  await root.getByRole("button", {name:"Add focus", exact:true}).first().click();
  await field("name").fill("Interventions");
  await field("actions").fill(title);
  await dialog.getByText("Why, support & evidence").click();
  await field("evidence").fill(evidence);
  await save();
  await root.getByText("Focus & experiments", {exact:true}).click();
  await click("New experiment");
  await expect(dialog.locator("input:visible, textarea:visible, select:visible")).toHaveCount(3);
  await expect(field("title")).toHaveValue(title);
  await expect(field("evidence")).toHaveValue(evidence);
  const review = parseScheduleDateValue(data.plans[staffId].areas[0].startDate);
  review.setDate(review.getDate() + 14);
  await expect(field("reviewDate")).toHaveValue(formatScheduleDateValue(review));
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({path:"/private/tmp/fs-sdp-new-experiment.png"});
  await field("title").fill("Pause before responding.");
  await save("Save experiment");
  expect(data.plans[staffId].experiments[0]).toMatchObject({ title:"Pause before responding.",
    behaviour:"Pause before responding.", evidence, reviewDate:formatScheduleDateValue(review) });
  expect(data.plans[staffId].areas[0].actions).toBe(title);
  expect(errors).toEqual([]);
});
