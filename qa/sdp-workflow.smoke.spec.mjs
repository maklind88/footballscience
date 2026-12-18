import { test, expect } from "@playwright/test";
import { waitForStorageHealthApp } from "./helpers/sdp-app-fixture.mjs";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";
import { formatScheduleDateValue } from "../src/modules/schedule/events.mjs";

test("Manager completes the whole development cycle using the platform shell", async ({ page }) => {
  const { root, click, dialog, field, save, data, errors } = await setup(page);
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({ path: "/private/tmp/fs-sdp-overview.png" });
  await click("Staff");
  await root.getByRole("button", { name: /QA Assistant/ }).click();
  await root.getByText("Professional Profile & settings", { exact: true }).click();
  await click("Assign manager");
  await field("managerId").selectOption(data.actorId);
  await save();
  await root.getByText("Professional Profile & settings", { exact: true }).click();
  await click("Edit profile");
  await field("ambitions").fill("Lead a video review");
  await save();
  await root.getByRole("button", { name: "Add focus" }).first().click();
  await field("competencyId").selectOption("communication");
  await field("desired").fill("Give players space to speak");
  await field("strength").check();
  await save();
  await root.getByText("Focus & experiments", { exact: true }).click();
  await click("Add focus");
  await field("name").fill("Practice review");
  await save();
  await expect(root.getByRole("button", { name: "Edit focus" })).toHaveCount(2);
  if (process.env.SDP_VISUAL_CHECK) {
    await root.getByText("Focus & experiments", { exact: true }).click();
    await root.locator(".sd-identity").scrollIntoViewIfNeeded();
    await page.screenshot({ path: "/private/tmp/fs-sdp-profile.png" });
  }
  await root.getByLabel("More options", { exact: true }).click();
  await click("Prepare conversation");
  await expect(field("preparation")).toHaveValue(/Lead a video review/);
  await dialog.getByText("Private guide & notes", { exact: true }).click();
  await field("preparation").fill("Private working draft");
  await click("Save privately", dialog);
  await expect(dialog).toContainText("Private guide saved");
  await click("Close", dialog);
  await root.getByLabel("More options", { exact: true }).click();
  await click("Prepare conversation");
  await dialog.getByText("Private guide & notes", { exact: true }).click();
  await dialog.getByText(/Saved private guide ·/).click();
  await click("Replace draft with saved guide", dialog);
  await expect(field("preparation")).toHaveValue("Private working draft");
  await expect(field("approvePreparation")).not.toBeChecked();
  await field("areaId").selectOption(data.plans[staffId].areas[0].id);
  await field("notes").fill("Tried a new approach");
  await dialog.getByText("After the meeting", { exact: true }).click();
  await dialog.getByText("More details", { exact: true }).click();
  await field("reflections").fill("Wait before answering");
  await field("actions").fill("Ask a player to lead");
  await click("Add commitment", dialog);
  await dialog.locator('[name$=".action"]').fill("Observe on Friday");
  await dialog.locator('[name$=".owner"]').selectOption("manager");
  await field("areaStatus").selectOption("Working on it");
  await field("approveUpdate").check();
  await save(/^Complete & book next meeting · /);
  expect(data.plans[staffId].meetings).toHaveLength(2);
  expect(JSON.stringify(data.plans[staffId])).not.toContain("Private working draft");
  expect(data.privateNotes[staffId].notes[0].body).toBe("Private working draft");
  await click("Leadership reflection");
  await field("answer0").fill("I interrupted twice");
  await field("body").fill("Listen longer");
  await save("Save privately");
  await click("Add observation");
  await dialog.getByText("More details", { exact: true }).click();
  await field("areaId").selectOption(data.plans[staffId].areas.find(a => a.slot === "primary").id);
  await field("observation").fill("Two players led the review");
  await save("Save observation");
  await root.getByText(/^Development Passport & history/).first().click();
  await expect(root.locator(".sd-progress")).toContainText("Two players led the review");
  await expect(root.locator(".sd-portrait")).toContainText("Observe on Friday");
  await root.getByLabel("More options", { exact: true }).click();
  await click("Open meeting");
  await expect(dialog).toContainText("Wait before answering");
  await expect(dialog).toContainText("Observe on Friday");
  await expect(dialog).toContainText("Two players led the review");
  await expect(dialog.locator("[data-context]")).not.toContainText("I interrupted twice");
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({ path: "/private/tmp/fs-sdp-brief.png" });
  await click("Close", dialog);
  await click("Today");
  await root.getByRole("button", { name: /My leadership/ }).click();
  await expect(field("leadershipSeason")).toHaveValue("season");
  await expect(dialog).toContainText("I interrupted twice");
  await expect(dialog).toContainText("Observe on Friday");
  await expect(dialog).not.toContainText("Private working draft");
  await field("leadershipSeason").selectOption(formatScheduleDateValue(new Date()).slice(0, 4));
  await expect(dialog).toContainText("Listen longer");
  await click("Close", dialog);
  expect(JSON.stringify(data.plans)).not.toContain("I interrupted twice");
  await root.getByRole("button", { name: /My commitment · Observe on Friday/ }).click();
  await click("Follow up");
  await field("status").selectOption("completed");
  await save();
  expect(data.plans[staffId].commitments[0].completedDate).toBeTruthy();
  await click("Staff");
  await root.getByRole("button", { name: /QA Assistant/ }).click();
  await root.getByText("Focus & experiments", { exact: true }).click();
  await root.getByText("Plan & evidence", { exact: true }).first().click();
  await root.getByRole("button", { name: "Complete & archive" }).first().click();
  await field("details").fill("Review now led by players");
  await save("Complete & archive");
  await root.getByText(/^Development Passport & history/).first().click();
  await root.getByText("Filter development journey", { exact: true }).click();
  await root.locator("select[name=season]").selectOption("season");
  await root.locator("select[name=event]").selectOption("Completed");
  await expect(root.locator(".sd-timeline")).toContainText("Review now led by players");
  await page.reload();
  await waitForStorageHealthApp(page);
  await expect(root).toContainText("You're all caught up");
  expect(errors).toEqual([]);
});

