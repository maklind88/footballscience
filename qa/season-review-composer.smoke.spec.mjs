import { expect, test } from "@playwright/test";

async function compose(page, { note = null, today = "2030-11-07" } = {}) {
  await page.route("**/qa/reflection-composer", route => route.fulfill({
    contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css">' +
      '<link rel="stylesheet" href="/src/modules/season-review/season-review.css">' +
      '<main class="season-review platform-module-shell"></main>',
  }));
  await page.goto("/qa/reflection-composer");
  await page.evaluate(async ({ note, today }) => {
    const { showDialog } = await import("/src/modules/season-review/editor.mjs");
    const { buildCommand } = await import("/src/modules/season-review/forms.mjs");
    const { applyReviewCommand } = await import("/src/modules/season-review/domain.mjs");
    const season = { id: "season", label: "2030/31", startsOn: "2030-07-01", endsOn: "2031-06-30" };
    const model = { seasons: [season], followUps: [], reflections: note ? [note] : [],
      document: { seasonId: season.id, text: "# Private heading" } };
    const state = { model, season, today, parsed: { areas: ["Private heading"] } };
    const editor = showDialog(document.querySelector("main"), state, { type: "reflection", note },
      () => editor.close(), () => {
        const cmd = buildCommand(editor.form, editor, state);
        window.saved = applyReviewCommand(model, cmd).reflections[0];
        editor.close();
      });
  }, { note, today });
  return page.getByRole("dialog");
}

test("The coach can save one thought in any season without choosing a template or tags", async ({ page }, info) => {
  await page.setViewportSize({ width: 1180, height: 760 });
  const dialog = await compose(page);
  const field = dialog.getByRole("textbox", { name: "Reflection", exact: true });
  await expect(field).toBeFocused();
  await expect(dialog.locator("textarea:visible")).toHaveCount(1);
  await expect(dialog.getByRole("combobox")).toHaveCount(0);
  await expect(dialog.getByLabel("Date", { exact: true })).toHaveValue("2030-11-07");
  await expect(dialog.locator(".sr-compose-date")).toHaveText("Date");
  await expect(dialog.locator('[name="area"], [name="category"], [name="source"]')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath("compose.png") });
  await page.setViewportSize({ width: 320, height: 640 });
  await field.fill("More voices in the team talk today.");
  const save = dialog.getByRole("button", { name: "Save reflection" });
  await expect(save).toBeInViewport({ ratio: 1 });
  await page.screenshot({ path: info.outputPath("compose-mobile.png") });
  await save.click();
  expect(await page.evaluate(() => window.saved)).toMatchObject({ text: "More voices in the team talk today.",
    date: "2030-11-07", seasonId: "season", direction: "", category: "", source: "", area: "" });
});

test("Editing a past note preserves classifications and decision history independently of the original", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const note = { id: "legacy", seasonId: "season", text: "Meet earlier", date: "2030-11-10",
    direction: "Improve", category: "Develop", area: "1", source: "Staff Member", decision: "Invite the captains",
    rationale: "Leave time for questions", lesson: "Begin at ten", idp: { playerId: "player", focusId: "focus" } };
  const dialog = await compose(page, { note, today: "2032-04-11" });
  await expect(dialog).not.toContainText("Private heading");
  await expect(dialog.locator('[name="area"] option:checked')).toHaveText("Leadership");
  await dialog.getByText("More options").click();
  await dialog.getByRole("textbox", { name: "Reflection", exact: true }).fill("Start at 10 am");
  await dialog.getByRole("button", { name: "Save changes" }).click();
  expect(await page.evaluate(() => window.saved)).toMatchObject({ ...note, text: "Start at 10 am",
    revisions: [{ text: note.text, decision: note.decision, area: note.area }] });
});

