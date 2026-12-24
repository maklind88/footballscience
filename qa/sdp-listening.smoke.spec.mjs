import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";

const question = "How did training go?";
const answer = "The players led the feedback today.";
const late = "This late callback belongs to the wrong session.";

async function listening(page, language = "en-US") {
  await page.addInitScript(() => {
    const capture = window.qaSpeech = { starts: [], active: false, stopped: 0 };
    window.SpeechRecognition = class {
      static async available(options) { return options.processLocally ? "available" : "unavailable"; }
      set processLocally(value) { this.local = value; }
      get processLocally() { return this.local; }
      start() {
        if (!this.local || !this.continuous) throw new Error("Expected continuous on-device speech");
        capture.starts.push(this.lang);
        capture.active = true;
        // Keep a reference even after handlers detach, as with an already queued device callback.
        const results = [], report = this.onresult;
        capture.say = transcript => {
          const resultIndex = results.length;
          results.push({ isFinal: true, 0: { transcript } });
          report({ resultIndex, results });
        };
        queueMicrotask(() => this.onstart?.());
      }
      stop() {
        capture.active = false;
        capture.stopped++;
        const say = capture.say;
        setTimeout(() => {
          if (capture.tail) say(capture.tail);
          this.onend?.();
        }, 25);
      }
      abort() { capture.active = false; }
    };
  });
  const writes = [], leaked = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/sdp") {
      writes.push(request.postDataJSON().command);
    }
    const body = request.postData() || "";
    if ([question, answer, late].some(text => body.includes(text) || request.url().includes(encodeURIComponent(text)))) {
      leaked.push(new URL(request.url()).pathname);
    }
  });
  const fixture = await setup(page);
  const { click, dialog } = fixture;
  const status = () => page.evaluate(() => {
    const { active, starts, stopped } = window.qaSpeech;
    return { active, starts, stopped };
  });
  const say = words => page.evaluate(text => window.qaSpeech.say(text), words);
  async function privacy() {
    expect(leaked).toEqual([]);
    expect(await page.evaluate(words => [localStorage, sessionStorage].some(store =>
      Object.values(store).some(value => words.some(word => value.includes(word)))), [question, answer, late])).toBe(false);
    expect(fixture.errors).toEqual([]);
  }
  await click("Start conversation with QA Assistant");
  await click("Start listening", dialog);
  await dialog.getByLabel("Spoken language").selectOption(language);
  expect((await status()).starts).toEqual([]);
  await click("Everyone agrees · Start", dialog);
  await expect(dialog.getByRole("button", { name: "Stop listening", exact: true })).toBeVisible();
  expect(await status()).toMatchObject({ active: true, starts: [language] });
  return { ...fixture, say, status, privacy, writes };
}

test("Only the reviewed summary is saved after consent, final speech and question review", async ({ page }) => {
  const { click, dialog, field, say, status, writes, privacy, save, data } = await listening(page);
  await say(question);
  await page.evaluate(text => { window.qaSpeech.tail = text; }, answer);
  await click("Finish conversation", dialog);
  const summary = dialog.getByLabel("Suggested summary");
  await expect(summary).toBeEditable();
  await expect(summary).not.toHaveValue("");
  expect(await summary.getAttribute("name")).toBeFalsy();
  expect(await status()).toEqual({ active: false, starts: ["en-US"], stopped: 1 });
  await expect(field("notes")).toHaveValue("");
  for (const [label, text] of [["Questions & transcript", question], ["Transcript · not saved", answer]]) {
    const toggle = dialog.locator("summary").filter({ hasText: label });
    if (!await toggle.evaluate(el => el.parentElement.open)) await toggle.click();
    await expect(toggle.locator("..")).toContainText(text);
    if (label === "Transcript · not saved") await toggle.click();
  }
  expect(writes).toEqual([]);
  const approved = "Player-led feedback worked well.";
  await summary.fill(approved);
  await save("Approve & save");
  expect(writes.map(c => c.type)).toEqual(["meeting"]);
  expect(data.plans[staffId].meetings).toHaveLength(1);
  expect(data.plans[staffId].meetings[0]).toMatchObject({ status: "completed", notes: approved });
  await privacy();
});