test("Library, editable templates and quick observation on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    class LocalVoice {
      static async available(options) { return options.processLocally ? "available" : "unavailable"; }
      set processLocally(value) { this.local = value; }
      get processLocally() { return this.local; }
      start() { if (!this.local) throw new Error("Local only"); }
      stop() { this.onresult({ results: [[{ transcript: "Called a useful pause" }]] }); }
      abort() { this.onend(); }
    }
    window.SpeechRecognition = LocalVoice;
  });
  const { root, click, dialog, field, save, data, errors } = await setup(page);
  if (process.env.SDP_VISUAL_CHECK) await page.screenshot({ path: "/private/tmp/fs-sdp-mobile.png" });
  await click("Competency Library");
  await click("Departments & roles");
  await field("name").fill("Academy");
  await save("Add");
  await click("New competency");
  await field("name").fill("Review craft");
  await field("category").selectOption("Professional");
  await dialog.getByLabel("Academy").check();
  for (const name of ["definition", "behaviours", "questions", "opportunities", "evidence"]) await field(name).fill("Test " + name);
  await save();
  await root.locator("select[name=department]").selectOption("Academy");
  await root.locator("input[name=search]").fill("Review craft");
  await root.getByRole("button", { name: /Review craft/ }).click();
  await expect(dialog).toContainText("Test behaviours");
  await click("Close", dialog);
  await click("Conversations");
  await root.getByRole("button", { name: /Monthly Check-in/ }).click();
  await field("duration").fill("20");
  await save();
  await expect(root).toContainText("20 min");
  await click("Add observation");
  await expect(field("staffSelector")).toHaveValue("");
  await expect(field("observation")).toHaveCount(0);
  await field("staffSelector").selectOption(staffId);
  await expect(field("observation")).toBeFocused();
  await click("Dictate", dialog);
  await click("Stop dictation", dialog);
  await expect(field("observation")).toHaveValue("Called a useful pause");
  expect(data.plans[staffId].observations).toBeUndefined();
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await save("Save observation");
  expect(data.plans[staffId].observations[0].observation).toBe("Called a useful pause");
  expect(errors).toEqual([]);
});

test("A general observation can be linked later and switching focus refreshes context without losing the draft", async ({ page }) => {
  const { root, dialog, click, field, save, data, errors } = await setup(page);
  await click("Add observation");
  await field("staffSelector").selectOption(staffId);
  await field("observation").fill("Waited for a second reply");
  await save("Save observation");
  await root.getByText(/^Staff without a plan/).click();
  await root.getByRole("button", { name: "QA Assistant Coach", exact: true }).click();
  for (const name of ["Listening", "Review"]) {
    if (name === "Review") await root.getByText("Focus & experiments", { exact: true }).click();
    await root.getByRole("button", { name: "Add focus" }).first().click();
    await field("name").fill(name);
    await save();
  }
  const [first, second] = data.plans[staffId].areas;
  await root.getByText(/^Development Passport & history/).first().click();
  await click("Link to focus");
  await field("areaId").selectOption(first.id);
  await save("Link to focus");
  await expect(root.locator(".sd-progress")).toContainText("Waited for a second reply");
  await root.getByLabel("More options", { exact: true }).click();
  await click("Prepare conversation");
  await field("areaId").selectOption(first.id);
  await expect(dialog.locator("[data-context]")).toContainText("Waited for a second reply");
  await dialog.getByText("Private guide & notes", { exact: true }).click();
  await field("preparation").fill("My draft");
  await field("approvePreparation").check();
  await field("areaId").selectOption(second.id);
  await expect(dialog.locator("[data-context]")).not.toContainText("Waited for a second reply");
  await expect(field("preparation")).toHaveValue("My draft");
  await expect(field("approvePreparation")).not.toBeChecked();
  expect(errors).toEqual([]);
});
