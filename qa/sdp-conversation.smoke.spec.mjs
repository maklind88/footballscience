import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";

test("Conversation Mode preserves notes, hides private preparation and waits for explicit completion", async ({ page }) => {
  const { root, click, dialog, field, data, errors } = await setup(page);
  await click("Staff");
  await root.getByRole("button", { name: /QA Assistant/ }).click();
  const privateGuide = "Private reminder to listen before offering an example.";
  await root.getByLabel("More options", { exact: true }).click();
  await click("Prepare conversation");
  await dialog.getByText("Private guide & notes", { exact: true }).click();
  await field("preparation").fill(privateGuide);
  await click("Save privately", dialog);
  await expect(dialog).toContainText("Private guide saved");
  await click("Close", dialog);

  const commands = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/sdp") {
      commands.push(request.postDataJSON().command.type);
    }
  });
  const before = structuredClone(data.plans);
  const checkMode = async () => {
    await expect(dialog.locator(".sd-live-question:visible")).toHaveCount(1);
    await expect(dialog).not.toContainText("QA Manager", { useInnerText: true });
    await expect(dialog.locator("textarea:visible, input:visible, select:visible")).toHaveCount(1);
    await expect(dialog.locator("textarea[name=notes]")).toBeVisible();
    await expect(dialog.locator("button[name=finish]")).toBeHidden();
    await expect(dialog).not.toContainText(privateGuide, { useInnerText: true });
  };

  await click("Start conversation");
  await checkMode();
  const notes = "Let the players lead the next review.";
  await field("notes").fill(notes);
  await expect(dialog.locator("[data-question-count]")).toHaveText("Question 1 of 3");
  await click("Next question", dialog);
  const currentQuestion = await dialog.locator(".sd-live-question").innerText();
  await click("Pause", dialog);
  await expect(dialog).toHaveCount(0);
  await expect(root).not.toContainText(notes, { useInnerText: true });
  expect(commands).toEqual([]);
  await click("Resume conversation");
  await checkMode();
  await expect(dialog.locator("[data-question-count]")).toHaveText("Question 2 of 3");
  await expect(dialog.locator(".sd-live-question")).toHaveText(currentQuestion);
  await expect(dialog.locator("button.primary:visible")).toHaveAccessibleName("Next question");
  await expect(dialog.getByRole("button", { name: "Next question" })).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Finish conversation" })).toHaveClass(/quiet/);
  await expect(field("notes")).toHaveValue(notes);
  if (process.env.SDP_VISUAL_CHECK === "1") await page.screenshot({ path: "/private/tmp/fs-sdp-mode.png" });
  await click("Back to preparation", dialog);
  await expect(field("notes")).toHaveValue(notes);
  await click("Conversation Mode", dialog);
  await checkMode();
  await expect(field("notes")).toHaveValue(notes);

  await page.setViewportSize({ width: 390, height: 844 });
  await checkMode();
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SDP_VISUAL_CHECK === "1") await page.screenshot({ path: "/private/tmp/fs-sdp-mode-mobile.png" });
  await click("Finish conversation", dialog);
  await expect(dialog.locator("[data-outcome]")).toHaveJSProperty("open", true);
  await expect(field("notes")).toHaveValue(notes);
  await dialog.getByText("More details", { exact: true }).click();
  await field("reflections").fill("The group identified the pressing cue.");
  expect(commands).toEqual([]);
  expect(data.plans).toEqual(before);

  await click("Complete without booking", dialog);
  await expect(dialog).toHaveCount(0);
  for (const name of ["View profile", "Leadership reflection", "Back to Today"]) {
    await expect(root.getByRole("button", { name, exact: true })).toBeVisible();
  }
  for (const value of ["QA Manager", privateGuide, notes, "The group identified the pressing cue."]) {
    await expect(root).not.toContainText(value, { useInnerText: true });
  }
  await click("Back to Today");
  await expect(root.getByRole("searchbox", { name: "Find staff" })).toBeVisible();
  expect(commands).toEqual(["meeting"]);
  const completed = data.plans[staffId].meetings.filter(m => m.status === "completed");
  expect(completed).toHaveLength(1);
  expect(completed[0]).toMatchObject({ notes, reflections: "The group identified the pressing cue." });
  expect(JSON.stringify(data.plans)).not.toContain(privateGuide);
  expect(data.privateNotes[staffId].notes[0].body).toBe(privateGuide);
  expect(errors).toEqual([]);
});

test("A decision without tasks or booking closes on the agreed words alone", async ({page}) => {
  const {click, root, dialog, field, save, data, errors} = await setup(page);
  await click("Start conversation with QA Assistant");
  await field("notes").fill("Background for the coach.");
  await click("Finish conversation", dialog);
  await dialog.locator("[data-more-outcome] > summary").click();
  const decision = "Vi behåller samma uppvärmning.";
  await field("decisions").fill(decision);
  await save("Complete without booking");
  await expect(root.getByRole("heading", {name:"What we agreed"})).toBeVisible();
  await expect(root.locator(".sd-recap-facts dd")).toHaveText([decision]);
  await expect(root.locator(".sd-recap")).not.toContainText(/Background|Next conversation|next step/);
  expect(data.plans[staffId].meetings).toHaveLength(1);
  expect(data.plans[staffId].commitments).toHaveLength(0);
  expect(errors).toEqual([]);
});