test("The first day of the selected season is an explicit shortcut, never a silent change", async ({ page }) => {
  const dialog = await compose(page, { today: "2030-06-29" });
  await expect(dialog.locator(".sr-compose-date")).toHaveText("Date");
  const date = dialog.getByLabel("Date", { exact: true });
  await expect(date).toHaveValue("2030-06-29");
  await dialog.getByRole("button", { name: "Use 1 Jul 2030" }).click();
  await expect(date).toHaveValue("2030-07-01");
  await expect(dialog.locator(".sr-date-hint")).toBeHidden();
  await date.fill("2030-08-04");
  await expect(date).toHaveValue("2030-08-04");
});

test("A note outside today's season requires a date in that team's chosen range", async ({ page }) => {
  const dialog = await compose(page, { today: "2032-04-11" });
  const date = dialog.getByLabel("Date", { exact: true });
  await expect(date).toHaveValue("2032-04-11");
  await expect(dialog.getByRole("button", { name: "Use 30 Jun 2031" })).toBeVisible();
  await expect(date).toHaveAttribute("min", "2030-07-01");
  await expect(date).toHaveAttribute("max", "2031-06-30");
  await dialog.getByRole("textbox", { name: "Reflection", exact: true }).fill("A memory");
  const save = dialog.getByRole("button", { name: "Save reflection" });
  await save.click();
  await expect(date).toBeFocused();
  await date.fill("2031-01-28");
  await expect(dialog.locator(".sr-date-hint")).toBeHidden();
  await save.click();
  expect(await page.evaluate(() => window.saved.date)).toBe("2031-01-28");
});

