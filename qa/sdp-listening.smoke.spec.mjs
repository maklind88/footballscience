import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";

const question = "How did training go?";
const answer = "The players led the feedback today.";
const last = "Vi tränar rest defence.";
const spoken = "Hur gick träningen? Spelarna gav varandra feedback.";
const late = "This late callback belongs to the wrong session.";

async function listening(page, beforeRecording) {
  await page.addInitScript(() => {
    const capture = window.qaSpeech = { starts: 0, active: false, stopped: 0, clips: [], runs: [] };
    window.SpeechRecognition = window.webkitSpeechRecognition = undefined;
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => {
      capture.starts++;
      capture.active = true;
      const track = { stop() { capture.stopped++; capture.active = false; } };
      return { getTracks: () => [track] };
    } } });
    const schedule = window.setTimeout.bind(window);
    window.setTimeout = (callback, delay, ...args) => {
      if (delay === 90_000 && capture.active) capture.rotate = callback;
      return schedule(callback, delay, ...args);
    };
    window.MediaRecorder = class {
      start() {
        this.state = "recording";
        this.id = capture.clips.push([]);
      }
      stop() {
        this.state = "inactive";
        const send = () => {
          if (capture.tail) capture.clips[this.id - 1].push(capture.tail);
          this.ondataavailable({ data: new Blob([String(this.id)], { type: "audio/webm" }) });
          this.onstop();
        };
        if (capture.hold) {
          capture.hold = false;
          capture.release = send;
        } else queueMicrotask(send);
      }
    };
    // Tag the decoded mock samples with their clip number to catch reordering.
    window.OfflineAudioContext = class {
      decodeAudioData(bytes) {
        const id = Number(new TextDecoder().decode(bytes));
        return { numberOfChannels: 1, length: 1600, duration: .1, getChannelData: () => new Float32Array(1600).fill(id / 16) };
      }
    };
    window.Worker = class {
      terminate() {}
      postMessage(message) {
        const handler = this.onmessage;
        const reply = data => queueMicrotask(() => handler({ data }));
        if (message === "check-reflection") return reply({ type: "files", files: { "sv/config.json": new ArrayBuffer(1) } });
        if (message.type === "load") return reply({ type: "ready" });
        if (message.type !== "run" || message.mixedFootball !== true || "language" in message) {
          throw new Error("Expected cached bilingual transcription");
        }
        const id = message.samples[0] * 16;
        capture.runs.push(id);
        capture.reply = text => reply({ type: "result", text });
        if (!capture.defer) capture.reply(capture.clips[id - 1].join(" "));
      }
    };
  });
  const writes = [], leaked = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/sdp") {
      writes.push(request.postDataJSON().command);
    }
    const body = request.postData() || "";
    if ([question, answer, last, spoken, late].some(text => body.includes(text) || request.url().includes(encodeURIComponent(text)))) {
      leaked.push(new URL(request.url()).pathname);
    }
  });
  const fixture = await setup(page);
  const { click, dialog } = fixture;
  const status = () => page.evaluate(() => {
    const { active, starts, stopped } = window.qaSpeech;
    return { active, starts, stopped };
  });
  const say = words => page.evaluate(text => window.qaSpeech.clips.at(-1).push(text), words);
  async function privacy() {
    expect(leaked).toEqual([]);
    expect(await page.evaluate(words => [localStorage, sessionStorage].some(store =>
      Object.values(store).some(value => words.some(word => value.includes(word)))), [question, answer, last, spoken, late])).toBe(false);
    expect(fixture.errors).toEqual([]);
  }
  await click("Start conversation with QA Assistant");
  await beforeRecording?.(dialog);
  await click("Record", dialog);
  expect((await status()).starts).toBe(0);
  await click("Everyone agrees · Start", dialog);
  await expect(dialog.getByRole("button", { name: /^Stop 0:\d\d$/ })).toBeVisible();
  expect(await status()).toMatchObject({ active: true, starts: 1 });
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
  expect(await status()).toEqual({ active: false, starts: 1, stopped: 1 });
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

test("Consecutive clips share one microphone and reach review in order including the final words", async ({ page }) => {
  const { click, dialog, say, status, writes, privacy } = await listening(page);
  await say(question);
  await page.evaluate(() => {
    window.qaSpeech.hold = true;
    window.qaSpeech.rotate();
  });
  await say(answer);
  await page.evaluate(() => window.qaSpeech.rotate());
  await say(last);
  expect(await status()).toEqual({ active: true, starts: 1, stopped: 0 });
  // Deliver clip one after clip two, then finish during the third clip.
  await page.evaluate(() => window.qaSpeech.release());
  await dialog.locator("[data-dictate]").click();
  const parts = dialog.getByLabel("Recording part");
  await expect(parts.locator("option")).toHaveCount(3);
  const clip = dialog.getByLabel("Temporary recording");
  const first = await clip.getAttribute("src");
  await parts.selectOption({ index: 2 });
  await expect(clip).toHaveAttribute("src", /^blob:/);
  expect(await clip.getAttribute("src")).not.toBe(first);
  await click("Finish conversation", dialog);
  await expect(dialog.locator(".sd-review-source details p")).toHaveText([question, answer, last].join(" "));
  expect(await page.evaluate(() => window.qaSpeech.runs)).toEqual([1, 2, 3]);
  expect(await status()).toEqual({ active: false, starts: 1, stopped: 1 });
  expect(writes).toEqual([]);
  await privacy();
});

