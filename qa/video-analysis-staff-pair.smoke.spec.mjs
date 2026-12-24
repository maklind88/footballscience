import { test, expect } from "@playwright/test";

const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";

async function open(page, actor, clips, messages = []) {
  await page.exposeFunction("staffRequest", (action, body) => {
    if (action === "bench-inbox") return { messages, viewerId: actor };
    if (action === "send-bench-clip") {
      const row = JSON.parse(body);
      messages.push({ ...row, id:row.requestId, createdAt:new Date().toISOString() });
      return { sent:true };
    }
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
      if (["clips","save-clip","bench-inbox","send-bench-clip"].includes(action)) return Response.json(await window.staffRequest(action,options.body));
    };
  }, {matchId,videoId});
  await page.goto("/qa/video-analysis-browser-smoke.html");
  await expect(page.locator("[data-staff-picker]")).toHaveAttribute("aria-label", "Timeline: My tags");
}

const tag = page => page.locator("[data-video-analysis-player-tag]").first().click();
const blocks = page => page.locator(".video-analysis-clip-block");
const menu = page => page.locator("[data-staff-picker]").click();

test("bench sends only an explicit team reference, and opens it without changing the other coach's timeline", async ({ page,browser,baseURL }) => {
  const peer = await browser.newPage({ baseURL });
  const messages = [];
  const clips = [{ id:crypto.randomUUID(), matchId, videoId, revision:2, startMs:2000, endMs:17000,
    subPhase:"High Press", phase:"Out of Possession", ownerId:"Alex", visibility:"team" }];
  try {
    await Promise.all([open(page,"Alex",clips,messages), open(peer,"Sam",clips,messages)]);
    await menu(peer);
    await peer.getByRole("button", { name:"Bench inbox" }).click();
    const inbox = peer.getByRole("dialog", { name:"Bench inbox" });
    await expect(inbox).toContainText("No messages");
    await blocks(page).first().dblclick();
    await page.getByRole("button", { name:"Match bench" }).click();
    const bench = page.getByRole("dialog", { name:"Match bench" });
    await bench.locator("textarea").fill("My private preview");
    await bench.getByText("Share with staff").click();
    await expect(bench.locator("textarea")).toHaveValue("");
    await expect(bench.getByText("Head coach")).toBeHidden();
    expect(messages).toHaveLength(0);
    await bench.locator("textarea").fill("Look at <line 2>");
    await bench.getByText("Send to all staff").click();
    await expect(bench.getByText("Send to all staff")).toBeDisabled();
    await expect(bench).toContainText("Sent to the staff");
    expect(messages).toHaveLength(1);
    expect(messages[0]).toMatchObject({ message:"Look at <line 2>", revision:2, clipId:clips[0].id, videoId, matchId });
    await inbox.getByRole("button", { name:"Refresh inbox" }).click();
    await inbox.getByText("Look at <line 2>").click();
    await expect(peer.getByRole("region", { name:"Clip preview" })).toBeVisible();
    await expect(peer.locator("[data-match-bench]")).toHaveCount(0);
    await expect(peer.locator("[data-staff-picker]")).toHaveAttribute("aria-label", "Timeline: My tags");
    await expect(blocks(peer)).toHaveCount(0);
  } finally { await peer.close(); }
});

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
    await expect(page.locator("[data-staff-warning]")).toHaveText("Offline");
    await expect(page.locator("[data-staff-warning]")).toBeVisible();
    await expect(page.locator("[data-staff-refresh]")).toHaveAttribute("title",/Offline/);
    await Promise.all([tag(page),tag(peer)]);
    await expect(page.locator("[data-save-history] b")).toHaveText("1");
    await expect.poll(() => clips.length).toBe(3);
    await page.context().setOffline(false);
    await page.reload();
    await expect(page.locator("[data-staff-picker]")).toHaveAttribute("aria-label", "Timeline: My tags");
    await page.getByTitle("Save history").click();
    await page.getByText("Sync pending tags").click();
    await expect.poll(() => clips.length).toBe(4);
    await expect(blocks(peer)).toHaveCount(4);
    expect(clips.map(c=>c.ownerId).sort()).toEqual(["Alex","Alex","Sam","Sam"]);
  } finally { await peer.close(); }
});

test("a colleague's new tag updates the count while I search the roster, without switching my view", async ({page,browser,baseURL}) => {
  const peer = await browser.newPage({baseURL});
  const clips = [];
  try {
    await Promise.all([open(page,"Alex",clips),open(peer,"Sam",clips)]);
    await page.getByTitle("Open player list").click();
    const search = page.getByRole("searchbox", {name:"Find player by name or shirt number"});
    await search.fill("Tes");
    await tag(peer);
    await expect(page.locator("[data-staff-scope=all]")).toHaveText("All staff 1");
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("Tes");
    await expect(page.locator("[data-staff-picker]")).toHaveText("My tags");
    await expect(page.locator(".fs-review-stats")).toContainText("0 tags");
    await expect(blocks(page)).toHaveCount(0);
    await all(page);
    await expect(blocks(page)).toHaveCount(1);
    await expect(page.locator(".fs-lane-author")).toHaveText("Sam");
    expect(clips).toHaveLength(1);
  } finally { await peer.close(); }
});

test("timeline tools change the viewport without changing tags or staff", async ({page}, info) => {
  const clips = [];
  await open(page,"Alex",clips);
  await expect(page.locator("[data-staff-status]")).toContainText("Checked");
  await page.screenshot({path:info.outputPath("timeline.png")});
  const pane = page.locator("[data-video-analysis-timeline-pan]");
  const width = () => pane.evaluate(el=>el.scrollWidth);
  const before = await width();
  await page.locator("[data-fs-scale=in]").click();
  await expect.poll(width).toBeGreaterThan(before);
  await pane.evaluate(el => el.scrollLeft = el.scrollWidth);
  await page.locator("[data-fs-scale=center]").click();
  await expect.poll(()=>pane.evaluate(el=>el.scrollLeft)).toBe(0);
  await page.locator("[data-fs-scale=fit]").click();
  await expect.poll(width).toBe(before);
  await expect(page.locator("[data-staff-picker]")).toHaveAttribute("aria-label", "Timeline: My tags");
  expect(clips).toHaveLength(0);
});
