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
  await expect(page.locator("[data-staff-picker]")).toHaveAttribute("aria-label", "Timeline: My tags");
}

test("staff filters isolate rows and selection and refresh without changing clips", async ({ page }, info) => {
  await page.setViewportSize({ width: 1418, height: 758 });
  await open(page);
  const picker = page.locator("[data-staff-picker]");
  const blocks = page.locator(".video-analysis-clip-block");
  await expect(page.getByRole("group", { name: "Timeline staff filter" }).getByRole("button")).toHaveCount(1);
  await expect(blocks).toHaveCount(1);
  await expect(picker).toHaveText("My tags");
  await expect(page.locator(".fs-review-stats")).toContainText("1 tag");
  await expect(blocks).toHaveAttribute("data-video-analysis-seek", "a");
  await page.locator("[data-video-analysis-timeline-category]").click();
  await expect(blocks).toHaveAttribute("aria-pressed", "true");
  await picker.click();
  const menu = page.locator("#fs-timeline-staff");
  await expect(menu).toBeVisible();
  await page.screenshot({ path: info.outputPath("staff-picker.png") });
  await menu.getByRole("button", { name: /My tags/ }).click();
  await expect(menu).toBeHidden();
  await expect(picker).toBeFocused();
  await expect(blocks).toHaveAttribute("aria-pressed", "true");
  await picker.press("Enter");
  await expect(menu).toBeVisible();
  await menu.getByRole("button", { name: /All staff/ }).click();
  await expect(picker).toHaveText("All staff");
  await expect(page.locator(".fs-review-stats")).toContainText("3 tags");
  await expect(blocks).toHaveCount(3);
  await expect(page.locator('.video-analysis-clip-block[aria-pressed=true]')).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-timeline-category]")).toHaveCount(3);
  await picker.press("Space");
  await expect(menu).toBeVisible();
  await page.evaluate(() => window.staffClips.push({ ...window.staffClips[1], id: "later", start_ms: 60000, end_ms: 75000 }));
  await menu.getByRole("button", { name: "Refresh staff tags" }).click();
  await expect(menu).toBeHidden();
  await expect(blocks).toHaveCount(4);
  await expect(picker).toHaveText("All staff");
  await expect(page.locator(".fs-review-stats")).toContainText("4 tags");
  await picker.click();
  await menu.getByRole("checkbox", { name: /Sam/ }).check();
  await menu.getByRole("button", { name: "Apply" }).click();
  await expect(picker).toHaveText("Sam");
  await expect(blocks).toHaveCount(2);
  await picker.click();
  await menu.getByRole("checkbox", { name: /Unassigned/ }).check();
  await menu.getByRole("button", { name: "Apply" }).click();
  await expect(picker).toHaveText("2 selected");
  await expect(blocks).toHaveCount(3);
  await picker.click();
  await menu.getByRole("button", { name: /My tags/ }).click();
  await expect(blocks).toHaveCount(1);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(item => /save|archive|share|trim/.test(item.action)
    && !["saved-searches"].includes(item.action)))).toEqual([]);
});

test("timeline filters pair author and type with a single result count", async ({ page }, info) => {
  await page.setViewportSize({ width:1470, height:763 });
  await open(page);
  const filters = page.locator(".fs-timeline-filters");
  const picker = filters.locator("[data-staff-picker]");
  const view = filters.getByRole("combobox", { name:"Timeline view" });
  const summary = page.locator(".fs-review-stats");
  await expect(view.locator("option")).toHaveText(["All types", "Phase", "Sub-phase", "Player", "Unit"]);
  await expect(picker).toHaveText("My tags");
  await expect(summary).toContainText("1 tag");
  await expectCompactFilters(page);
  await page.screenshot({path:info.outputPath("filters-default.png")});
  await view.selectOption("player");
  await expect(summary).toContainText("0 tags");
  await picker.click();
  await expect(page.locator("[data-staff-scope=all]")).toHaveText("All staff 0");
  await page.locator("[data-staff-scope=all]").click();
  await expect(view).toHaveValue("player");
  await expect(picker).toHaveText("All staff");
  await view.selectOption("subPhase");
  await expect(summary).toContainText("3 tags");
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(3);
  await page.screenshot({path:info.outputPath("filters-active.png")});
  await picker.click();
  await page.locator("[data-staff-scope=mine]").click();
  await expect(view).toHaveValue("subPhase");
  await expect(summary).toContainText("1 tag");
});