async function stubVoice(page, option = "") {
  await page.addInitScript(option => {
    const log = window.voiceLog = [];
    window.Worker = class {
      constructor(path) { this.downloader = path.endsWith("voice-download.mjs"); }
      terminate() { log.push(this.downloader ? "download closed" : "engine closed"); }
      postMessage(message) {
        if (this.downloader && typeof message !== "string") throw new Error("Unexpected transfer");
        log.push(message.type || message);
        const reply = data => queueMicrotask(() => this.onmessage?.({ data }));
        if (message === "check-accurate-reflection" && option === "cold") return reply({ type: "permission" });
        if (this.downloader) return reply({ type: "files", files: { "sv/config.json": new ArrayBuffer(1) } });
        if (message.type === "load") return reply({ type: "ready" });
        if (!(message.samples instanceof Float32Array)) throw new Error("Not PCM");
        if (message.mixedFootball !== true) throw new Error("Mixed football dictation was not requested");
        if (option === "slow") return;
        if ("language" in message) throw new Error("Language should come from speech");
        reply({ type: "progress", part: 1, total: 2 });
        reply({ type: "result", text: log.filter(event => event === "mic").length === 1 ? "Vi tränar rest defence och pressing triggers." : "Next session." });
      }
    };
    Object.defineProperty(navigator, "mediaDevices", { value: { getUserMedia: async options => {
      log.push("mic");
      if (option === "denied") throw new DOMException("Denied", "NotAllowedError");
      if (option === "late") await new Promise(resolve => { window.grant = resolve; });
      return { getTracks: () => [{ stop: () => log.push("released") }] };
    } } });
    window.MediaRecorder = class {
      start() { this.state = "recording"; }
      stop() {
        this.state = "inactive";
        queueMicrotask(() => {
          this.ondataavailable({ data: new Blob(["test"], { type: "audio/webm" }) });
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
    URL.revokeObjectURL = url => { log.push("revoked"); revoke(url); };
  }, option);
}

test("One Record gesture starts a new private memo and Stop leaves editable text until Save", async ({ page }, info) => {
  await stubVoice(page);
  await page.setViewportSize({ width: 390, height: 812 });
  await page.clock.setFixedTime(new Date("2030-11-07T12:00:00"));
  const season = { id: "current", label: "2030", startsOn: "2030-01-01", endsOn: "2030-12-31" };
  const scope = { ok: true, version: 1, actorId: "owner", clubId: "club", teamId: "team",
    seasons: [season], reflections: [], followUps: [] };
  const writes = [];
  await page.route("**/api/season-review", route => {
    if (route.request().method() === "POST") writes.push(route.request().postDataJSON().command);
    return route.fulfill({ json: scope });
  });
  await page.route("**/qa/private-memo", route => route.fulfill({ contentType: "text/html",
    body: '<!doctype html><link rel="stylesheet" href="/styles.css">' +
      '<link rel="stylesheet" href="/src/modules/season-review/season-review.css"><main></main>' }));
  await page.goto("/qa/private-memo");
  await page.evaluate(async () => {
    const { mountSeasonReview } = await import("/src/modules/season-review/index.mjs");
    mountSeasonReview({ root: document.querySelector("main"), actorId: "owner", teamId: "team",
      getAuthToken: () => "qa-token", isCurrent: () => true });
  });
  const record = page.getByRole("button", { name: "Record", exact: true });
  await expect(record).toBeVisible();
  await record.evaluate(button => button.click());
  expect(await page.evaluate(() => window.voiceLog)).toEqual([]);
  await record.click();
  const memo = page.getByRole("dialog", { name: "Voice memo" });
  const stop = memo.getByRole("button", { name: /^Stop/ });
  await expect(stop).toBeFocused();
  await expect(memo.getByLabel("Date", { exact: true })).toHaveValue("2030-11-07");
  await expect(memo.locator(".sr-compose-actions")).toBeHidden();
  await expect(memo).toContainText("Only you");
  const save = memo.getByRole("button", { name: "Save reflection" });
  await expect(save).toBeDisabled();
  await page.screenshot({ path: info.outputPath("memo.png") });
  await stop.click();
  const text = memo.getByLabel("Reflection", { exact: true });
  await expect(text).toHaveValue("Vi tränar rest defence och pressing triggers.");
  await expect(text).toBeEditable();
  await expect(memo.getByLabel("Date", { exact: true })).toBeVisible();
  await expect(memo.locator(".sr-compose-actions")).toBeVisible();
  expect(await page.evaluate(() => window.voiceLog.filter(v => ["mic", "released"].includes(v)))).toEqual(["mic", "released"]);
  expect(writes).toEqual([]);
  await text.fill("Vi tränar rest defence.");
  await save.click();
  await expect(memo).toHaveCount(0);
  expect(writes).toHaveLength(1);
  expect(writes[0]).toMatchObject({ text: "Vi tränar rest defence.", seasonId: "current", date: "2030-11-07" });
  expect(JSON.stringify(writes)).not.toMatch(/audio|blob:|pressing triggers/i);
});

test("Record captures immediately, then the same clip is transcribed after one-time setup", async ({ page }, info) => {
  await stubVoice(page, "cold");
  await page.setViewportSize({ width: 390, height: 760 });
  const dialog = await compose(page);
  const record = dialog.locator("[data-dictate]");
  const field = dialog.getByLabel("Reflection", { exact: true });
  const save = dialog.getByRole("button", { name: "Save reflection" });
  await field.fill("Before.");
  expect(await page.evaluate(() => window.voiceLog)).toEqual([]);
  await record.click();
  await expect(record).toHaveText(/Stop/);
  expect(await page.evaluate(() => window.voiceLog)).toEqual(["mic", "check-accurate-reflection", "download closed"]);
  await expect(save).toBeDisabled();
  await page.screenshot({ path: info.outputPath("speech-running.png") });
  await record.click();
  await expect(dialog.getByRole("status")).toContainText("476 MB");
  expect(await page.evaluate(() => window.voiceLog)).toEqual(["mic", "check-accurate-reflection", "download closed", "released"]);
  await expect(dialog.locator("audio")).toBeVisible();
  await expect(field).toHaveValue("Before.");
  await page.screenshot({ path: info.outputPath("speech-setup.png") });
  await dialog.getByRole("button", { name: "Download" }).click();
  await expect(field).toHaveValue("Before.\nVi tränar rest defence och pressing triggers.");
  await expect(dialog.locator("audio")).toBeVisible();
  await page.screenshot({ path: info.outputPath("speech-finished.png") });
  await expect(dialog.getByLabel("Spoken language")).toHaveCount(0);
  await record.click();
  await expect(record).toHaveText(/Stop/);
  await record.click();
  await expect(field).toHaveValue("Before.\nVi tränar rest defence och pressing triggers.\nNext session.");
  await expect(dialog.locator(".sr-body")).toHaveJSProperty("scrollLeft", 0);
  expect(await page.evaluate(() => window.saved)).toBeUndefined();
  await field.fill("Reviewed.");
  await save.click();
  const { saved, voiceLog } = await page.evaluate(() => ({ saved: window.saved, voiceLog: window.voiceLog }));
  expect(saved.text).toBe("Reviewed.");
  expect(voiceLog.filter(a => a === "download-accurate-reflection")).toHaveLength(1);
  expect(voiceLog.filter(a => a === "load")).toHaveLength(1);
  expect(JSON.stringify(saved)).not.toMatch(/audio|wav|blob:|Next session|speech/i);
  expect(voiceLog.filter(a => a === "released")).toHaveLength(2);
  expect(voiceLog.filter(a => a === "revoked")).toHaveLength(2);
  expect(voiceLog.at(-2)).toBe("engine closed");
});

test("Denied microphone access leaves typing and manual save available", async ({ page }) => {
  await stubVoice(page, "denied");
  const dialog = await compose(page);
  await dialog.getByRole("button", { name: "Record" }).click();
  await expect(dialog.getByRole("status")).toContainText("Allow microphone access");
  await dialog.getByLabel("Reflection", { exact: true }).fill("Type instead");
  await dialog.getByRole("button", { name: "Save reflection" }).click();
  expect(await page.evaluate(() => window.saved.text)).toBe("Type instead");
});

test("A backgrounded editor releases the microphone and closing drops any late transcript", async ({ page }) => {
  await stubVoice(page, "slow");
  const dialog = await compose(page);
  await dialog.getByRole("button", { name: "Record" }).click();
  await expect(dialog.getByRole("button", { name: /Stop/ })).toBeVisible();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { value: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(dialog.getByRole("status")).toContainText("Transcribing");
  await expect(dialog.getByRole("button", { name: "Save reflection" })).toBeDisabled();
  await expect.poll(() => page.evaluate(() => window.voiceLog)).toContain("run");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  expect(await page.evaluate(() => window.voiceLog)).toEqual(["mic", "check-accurate-reflection", "download closed", "load", "released", "run", "engine closed", "revoked"]);
  expect(await page.evaluate(() => window.saved)).toBeUndefined();
});

test("Closing before permission arrives stops any late microphone stream", async ({ page }) => {
  await stubVoice(page, "late");
  const dialog = await compose(page);
  await dialog.getByRole("button", { name: "Record" }).click();
  await expect.poll(() => page.evaluate(() => window.voiceLog)).toContain("mic");
  await page.keyboard.press("Escape");
  await page.evaluate(() => window.grant());
  await expect.poll(() => page.evaluate(() => window.voiceLog)).toContain("released");
});

test("A transcript cannot replace or overflow the coach's existing note", async ({ page }) => {
  await stubVoice(page);
  const dialog = await compose(page);
  const field = dialog.getByLabel("Reflection", { exact: true });
  const original = "A".repeat(3999);
  await field.fill(original);
  await dialog.getByRole("button", { name: "Record" }).click();
  await dialog.getByRole("button", { name: /Stop/ }).click();
  await expect(dialog.getByRole("status")).toContainText("Text limit");
  await expect(field).toHaveValue(original);
  await field.fill("Shortened");
  await dialog.getByRole("button", { name: "Retry" }).click();
  await expect(field).toHaveValue("Shortened\nVi tränar rest defence och pressing triggers.");
  await dialog.getByRole("button", { name: "Remove audio" }).click();
  await expect(dialog.locator("audio")).toBeHidden();
  await expect(field).toHaveValue("Shortened\nVi tränar rest defence och pressing triggers.");
});