for (const action of ["Pause", "Escape", "Back to preparation"]) {
  test(action + " disconnects listening and re-entry never reopens the microphone", async ({ page }) => {
    const { click, dialog, field, say, status, writes, privacy } = await listening(page, "sv-SE");
    await click("Add note", dialog);
    await field("notes").fill("Ledaren skrev detta.");
    await say("Hur gick träningen? Spelarna gav varandra feedback.");
    if (action === "Escape") await page.keyboard.press("Escape");
    else await click(action, dialog);
    await expect.poll(status).toMatchObject({ active: false });
    if (action === "Back to preparation") await click("Conversation Mode", dialog);
    else await click("Resume conversation");
    await say(late);
    await expect(dialog.getByRole("button", { name: "Stop listening" })).toHaveCount(0);
    await expect(field("notes")).toHaveValue("Ledaren skrev detta.");
    await click("Finish conversation", dialog);
    await expect(dialog.locator(".sd-close-heading")).toBeVisible();
    expect((await status()).starts).toEqual(["sv-SE"]);
    await expect(dialog).not.toContainText(late);
    expect(await dialog.locator("textarea").evaluateAll((fields, text) =>
      fields.some(field => field.value.includes(text)), late)).toBe(false);
    expect(writes).toEqual([]);
    await privacy();
  });
}

test("Losing staff access disconnects listening and keeps another person's editor clean", async ({ page }) => {
  const { root, click, dialog, say, status, data, writes, privacy, field } = await listening(page);
  await say(question);
  data.staff = data.staff.filter(s => s.id !== staffId);
  delete data.plans[staffId];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(dialog).toHaveCount(0);
  await expect.poll(status).toMatchObject({ active: false });
  await expect(root).not.toContainText("QA Assistant");
  await click("Start conversation with QA Manager");
  await say(late);
  await click("Finish conversation", dialog);
  await expect(dialog.locator(".sd-close-heading")).toBeVisible();
  await expect(dialog.getByLabel("Suggested summary")).toHaveCount(0);
  await expect(field("notes")).toHaveValue("");
  await expect(dialog).not.toContainText(question);
  await expect(dialog).not.toContainText(late);
  expect((await status()).starts).toEqual(["en-US"]);
  expect(writes).toEqual([]);
  await privacy();
});

test("Silence leaves no booking and never silently completes a meeting", async ({page}) => {
  const {dialog, click, field, writes, status} = await listening(page);
  await click("Finish conversation", dialog);
  await expect(dialog.locator(".sd-assistant-review [role=alert]")).toContainText("No speech captured");
  await expect(field("nextDate")).toHaveValue("");
  expect((await status()).active).toBe(false);
  expect(writes).toEqual([]);
});

test("Tab hiding stops listening and a booking cannot bypass the draft review", async ({ page }) => {
  const {click, dialog, say, status, writes, privacy} = await listening(page);
  await say(question);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
  });
  expect((await status()).active).toBe(false);
  await click("Back to preparation", dialog);
  await dialog.locator("[data-booking-settings] > summary").click();
  await click("Save", dialog);
  await expect(dialog.getByRole("alert")).toContainText("finish to review");
  await click("Conversation Mode", dialog);
  await click("Finish conversation", dialog);
  await expect(dialog.locator(".sd-assistant-review [role=alert]")).toContainText("Listening stopped");
  expect(writes).toEqual([]);
  await privacy();
});

test("Listening keeps notes out of the way and preserves a manual note between questions", async ({ page }) => {
  const mobile = { width: 390, height: 844 };
  await page.setViewportSize(mobile);
  const { click, dialog, field, say, status, writes, privacy } = await listening(page);
  const notes = field("notes");
  const add = dialog.getByRole("button", { name: "Add note", exact: true });
  await expect(notes).toBeHidden();
  await expect(add).toBeVisible();
  await say(question);
  await expect(notes).toBeHidden();
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SDP_VISUAL_CHECK) {
    await page.screenshot({ path: "/private/tmp/fs-sdp-focus-mobile.png" });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.screenshot({ path: "/private/tmp/fs-sdp-focus-desktop.png" });
    await page.setViewportSize(mobile);
  }
  await click("Add note", dialog);
  await expect(notes).toBeVisible();
  await expect(notes).toBeEditable();
  const note = "Ask for an example from training.";
  await notes.fill(note);
  await click("Hide note", dialog);
  await expect(notes).toBeHidden();
  await expect(notes).toHaveValue(note);
  await click("Next question", dialog);
  await expect(dialog.locator("[data-question-count]")).toHaveText("Question 2 of 3");
  await expect(notes).toBeHidden();
  expect((await status()).active).toBe(true);
  await click("Next question", dialog);
  await expect(dialog.locator("[data-question-count]")).toHaveText("Question 3 of 3");
  await expect(dialog.getByRole("button", {name: "Finish conversation"})).toBeVisible();
  await expect(dialog.getByRole("button", {name: "Next question"})).toHaveCount(0);
  await click("Stop listening", dialog);
  await expect(dialog.getByRole("button", {name: "Agree next steps"})).toBeVisible();
  await expect(notes).toBeVisible();
  await expect(notes).toHaveValue(note);
  expect(await status()).toMatchObject({ active: false, stopped: 1 });
  expect(writes).toEqual([]);
  await privacy();
});
