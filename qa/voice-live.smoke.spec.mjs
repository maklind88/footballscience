import { test, expect } from "@playwright/test";
import { setup } from "./helpers/sdp-workflow-fixture.mjs";

test.use({ viewport: { width: 390, height: 844 } });

const question = "Hur gick träningen?";
const answer = "Vi jobbade med rest defence.";
const action = "I will send video tomorrow.";
const draft = "Vi jobbade med pressen.";
const transcript = [question, answer, action].join(" ");

// Matching PCM in the worklet and recorded clip. Each level identifies a
// different utterance so omitted or duplicated phrases change the final text.
async function microphone(page) {
  await page.addInitScript(({ question, answer, action, draft }) => {
    const blocks = [];
    const state = window.speechQA = { starts: 0, stops: 0, checks: [], runs: [] };
    window.SpeechRecognition = window.webkitSpeechRecognition = undefined;
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => {
      state.starts++;
      const track = { stop() { state.stops++; } };
      return { getTracks: () => [track], getAudioTracks: () => [track] };
    } } });
    window.AudioContext = class {
      sampleRate = 16000;
      state = "running";
      audioWorklet = { async addModule() {} };
      async resume() {}
      async close() {}
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
    };
    window.AudioWorkletNode = class {
      port = { close() {} };
      connect() {
        state.feed = (count, level) => {
          for (let n = 0; n < count; n++) {
            const data = new Float32Array(1600).fill(level);
            blocks.push(data.slice());
            this.port.onmessage?.({ data });
          }
        };
      }
      disconnect() { state.feed = null; }
    };
    window.MediaRecorder = class {
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        queueMicrotask(() => {
          this.ondataavailable({ data: new Blob(["clip"], { type: "audio/webm" }) });
          this.onstop();
        });
      }
    };
    window.OfflineAudioContext = class {
      decodeAudioData() {
        const samples = new Float32Array(blocks.length * 1600);
        blocks.forEach((block, i) => samples.set(block, i * 1600));
        return { numberOfChannels: 1, length: samples.length, duration: samples.length / 16000, getChannelData: () => samples };
      }
    };
    window.Worker = class {
      constructor(path) { this.loader = path.endsWith("voice-download.mjs"); }
      terminate() {}
      postMessage(message) {
        const reply = data => queueMicrotask(() => this.onmessage?.({ data }));
        if (this.loader) {
          state.checks.push(message);
          return reply({ type: "files", files: { "sv/config.json": new ArrayBuffer(1) } });
        }
        if (message.type === "load") return reply({ type: "ready" });
        const { samples, preview } = message;
        if (!(samples instanceof Float32Array) || !message.mixedFootball || "language" in message) {
          throw new Error("Expected automatic bilingual football transcription");
        }
        state.runs.push({ preview: Boolean(preview), accurate: Boolean(message.accurate) });
        const first = samples.includes(.03125), last = samples.includes(.0625);
        const text = [first && question, first && (preview ? draft : answer), last && action].filter(Boolean).join(" ");
        if (preview) reply({ type: "partial", partial: question });
        reply({ type: "result", text });
      }
    };
  }, { question, answer, action, draft });
}

async function live(page, dialog, field, reflection) {
  const panel = dialog.locator("[data-speech-live]");
  const text = panel.locator("[data-speech-text]");
  const toggle = panel.locator("[data-speech-toggle]");
  const control = dialog.locator("[data-dictate]");
  const before = await field.inputValue();
  await control.click();
  if (!reflection) {
    expect(await page.evaluate(() => window.speechQA.starts)).toBe(0);
    await dialog.getByRole("button", { name: "Everyone agrees · Start" }).click();
  }
  await expect(control).toHaveText(/Stop/);
  await page.waitForFunction(() => Boolean(window.speechQA.feed));
  await page.evaluate(() => window.speechQA.feed(26, .03125));
  await expect(text).toBeVisible();
  await expect(text).toContainText(question);
  await expect(text).toContainText(draft);
  await expect(field).toHaveValue(before);
  expect(await text.getAttribute("name")).toBeNull();
  expect(await dialog.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.SDP_VISUAL_CHECK) {
    await page.screenshot({ path: "/private/tmp/fs-sdp-live-" + (reflection ? "sr" : "sdp") + ".png" });
  }
  await expect(toggle).toHaveText("Hide");
  await toggle.click();
  await expect(text).toBeHidden();
  await expect(toggle).toHaveText("Show");
  await page.evaluate(() => {
    window.speechQA.feed(14, .03125);
    window.speechQA.feed(8, 0);
    window.speechQA.feed(12, .0625);
  });
  await expect(text).toBeHidden();
  await toggle.click();
  await expect(text).toBeVisible();
  await expect(field).toHaveValue(before);
  expect(await page.evaluate(() => window.speechQA.stops)).toBe(0);
  if (reflection) await control.click();
  else await dialog.getByRole("button", { name: "Finish conversation" }).click();
  await expect(field).toHaveValue((before ? before + "\n" : "") + transcript);
  await expect(panel).toBeHidden();
  const state = await page.evaluate(() => {
    const { starts, stops, checks, runs } = window.speechQA;
    return { starts, stops, checks, runs, storage: JSON.stringify([localStorage, sessionStorage]) };
  });
  expect(state).toMatchObject({ starts: 1, stops: 1, checks: [reflection ? "check-accurate-reflection" : "check-reflection"] });
  const finals = state.runs.filter(run => !run.preview);
  expect(finals.length).toBeGreaterThan(0);
  for (const run of finals) expect(run.accurate).toBe(reflection);
  for (const phrase of [question, answer, action, draft]) expect(state.storage).not.toContain(phrase);
}

test("SDP shows speech before finish and leaves the final action unapproved", async ({ page }) => {
  await microphone(page);
  const writes = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/sdp") writes.push(request.postData());
  });
  const { dialog, click, errors } = await setup(page);
  await click("Start conversation with QA Assistant");
  await live(page, dialog, dialog.getByLabel("Temporary transcript"), false);
  await expect(dialog.getByLabel("Suggested summary")).toHaveValue(answer);
  await expect(dialog.getByLabel("Agreed action", { exact: true })).toHaveValue(action);
  await expect(dialog.locator("[data-accept-step]")).not.toBeChecked();
  await expect(dialog.getByRole("button", { name: "Approve & save" })).toBeVisible();
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("Season Review replaces provisional speech once, keeps prior typing and closes privately", async ({ page }) => {
  await microphone(page);
  await page.route("**/qa/live-reflection", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css">' +
      '<link rel="stylesheet" href="/src/modules/season-review/season-review.css">' +
      '<main class="season-review platform-module-shell"></main>',
  }));
  await page.goto("/qa/live-reflection");
  await page.evaluate(async () => {
    const { showDialog } = await import("/src/modules/season-review/editor.mjs");
    const season = { id: "season", label: "2030/31", startsOn: "2030-07-01", endsOn: "2031-06-30" };
    const model = { seasons: [season], followUps: [], reflections: [] };
    const state = { model, season, today: "2030-11-07", parsed: { areas: [] } };
    const editor = showDialog(document.querySelector("main"), state, { type: "reflection" },
      () => editor.close(), () => { window.saved = true; });
  });
  const dialog = page.getByRole("dialog");
  const field = dialog.getByLabel("Reflection", { exact: true });
  await field.fill("Earlier note.");
  await live(page, dialog, field, true);
  await expect(field).toBeEditable();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => [window.speechQA.starts, window.speechQA.stops, Boolean(window.saved)])).toEqual([1, 1, false]);
});
