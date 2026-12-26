import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import ffmpeg from "ffmpeg-static";
import { buildLocalVideoHandleIdentity } from "../src/modules/video-analysis/services/localVideoSessionService.js";
import { plannerPreview, sessionPlannerImport } from "../src/modules/video-analysis/services/sessionPlannerImport.js";

const id = "1a4e615e-f3e7-4fc7-bb70-a02db63c9152";
const date = "2027-01-12";
const calendar = page => page.locator(".video-analysis-calendar-month");
const day = page => calendar(page).getByLabel("12/01/2027", { exact: true });
const dialog = page => page.getByRole("dialog", { name: "Add IDP session" });

async function setup(page) {
  await page.clock.setFixedTime(new Date("2027-01-09T12:00:00Z"));
  await page.addInitScript(({ id, date }) => {
    Object.defineProperty(window, "showOpenFilePicker", { value: undefined });
    const events = [
      ["meeting", "Staff Conference"], ["other", "Benchmarking"], ["travel", "Travel IMG"],
      ["training", "Lift"], ["training", "IDP"], ["training", "Training"], ["match", "Orlando"],
    ].map(([eventType, title], index) => ({
      eventType, title, matchDate: eventType === "match" ? "2027-01-16" : date, scheduleEventId: "event-" + index,
    }));
    window.__videoAnalysisSmokeRequest = (url, options) => {
      const action = url.searchParams.get("action");
      const body = JSON.parse(options.body || "{}");
      const match = JSON.parse(sessionStorage.getItem("idp-match") || "null");
      if (action === "matches") return Response.json({ ok: true, matches: match ? [match] : [], scheduleCandidates: events });
      if (action === "create-idp-session") {
        const record = { id, title: body.name ? "IDP - " + body.name : "IDP", match_date: body.date,
          metadata: { eventType: "training", sessionKind: "idp", scheduleDayKey: body.date } };
        sessionStorage.setItem("idp-match", JSON.stringify(record));
        return Response.json({ ok: true, match: record });
      }
      if (action === "create-local-video-source") {
        const video = { id: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725", match_id: id, duration_ms: body.durationMs };
        sessionStorage.setItem("idp-match", JSON.stringify({ ...match, latest_video: video }));
        return Response.json({ ok: true, match, video, source: { id: "manual-source", match_id: id, video_id: video.id } });
      }
    };
  }, { id, date });
  await page.goto("/qa/video-analysis-browser-smoke.html?reset=1&workspace=1");
  await expect(calendar(page).locator(".video-analysis-calendar-event span")).toHaveText(["Training", "Orlando"]);
}

test("calendar only shows team activities and keeps manual IDP separate on the same day", async ({ page }, testInfo) => {
  await setup(page);
  await day(page).click({ button: "right" });
  await expect(dialog(page)).toContainText("12 January 2027");
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  expect(await page.evaluate(() => sessionStorage.getItem("idp-match"))).toBeNull();
  await page.setViewportSize({ width: 390, height: 844 });
  await day(page).getByRole("button", { name: /Add IDP/ }).click();
  await dialog(page).getByLabel("Session name").fill("Finishing");
  await page.screenshot({ path: testInfo.outputPath("idp-calendar-mobile.png") });
  await dialog(page).getByRole("button", { name: "Save IDP session" }).click();
  await expect(day(page)).toContainText("IDP - Finishing");
  await page.reload();
  await expect(day(page)).toContainText("IDP - Finishing");
  await expect(day(page).locator(".video-analysis-calendar-event")).toHaveCount(2);
  await day(page).getByRole("button", { name: /IDP - Finishing/ }).click();
  await expect(page.locator(".video-analysis-player__bar h2")).toHaveText("IDP - Finishing (12 January 2027)");
  await expect(page.getByRole("button", { name: "Add IDP video" })).toBeVisible();
});

test("calendar IDP video goes to the new session and not the team's schedule link", async ({ page }, testInfo) => {
  await setup(page);
  await day(page).getByRole("button", { name: /Training/ }).click({ button: "right" });
  const chooser = page.waitForEvent("filechooser");
  await dialog(page).getByRole("button", { name: "Add video" }).click();
  const buffer = execFileSync(ffmpeg, ["-v","error","-f","lavfi","-i","testsrc2=size=256x144:rate=25",
    "-t","2","-c:v","libx264","-pix_fmt","yuv420p","-movflags","frag_keyframe+empty_moov","-f","mp4","pipe:1"]);
  await (await chooser).setFiles({ name: "session.mp4", mimeType: "video/mp4", buffer });
  await expect(dialog(page)).toContainText("session.mp4");
  await page.screenshot({ path: testInfo.outputPath("idp-calendar-desktop.png") });
  await dialog(page).getByRole("button", { name: "Save and open" }).click();
  await expect(page.locator("[data-video-analysis-video]")).toBeVisible();
  const writes = () => page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "create-local-video-source"));
  await expect.poll(writes).toHaveLength(1);
  expect((await writes())[0].body).toMatchObject({ matchId: id, matchDate: date, eventType: "training", scheduleEventId: "" });
  await page.reload();
  await expect(day(page).getByRole("button", { name: /IDP Ready to analyse/ })).toBeVisible();
  await expect(day(page).getByRole("button", { name: /Training Needs video/ })).toBeVisible();
});

test("manual IDP cannot inherit a team plan or supply a local file on date alone", async () => {
  const state = { canEdit: true, match: { id, match_date: date, metadata: { sessionKind: "idp", eventType: "training" } },
    video: { id: "video" } };
  const context = { getTrainingPlan: () => { throw new Error("Squad plan must not be read"); } };
  expect(sessionPlannerImport(state, context)).toBeNull();
  expect(await plannerPreview(state, context)).toBeNull();
  expect(buildLocalVideoHandleIdentity(state)).toMatchObject({ matchId: id, videoId: "video", scheduleDayKey: "", matchDate: "" });
});