test("quick staff views show authors, review distinct clips and clear without writes", async ({ page }, info) => {
  await page.setViewportSize({ width:1418, height:758 });
  await open(page);
  const bar = page.getByRole("group", { name:"Timeline tools" });
  const picker = bar.locator("[data-staff-picker]");
  const mine = page.locator("[data-staff-scope=mine]");
  const all = page.locator("[data-staff-scope=all]");
  const review = bar.getByRole("button", { name:"Review selected clips" });
  const timeline = page.locator("[data-video-analysis-timeline-module]");
  const blocks = page.locator(".video-analysis-clip-block");
  await picker.click();
  await expect(mine).toHaveText("My tags 1");
  await expect(all).toHaveText("All staff 3");
  await expect(review).toBeDisabled();
  await all.click();
  await expect(picker).toHaveText("All staff");
  await expect(timeline.locator(".fs-lane-author")).toHaveText(["My tags","Sam","Unassigned"]);
  await blocks.nth(1).click();
  await expect(bar).toContainText("1 situation · 1 tag · 0:15 video");
  await bar.locator("[data-timeline-observe]").click();
  const dialog = page.getByRole("dialog", { name:"Observations" });
  await expect(dialog).toContainText("Sam");
  await dialog.getByText("Cancel").click();
  await blocks.nth(0).click({ modifiers:["ControlOrMeta"] });
  await expect(bar).toContainText("1 situation · 2 tags · 0:15 video");
  await expect(bar.locator("[data-timeline-observe]")).toHaveCount(0);
  await timeline.screenshot({ path:info.outputPath("review.png") });
  await review.click();
  await expect(page.locator(".video-analysis-clip-review li")).toHaveCount(2);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("region", {name:"Clip preview"})).toBeHidden();
  await bar.getByLabel("Skip repeats").check();
  await expect(review).toContainText("Review 1");
  await review.click();
  await expect(page.getByRole("dialog", { name:"High Press", exact:true })).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Clip", { exact:true })).toBeVisible();
  await expect(page.locator(".video-analysis-clip-review li")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(timeline.locator('.video-analysis-clip-block[aria-pressed=true]')).toHaveCount(2);
  await bar.getByRole("button", { name:"Clear selection" }).click();
  await expect(timeline.locator('.video-analysis-clip-block[aria-pressed=true]')).toHaveCount(0);
  await expect(review).toBeDisabled();
  await picker.click();
  await mine.click();
  await expect(blocks).toHaveCount(1);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "save-clip"))).toEqual([]);
});

test("history opens just my saved tag without changing a multi-tag selection", async ({ page }, info) => {
  await open(page);
  const bar = page.getByRole("group", { name: "Timeline tools" });
  await bar.locator("[data-staff-picker]").click();
  await page.locator("[data-staff-scope=all]").click();
  await expect(bar).toContainText("2 situations · 3 tags · 0:30 video");
  const view = page.getByLabel("Timeline view", { exact:true });
  await view.selectOption("player");
  await expect(bar).toContainText("0 situations · 0 tags · 0:00 video");
  await view.selectOption("all");
  await expect(bar).toContainText("2 situations · 3 tags · 0:30 video");
  const blocks = page.locator(".video-analysis-clip-block");
  await blocks.nth(0).click();
  await blocks.nth(1).click({ modifiers: ["ControlOrMeta"] });
  for (const width of [320, 390, 768, 960, 1080, 1418]) {
    await page.setViewportSize({ width, height: 760 });
    expect(await bar.evaluate(el => [el, ...el.querySelectorAll("button")].every(b => b.scrollWidth <= b.clientWidth + 1)), String(width)).toBe(true);
    if (width === 390) await bar.screenshot({ path: info.outputPath("selected-mobile.png") });
  }
  await page.getByTitle("Save history").click();
  const dialog = page.getByRole("dialog", { name:"Save history" });
  await expect(dialog.locator("[data-fs-history-open]")).toHaveCount(1);
  await dialog.screenshot({ path: info.outputPath("history.png") });
  await dialog.getByTitle("Open High Press at 0:00:11").click();
  await expect(page.locator('dialog[data-video-analysis-clip-editor="a"]')).toBeVisible();
  await expect(page.getByRole("dialog").getByText("Clip", { exact:true })).toBeVisible();
  await expect(page.locator(".video-analysis-clip-review li")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(bar).toContainText("1 situation · 2 tags");
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "save-clip"))).toEqual([]);
});

