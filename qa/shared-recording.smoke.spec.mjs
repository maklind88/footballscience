import { expect, test } from "@playwright/test";
import { setup, staffId } from "./helpers/sdp-workflow-fixture.mjs";

const words = "Hur gick träningen? Vi tränar rest defence och pressing triggers.";
test.use({ viewport: { width: 390, height: 844 } });

async function conversation(page, { denied = false, visual = false } = {}) {
  await page.addInitScript(({ denied, words }) => {
    const log = window.voiceLog = [];
    window.SpeechRecognition = window.webkitSpeechRecognition = undefined;
    let cached = false;
    window.Worker = class {
      constructor(path) { this.downloader = String(path).endsWith("voice-download.mjs"); }
      terminate() {}
      postMessage(message) {
        const reply = data => queueMicrotask(() => this.onmessage?.({ data }));
        log.push(message.type || message);
        if (this.downloader) {
          if (message === "download-reflection") cached = true;
          else if (message !== "check-reflection") throw new Error("Unexpected download request");
          return reply(cached ? { type: "files", files: { "sv/config.json": new ArrayBuffer(1) } } : { type: "permission" });
        }
        if (message.type === "load") return reply({ type: "ready" });
        if (!(message.samples instanceof Float32Array) || message.mixedFootball !== true || "language" in message) {
          throw new Error("Expected automatic Swedish and English football transcription");
        }
        // Simulate an interrupted first pass. Retry must reuse the same local clip.
        reply(log.filter(event => event === "run").length === 1 ? { type: "error" } : { type: "result", text: words });
      }
    };
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async () => {
      log.push("mic");
      if (denied) throw new DOMException("Denied", "NotAllowedError");
      return { getTracks: () => [{ stop: () => log.push("released") }] };
    } } });
    window.MediaRecorder = class {
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        queueMicrotask(() => {
          this.ondataavailable({ data: new Blob(["test-clip"], { type: "audio/webm" }) });
          this.onstop();
        });
      }
    };
    window.OfflineAudioContext = class {
      decodeAudioData() {
        return { numberOfChannels: 1, length: 1600, duration: .1, getChannelData: () => new Float32Array(1600).fill(.01) };
      }
    };
    const revoke = URL.revokeObjectURL.bind(URL);
    URL.revokeObjectURL = url => { log.push(url); revoke(url); };
  }, { denied, words });
  const writes = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/sdp") writes.push(request.postData());
  });
  const fixture = await setup(page);
  const { click, dialog } = fixture;
  const log = () => page.evaluate(() => window.voiceLog);
  await click("Start conversation with QA Assistant");
  await click("Record", dialog);
  await expect(dialog.getByRole("button", { name: "Everyone agrees · Start" })).toBeVisible();
  expect(await log()).not.toContain("mic");
  await expect(dialog.getByLabel("Spoken language")).toHaveCount(0);
  if (visual) await page.screenshot({ path: "/private/tmp/fs-sdp-common-consent.png" });
  await click("Everyone agrees · Start", dialog);
  const control = dialog.locator("[data-dictate]");
  if (!denied) await expect(control).toHaveText(/Stop 0:\d\d/);
  if (visual) await page.screenshot({ path: "/private/tmp/fs-sdp-common-active.png" });
  expect(await log()).not.toContain("download-reflection");
  return { ...fixture, control, log, writes };
}

test("SDP records before setup, retries locally and saves only reviewed text", async ({ page }) => {
  const { click, dialog, control, log, writes, save, data, errors } = await conversation(page, { visual: process.env.SDP_VISUAL_CHECK });
  await control.click();
  const download = dialog.locator("[data-speech-setup]");
  const audio = dialog.getByLabel("Temporary recording");
  await expect(download).toBeVisible();
  await expect(audio).toBeVisible();
  await expect(audio).toHaveAttribute("src", /^blob:/);
  const clip = await audio.getAttribute("src");
  expect(await log()).toEqual(expect.arrayContaining(["mic", "released", "check-reflection"]));
  expect(await log()).not.toContain("download-reflection");
  await download.click();
  await dialog.locator("[data-speech-retry]").click();
  await expect(dialog.getByLabel("Temporary transcript")).toHaveValue(words);
  await expect(audio).toHaveAttribute("src", clip);
  expect((await log()).filter(event => ["mic", "released", "download-reflection", "run"].includes(event)))
    .toEqual(["mic", "released", "download-reflection", "run", "run"]);
  await dialog.locator("[data-speech-clear]").click();
  await expect(audio).toBeHidden();
  expect(await log()).toContain(clip);
  await click("Finish conversation", dialog);
  const summary = dialog.getByLabel("Suggested summary");
  await expect(summary).not.toHaveValue("");
  expect(writes).toEqual([]);
  await summary.fill("Reviewed pressing cues.");
  await save("Approve & save");
  expect(data.plans[staffId].meetings[0].notes).toBe("Reviewed pressing cues.");
  expect(writes).toHaveLength(1);
  expect(writes[0]).not.toMatch(/blob:|audio|test-clip|transcript|rest defence|Hur gick/i);
  expect(await page.evaluate(() => [localStorage, sessionStorage].some(storage =>
    Object.values(storage).some(value => /test-clip|rest defence|Hur gick/i.test(value))))).toBe(false);
  expect(errors).toEqual([]);
});

test("Denying the microphone leaves manual notes available", async ({ page }) => {
  const { dialog, field, log, writes, errors } = await conversation(page, { denied: true });
  await expect(dialog).toContainText("Allow microphone access");
  await field("notes").fill("Manual note.");
  await expect(dialog.getByLabel("Temporary recording")).toBeHidden();
  expect((await log()).filter(event => event === "mic")).toHaveLength(1);
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("Pausing releases the microphone and resuming never restarts it", async ({ page }) => {
  const { click, dialog, control, log, writes, errors } = await conversation(page);
  await click("Pause", dialog);
  await click("Resume conversation");
  const clip = dialog.getByLabel("Temporary recording");
  const setup = dialog.locator("[data-speech-setup]");
  await expect(clip).toBeVisible();
  await expect(setup).toBeVisible();
  await expect(control).not.toHaveText(/Stop/);
  expect((await log()).filter(event => event === "mic" || event === "released")).toEqual(["mic", "released"]);
  await click("Finish conversation", dialog);
  await expect(dialog.locator(".sd-close-heading")).toBeHidden();
  await expect(setup).toBeVisible();
  await expect(clip).toBeVisible();
  await dialog.locator("[data-speech-clear]").click();
  await expect(clip).toBeHidden();
  await click("Finish conversation", dialog);
  await expect(dialog.locator(".sd-close-heading")).toBeVisible();
  expect(await log()).not.toContain("download-reflection");
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("First-use download can finish during recording without a second microphone or automatic save", async ({ page }) => {
  const { dialog, control, log, writes } = await conversation(page);
  const download = dialog.getByRole("button", { name: "Download" });
  await expect(download).toBeVisible();
  await download.click();
  await expect.poll(log).toContain("load");
  await expect(control).toHaveText(/Stop/);
  await control.click();
  await dialog.locator("[data-speech-retry]").click();
  await expect(dialog.getByLabel("Temporary transcript")).toHaveValue(words);
  expect((await log()).filter(event => ["mic", "released", "download-reflection"].includes(event)))
    .toEqual(["mic", "download-reflection", "released"]);
  expect(writes).toEqual([]);
});