test("After a pause another consenting recording keeps both clips, without repeating words", async ({ page }) => {
  const { click, dialog, say, status, writes, privacy } = await listening(page);
  await say(question);
  await click("Pause", dialog);
  await click("Resume conversation");
  const text = dialog.getByLabel("Temporary transcript");
  await expect(text).toHaveValue(question);
  await click("Record", dialog);
  expect((await status()).starts).toBe(1);
  await click("Everyone agrees · Start", dialog);
  await expect(dialog.locator("[data-dictate]")).toHaveText(/Stop/);
  await say(answer);
  await dialog.locator("[data-dictate]").click();
  await expect(text).toHaveValue(question + "\n" + answer);
  const parts = dialog.getByLabel("Recording part");
  await expect(parts.locator("option")).toHaveCount(2);
  await expect(parts).toHaveJSProperty("selectedIndex", 1);
  await parts.selectOption({ index: 0 });
  expect(await page.evaluate(() => window.qaSpeech.runs)).toEqual([1, 2]);
  expect(await status()).toEqual({ active: false, starts: 2, stopped: 2 });
  expect(writes).toEqual([]);
  await privacy();
});

for (const action of ["Pause", "Escape", "Back to preparation"]) {
  test(action + " disconnects listening and re-entry never reopens the microphone", async ({ page }) => {
    const { click, dialog, field, say, status, writes, privacy } = await listening(page);
    await click("Add note", dialog);
    await field("notes").fill("Ledaren skrev detta.");
    await say(spoken);
    if (action === "Escape") await page.keyboard.press("Escape");
    else await click(action, dialog);
    await expect.poll(status).toMatchObject({ active: false });
    if (action === "Back to preparation") await click("Conversation Mode", dialog);
    else await click("Resume conversation");
    await expect(dialog.getByLabel("Temporary transcript")).toHaveValue(spoken);
    await page.evaluate(text => window.qaSpeech.reply(text), late);
    await expect(dialog.locator("[data-dictate]")).toHaveText("Record");
    await expect(field("notes")).toHaveValue("Ledaren skrev detta.");
    await click("Finish conversation", dialog);
    await expect(dialog.locator(".sd-close-heading")).toBeVisible();
    expect((await status()).starts).toBe(1);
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
  // Hold the result from the previous segment while the next one is still recording.
  await page.evaluate(() => {
    window.qaSpeech.defer = true;
    window.qaSpeech.rotate();
  });
  await expect.poll(() => page.evaluate(() => window.qaSpeech.runs)).toEqual([1]);
  data.staff = data.staff.filter(s => s.id !== staffId);
  delete data.plans[staffId];
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(dialog).toHaveCount(0);
  await expect.poll(status).toMatchObject({ active: false });
  await expect(root).not.toContainText("QA Assistant");
  await click("Start conversation with QA Manager");
  await page.evaluate(text => window.qaSpeech.reply(text), late);
  await click("Finish conversation", dialog);
  await expect(dialog.locator(".sd-close-heading")).toBeVisible();
  await expect(dialog.getByLabel("Suggested summary")).toHaveCount(0);
  await expect(field("notes")).toHaveValue("");
  await expect(dialog).not.toContainText(question);
  await expect(dialog).not.toContainText(late);
  expect((await status()).starts).toBe(1);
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
  await expect(dialog.getByLabel("Temporary transcript")).toHaveValue(question);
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
  await dialog.locator("[data-dictate]").click();
  await expect(dialog.getByRole("button", {name: "Agree next steps"})).toBeVisible();
  await expect(notes).toBeVisible();
  await expect(notes).toHaveValue(note);
  expect(await status()).toMatchObject({ active: false, stopped: 1 });
  expect(writes).toEqual([]);
  await privacy();
});

for (const width of [390, 1280]) {
  test("Recording keeps Next and Finish in place through playback at " + width + "px", async ({page}) => {
    await page.setViewportSize({width, height: width === 390 ? 844 : 800});
    async function measure(dialog) {
      const positions = [];
      for (const selector of [".sd-stepper [data-advance]", "[data-live-actions] [data-finish]"]) {
        const control = dialog.locator(selector);
        await expect(control).toBeInViewport({ratio:.98});
        const {x, y, width, height} = await control.boundingBox();
        positions.push(x + width / 2, y + height / 2);
      }
      return positions;
    }
    let before;
    const {dialog, click, say, field, privacy, writes} = await listening(page, async d => { before = await measure(d); });
    async function stable() {
      const after = await measure(dialog);
      for (const [i, value] of after.entries()) expect(Math.abs(value - before[i]), JSON.stringify({before, after})).toBeLessThan(3);
      await expect(dialog.locator("button.primary:visible")).toHaveCount(1);
      expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    }
    await stable();
    await say(spoken);
    await dialog.locator("[data-dictate]").click();
    const transcript = dialog.getByLabel("Temporary transcript");
    const toggle = dialog.getByRole("button", {name: "Transcript", exact: true});
    await expect(transcript).toHaveValue(spoken);
    await expect(transcript).toBeHidden();
    await stable();
    for (const control of [toggle, dialog.getByLabel("Temporary recording"),
      dialog.getByRole("button", {name: "Remove audio"}), field("notes")]) {
      await expect(control).toBeInViewport({ratio:.98});
    }
    const buttonY = (await toggle.boundingBox()).y;
    await toggle.press("Enter");
    await expect(toggle).toHaveAttribute("aria-expanded", "true");
    await expect(transcript).toBeEditable();
    // Growing the dialog must not put the destructive audio control under a second click.
    expect(Math.abs((await toggle.boundingBox()).y - buttonY)).toBeLessThan(3);
    await transcript.fill(answer);
    await toggle.click();
    await expect(transcript).toBeHidden();
    await click("Next question", dialog);
    await toggle.click();
    await expect(transcript).toHaveValue(answer);
    await expect(field("notes")).toHaveValue("");
    await click("Pause", dialog);
    expect(writes).toEqual([]);
    await privacy();
  });
}