async function captureCodeTimeline(page, path) {
  // Entering Code mode can replace the timeline node while the screenshot is being taken.
  const timeline = page.locator(".is-code-mode .video-analysis-fs-player-timeline");
  await expect(timeline).toBeVisible();
  const clip = await timeline.boundingBox();
  expect(clip).not.toBeNull();
  await page.screenshot({ clip, path });
}

async function expectCompactFilters(page) {
  // Code mode can replace the module. Compare all bounds from the same render.
  const timeline = page.locator("[data-video-analysis-timeline-module]");
  await expect(timeline.getByRole("combobox", { name:"Timeline view" })).toBeVisible();
  await expect(async () => {
    const { staff, tags, ruler, track, toolbar } = await timeline.evaluate(module => {
      const bounds = selector => module.querySelector(selector).getBoundingClientRect().toJSON();
      return {
        staff: bounds("[data-staff-picker]"), tags: bounds("[data-video-analysis-timeline-lane-select]"),
        ruler: bounds("[data-video-analysis-timeline-ruler]"), track: bounds(".video-analysis-lane__track"),
        toolbar: bounds(".video-analysis-timeline-toolbar"),
      };
    });
    expect(Math.abs(staff.y - tags.y)).toBeLessThanOrEqual(1);
    expect(tags.left - staff.right).toBeCloseTo(1);
    expect(tags.right).toBeLessThanOrEqual(page.viewportSize().width);
    expect(Math.abs(ruler.x - track.x)).toBeLessThanOrEqual(1);
    expect(ruler.height).toBeGreaterThanOrEqual(20);
    expect(toolbar.height).toBeLessThanOrEqual(24);
  }).toPass({ timeout:3000 });
}

test("timeline tools fit a small screen and Code mode even with a single clip selected", async ({ page }, info) => {
  await page.setViewportSize({ width:390, height:760 });
  await open(page);
  await page.locator(".video-analysis-clip-block").click();
  const bar = page.getByRole("group", { name:"Timeline tools" });
  for (const width of [320, 390, 768, 1418]) {
    await page.setViewportSize({width, height:760});
    await expect(bar).toBeVisible();
    await expectCompactFilters(page);
    expect(await bar.evaluate(el => el.getBoundingClientRect().right)).toBeLessThanOrEqual(width + 1);
    expect(await bar.evaluate(el => [...el.querySelectorAll("button"), el].every(b => b.scrollWidth <= b.clientWidth + 1))).toBe(true);
    if (width === 390) await bar.screenshot({path:info.outputPath("phone.png")});
  }
  await page.locator("[data-video-analysis-code-mode]").click();
  await expect(page.locator(".is-code-mode .video-analysis-clip-block")).toBeInViewport();
  await expectCompactFilters(page);
  await captureCodeTimeline(page, info.outputPath("code-timeline.png"));
});

test("mobile Code mode keeps selected clips visible below timeline tools", async ({ page }, info) => {
  await page.setViewportSize({width:390, height:760});
  await open(page);
  await page.locator(".video-analysis-clip-block").click();
  await page.locator("[data-video-analysis-code-mode]").click();
  await expect(page.locator(".is-code-mode .video-analysis-clip-block")).toBeInViewport({ratio:0.9});
  await expectCompactFilters(page);
  await captureCodeTimeline(page, info.outputPath("phone-code.png"));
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
  await expect(page.locator("[data-staff-picker]")).toHaveAttribute("aria-label", "Timeline: My tags");
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(1);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(r=>r.action === "save-clip"))).toEqual([]);
});

test("training starts in the current staff member's own view even if it is empty", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 });
  await open(page, "coach-c", "training");
  const picker = page.locator("[data-staff-picker]");
  await expect(picker).toHaveText("My tags");
  await expect(page.locator(".fs-review-stats")).toContainText("0 tags");
  await picker.click();
  const all = page.locator('[data-staff-scope="all"]');
  await expect(all).toHaveText(/All staff\s*3/);
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(0);
  await all.click();
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(3);
  await page.reload();
  await expect(picker).toHaveAttribute("aria-label", "Timeline: My tags");
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(0);
});
