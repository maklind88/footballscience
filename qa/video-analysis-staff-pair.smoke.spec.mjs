import { test, expect } from "@playwright/test";

const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";

async function open(page, actor, clips) {
  await page.exposeFunction("staffRequest", (action, body) => {
    if (action === "clips") return { clips, viewerId:actor, pageSize:clips.length, versions:clips.map(c => c.id) };
    const input = JSON.parse(body).clip;
    const clip = { ...input, id:"tag-" + clips.length, ownerId:actor, ownerName:actor };
    clips.push(clip);
    return { clip };
  });
  await page.addInitScript(({matchId,videoId}) => {
    window.__videoAnalysisInitialState = {
      view:"workspace", match:{ id:matchId, event_type:"match" },
      video:{ id:videoId, match_id:matchId, duration_ms:5400000 },
      videoRef:{ durationMs:5400000, displayName:"Match" },
      players:[{ id:"p1", name:"Test", number:"1" }],
    };
    window.__videoAnalysisSmokeRequest = async (url, options) => {
      const action = url.searchParams.get("action");
      if (["clips","save-clip"].includes(action)) return Response.json(await window.staffRequest(action,options.body));
    };
  }, {matchId,videoId});
  await page.goto("/qa/video-analysis-browser-smoke.html");
  await expect(page.locator("[data-staff-picker]")).toHaveText("My tags");
}

const tag = page => page.locator("[data-video-analysis-player-tag]").first().click();
const blocks = page => page.locator(".video-analysis-clip-block");
const menu = page => page.locator("[data-staff-picker]").click();
async function all(page) {
  await menu(page);
  await page.locator("[data-staff-scope=all]").click();
}

test("two isolated staff views tag concurrently, recover a queued tag once and check the same match", async ({page,browser,baseURL}) => {
  const peer = await browser.newPage({ baseURL });
  const clips = [];
  try {
    await Promise.all([open(page,"Alex",clips),open(peer,"Sam",clips)]);
    await Promise.all([tag(page),tag(peer)]);
    await expect.poll(() => clips.length).toBe(2);
    for (const [tab,actor] of [[page,"Alex"],[peer,"Sam"]]) {
      await expect(blocks(tab)).toHaveCount(1);
      await expect(blocks(tab)).toHaveAttribute("data-video-analysis-seek", clips.find(c=>c.ownerId===actor).id);
      await all(tab);
      await expect(blocks(tab)).toHaveCount(2);
    }
    await page.context().setOffline(true);
    await expect(page.locator("[data-staff-refresh]")).toHaveAttribute("title",/Offline/);
    await Promise.all([tag(page),tag(peer)]);
    await expect(page.locator("[data-save-history] b")).toHaveText("1");
    await expect.poll(() => clips.length).toBe(3);
    await page.context().setOffline(false);
    await page.reload();
    await expect(page.locator("[data-staff-picker]")).toHaveText("My tags");
    await page.getByTitle("Save history").click();
    await page.getByText("Sync pending tags").click();
    await expect.poll(() => clips.length).toBe(4);
    await expect(blocks(peer)).toHaveCount(4);
    expect(clips.map(c=>c.ownerId).sort()).toEqual(["Alex","Alex","Sam","Sam"]);
  } finally { await peer.close(); }
});

test("timeline tools change the viewport without changing tags or staff", async ({page}, info) => {
  const clips = [];
  await open(page,"Alex",clips);
  await menu(page);
  await expect(page.locator("[data-staff-status]")).toContainText("Checked");
  await page.screenshot({path:info.outputPath("timeline.png")});
  const pane = page.locator("[data-video-analysis-timeline-pan]");
  const width = () => pane.evaluate(el=>el.scrollWidth);
  const before = await width();
  await page.locator("[data-fs-scale=in]").click();
  await expect.poll(width).toBeGreaterThan(before);
  await pane.evaluate(el => el.scrollLeft = el.scrollWidth);
  await menu(page);
  await page.locator("[data-fs-scale=center]").click();
  await expect.poll(()=>pane.evaluate(el=>el.scrollLeft)).toBe(0);
  await menu(page);
  await page.locator("[data-fs-scale=fit]").click();
  await expect.poll(width).toBe(before);
  await expect(page.locator("[data-staff-picker]")).toHaveText("My tags");
  expect(clips).toHaveLength(0);
});
