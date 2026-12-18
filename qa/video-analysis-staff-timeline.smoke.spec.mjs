import { expect, test } from "@playwright/test";

async function open(page, actor = "coach-a", type = "match") {
  await page.addInitScript(({ actor, type }) => {
    const match_id = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
    const video_id = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
    const base = { match_id, video_id, phase: "Out of Possession", sub_phase: "High Press",
      start_ms: 11000, end_ms: 26000, metadata: { clipKind: "subPhase" }, visibility: "team" };
    window.staffClips = [
      { ...base, id: "a", owner_id: "coach-a", owner_name: "Alex" },
      { ...base, id: "b", created_by: "coach-b", created_by_name: "Sam" },
      { ...base, id: "old", start_ms: 30000, end_ms: 45000 },
    ];
    window.__videoAnalysisInitialState = {
      view: "workspace", match: { id: match_id, event_type: type }, video: { id: video_id, match_id },
      videoRef: { durationMs: 120000, displayName: "Timeline" },
    };
    window.__videoAnalysisSmokeRequest = url => {
      if (url.searchParams.get("action") !== "clips") return;
      const list = window.staffClips;
      const data = { viewerId: actor, versions: [String(list.length)], pageSize: list.length };
      if (url.searchParams.get("timeline") === "check") return Response.json(data);
      return Response.json({ ...data, clips: list });
    };
  }, { actor, type });
  await page.goto("/qa/video-analysis-browser-smoke.html");
  await expect(page.locator("[data-staff-picker]")).toHaveText("My tags");
}

test("staff filters isolate rows and selection and refresh without changing clips", async ({ page }, info) => {
  await page.setViewportSize({ width: 1418, height: 758 });
  await open(page);
  const picker = page.locator("[data-staff-picker]");
  const blocks = page.locator(".video-analysis-clip-block");
  await expect(blocks).toHaveCount(1);
  await expect(blocks).toHaveAttribute("data-video-analysis-seek", "a");
  await page.locator("[data-video-analysis-timeline-category]").click();
  await expect(blocks).toHaveAttribute("aria-pressed", "true");
  await picker.click();
  const menu = page.locator("#fs-timeline-staff");
  await expect(menu).toBeVisible();
  await page.screenshot({ path: info.outputPath("staff-picker.png") });
  await menu.getByRole("button", { name: /All staff/ }).click();
  await expect(blocks).toHaveCount(3);
  await expect(page.locator('.video-analysis-clip-block[aria-pressed=true]')).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-timeline-category]")).toHaveCount(3);
  await page.evaluate(() => window.staffClips.push({ ...window.staffClips[1], id: "later", start_ms: 60000, end_ms: 75000 }));
  await expect(blocks).toHaveCount(4);
  await picker.click();
  await menu.getByRole("checkbox", { name: /Sam/ }).check();
  await menu.getByRole("button", { name: "Apply" }).click();
  await expect(picker).toHaveText("Sam");
  await expect(blocks).toHaveCount(2);
  await picker.click();
  await menu.getByRole("checkbox", { name: /Unassigned/ }).check();
  await menu.getByRole("button", { name: "Apply" }).click();
  await expect(blocks).toHaveCount(3);
  await picker.click();
  await menu.getByRole("button", { name: /My tags/ }).click();
  await expect(blocks).toHaveCount(1);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(item => /save|archive|share|trim/.test(item.action)
    && !["saved-searches"].includes(item.action)))).toEqual([]);
});

test("other staff tags at this time never change the timeline filter or unsaved note", async ({ page }) => {
  await page.setViewportSize({ width:390, height:760 });
  await open(page);
  await page.locator(".video-analysis-clip-block").click();
  await page.locator('[data-fs-session="observations"]').click();
  const modal = page.getByRole("dialog", { name:"Observations" });
  await modal.locator("textarea").fill("My unfinished note");
  await expect(modal.locator(".fs-moment-list article")).toHaveCount(0);
  await modal.locator("[data-moment-scope=all]").click();
  await expect(modal.locator(".fs-moment-list article")).toHaveCount(1);
  await expect(modal.locator(".fs-moment-list")).toContainText("Sam");
  await modal.locator("[data-moment-scope=mine]").click();
  await expect(modal.locator("textarea")).toHaveValue("My unfinished note");
  expect(await modal.locator("section").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-staff-picker]")).toHaveText("My tags");
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(1);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(r=>r.action === "save-clip"))).toEqual([]);
});

test("training starts in the current staff member's own view even if it is empty", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await open(page, "coach-c", "training");
  const picker = page.locator("[data-staff-picker]");
  await picker.click();
  const all = page.locator('[data-staff-scope="all"]');
  await expect(all).toHaveText(/All staff\s*3/);
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(0);
  await all.click();
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(3);
  await page.reload();
  await expect(picker).toHaveText("My tags");
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(0);
});
