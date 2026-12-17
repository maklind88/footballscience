import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";

test("Conversation Mode preserves notes, hides private preparation and waits for explicit completion", async ({ page }) => {
  const { root, click, dialog, field, save, data, errors } = await setup(page);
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
    await expect(dialog.locator(".sd-live-questions li:visible")).toHaveCount(3);
    await expect(dialog.locator("textarea:visible, input:visible, select:visible")).toHaveCount(1);
    await expect(dialog.locator("textarea[name=notes]")).toBeVisible();
    await expect(dialog.locator("button[name=finish]")).toBeHidden();
    await expect(dialog).not.toContainText(privateGuide, { useInnerText: true });
  };

  await click("Start conversation");
  await checkMode();
  const notes = "Let the players lead the next review.";
  await field("notes").fill(notes);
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

  await save(/^Complete & book next meeting · /);
  expect(commands).toEqual(["meeting"]);
  const completed = data.plans[staffId].meetings.filter(m => m.status === "completed");
  expect(completed).toHaveLength(1);
  expect(completed[0]).toMatchObject({ notes, reflections: "The group identified the pressing cue." });
  expect(JSON.stringify(data.plans)).not.toContain(privateGuide);
  expect(data.privateNotes[staffId].notes[0].body).toBe(privateGuide);
  expect(errors).toEqual([]);
});
