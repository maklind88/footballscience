import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import ffmpegPath from "ffmpeg-static";
import { sessionPlannerPlayerBoardColorOptions as palette } from "../src/modules/session-planner/session-planner-options.mjs";

async function open(page, width = 1418, eventType = "training", setup = null, media = "", durationMs = 600000) {
  await page.setViewportSize({ width, height: 758 });
  await page.addInitScript(({ eventType, setup, media, durationMs }) => {
    const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
    const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
    const clips = [{ id: "other", matchId, videoId, phase: "Out of Possession", subPhase: "High Press",
      startMs: 10000, endMs: 25000, metadata: { clipKind: "subPhase" }, ownerId: "b", ownerName: "Ben", visibility: "team" }];
    let trainingSetup = setup || { revision: 0, groups: [], exercises: [] };
    window.__videoAnalysisInitialState = {
      view: "workspace", match: { id: matchId, event_type: eventType }, video: { id: videoId, match_id: matchId, duration_ms: durationMs },
      videoRef: { durationMs, displayName: "Training" },
      timeline: { playheadMs: setup ? 42000 : 0 },
      players: Array.from({ length: 28 }, (_, i) => ({ id: "p" + i, number: String(i), name: "Player " + i })),
    };
    window.__videoAnalysisSmokePlayers = window.__videoAnalysisInitialState.players;
    if (!eventType) Object.assign(window.__videoAnalysisInitialState, { match: null, video: null, videoRef: null });
    if (window.__videoAnalysisTrainingPlans) window.__videoAnalysisInitialState.match.schedule_day_key = "2026-06-02";
    if (window.__videoAnalysisPlannedLineups) Object.assign(window.__videoAnalysisInitialState.match, {
      match_date: "2026-05-31", schedule_event_id: "schedule-match-1",
    });
    if (media) {
      const state = window.__videoAnalysisInitialState;
      state.timeline.playheadMs = 0;
      state.video.duration_ms = state.videoRef.durationMs = 20000;
      state.videoRef.objectUrl = URL.createObjectURL(new Blob([Uint8Array.from(atob(media), c => c.charCodeAt(0))], {type:"video/mp4"}));
      state.videoRef.playbackCompatibility = { status:"supported", canPlay:true };
    }
    window.__videoAnalysisSmokeRequest = (url, options) => {
      const action = url.searchParams.get("action");
      if (action === "clips") return Response.json({ clips: durationMs ? clips : [], trainingSetup, viewerId: "a", pageSize: clips.length,
        versions: [String(clips.length), String(trainingSetup.revision)] });
      if (action === "save-training-setup") {
        const body = JSON.parse(options.body);
        if (body.expectedRevision !== trainingSetup.revision) return Response.json({ ok: false }, { status: 409 });
        trainingSetup = { ...body.setup, revision: trainingSetup.revision + 1 };
        return Response.json({ setup: trainingSetup });
      }
      if (action === "save-clip") {
        const input = JSON.parse(options.body).clip;
        const clip = { ...input, id: "mine" + clips.length, ownerId: "a", notes: input.note ? [{ note: input.note }] : [] };
        clips.push(clip);
        return Response.json({ clip });
      }
    };
  }, { eventType, setup, media, durationMs });
  await page.goto("/qa/video-analysis-browser-smoke.html");
  await expect(page.locator("[data-staff-picker]")).toHaveAttribute("aria-label", "Timeline: My tags");
}

const saves = page => page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "save-clip").map(r => r.body.clip));
const planWrites = page => page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "save-training-setup").map(r => r.body));

async function captureStableElement(row, path) {
  // The row may be replaced between font loading and the screenshot.
  await expect(async () => { await row.screenshot({ path }); }).toPass({ timeout:5000 });
}

async function holdDrill(page, name, edge, fraction) {
  const button = page.getByRole("button", {name, exact:true});
  const handle = edge === "move" ? button : button.locator(`[data-exercise-edge=${edge}]`);
  await handle.hover({trial:true});
  // Read both coordinates in one layout pass, even if staff sync just repainted.
  const { x, y, width } = await handle.evaluate(el => {
    const box = el.getBoundingClientRect();
    const track = el.closest(".fs-exercise-segment").parentElement.getBoundingClientRect();
    return { x:box.left + box.width/2, y:box.top + box.height/2, width:track.width };
  });
  await page.mouse.move(x,y);
  await page.mouse.down();
  await page.mouse.move(x+fraction*width,y,{steps:6});
  await expect(page.locator(".fs-exercise-hint")).toHaveText(/\d+:\d\d:\d\d - \d+:\d\d:\d\d/);
}

async function dragDrill(page, name, edge, fraction, cancel = false) {
  await holdDrill(page, name, edge, fraction);
  if (cancel) await page.keyboard.press("Escape");
  await page.mouse.up();
  await expect(page.locator(".fs-exercise-hint, .fs-exercise-segment[aria-busy]")).toHaveCount(0);
  await expect(page.getByRole("dialog",{name:"Exercises"})).toHaveCount(0);
}

test("training without media uses the 75-minute plan for seeking and keeps one timed bib on the correct exercise", async ({page}) => {
  const times = [0,720,2100,3300,4500];
  const exercises = ["Possession (4v4+3)", "Game Exercise", "Possession (Find Zone 3)", "Mid Sized Games"].map((name,i) => ({
    id:crypto.randomUUID(), name, pitch:"Pitch 1", startMs:times[i]*1000, endMs:times[i+1]*1000,
    groups:Array.from({length:28},(_,j)=>({playerId:"p"+j,bib:palette[(j+i)%6].label})),
  }));
  await open(page,1418,"training",{revision:1,groups:[],exercises},"",0);
  const btn = name => page.getByRole("button",{name,exact:true});
  const roster = page.locator("[data-video-analysis-player-tag]");
  const verify = async (i, changed = false) => {
    const expected = exercises[i].groups.map(g => changed && g.playerId==="p14" ? "Red" : g.bib);
    await expect.poll(()=>roster.evaluateAll(els=>els.map(el=>el.dataset.bib))).toEqual(expected);
  };
  await expect(page.locator("[data-video-analysis-player-duration-time]")).toContainText("1:15:00");
  await expect(btn("Play")).toBeDisabled();
  await verify(0);
  const ruler = page.locator("[data-video-analysis-timeline-ruler]");
  await ruler.hover({trial:true});
  const bounds = await ruler.boundingBox();
  await page.mouse.click(bounds.x+bounds.width*0.30,bounds.y+bounds.height/2);
  await verify(1);
  await btn("Groups").click();
  const dialog = page.getByRole("dialog",{name:"Training groups"});
  await expect(dialog.getByRole("button",{name:/^From 22:/})).toHaveAttribute("aria-pressed","true");
  await dialog.locator('[data-id="p14"]').selectOption("Red");
  await btn("Save groups").click();
  await verify(1,true);
  const sent = await page.evaluate(()=>window.__videoAnalysisRequests.find(r=>r.action==="save-training-setup").body.setup);
  expect(sent.exercises.flatMap(ex=>ex.bibChanges)).toEqual([{playerId:"p14",atMs:expect.any(Number),bib:"Red"}]);
  await btn("Back five seconds").click();
  await verify(1);
  await btn("Forward five seconds").click();
  await verify(1,true);
  await btn("Forward five seconds").click();
  await verify(1,true);
  for (const i of [2,3,0,1]) {
    await btn(exercises[i].name).click();
    await verify(i);
  }
  expect(await saves(page)).toEqual([]);
});

test("exercise edges leave a genuine break, preserve the next block and protect existing bib changes", async ({page},info)=>{
  const [first,second] = ["Possession","Game"].map((name,i)=>({
    id:crypto.randomUUID(),name,pitch:"Pitch 1",startMs:i?720000:0,endMs:i?2100000:720000,
    groups:[{playerId:"p0",bib:i?"Green":"Blue"}],
    bibChanges:i?[]:[{playerId:"p0",atMs:600000,bib:"Red"}],
  }));
  await open(page,1418,"training",{revision:1,groups:[{playerId:"p0",bib:"Black"}],exercises:[first,second]},"",0);
  const button = name => page.getByRole("button",{name,exact:true});
  const editor = page.getByRole("dialog",{name:"Exercises"});
  const row = page.locator(".fs-drill-row");
  const ruler = page.locator("[data-video-analysis-timeline-ruler]");
  await dragDrill(page,"Game","start",80/2100);
  const [write] = await planWrites(page);
  expect(write.expectedRevision).toBe(1);
  expect(write.setup.exercises[0]).toEqual(first);
  expect(write.setup.exercises[1].endMs).toBe(2100000);
  const start = write.setup.exercises[1].startMs;
  expect(start/1000).toBeCloseTo(800,-1);
  await button("Game").hover({trial:true});
  const bounds = await ruler.boundingBox();
  await page.mouse.click(bounds.x+bounds.width*760/2100,bounds.y+bounds.height/2);
  await expect(row.locator("[aria-current=time]")).toHaveCount(0);
  await expect(page.locator(".fs-active-drill")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-player-tag=p0]")).not.toHaveAttribute("data-bib",/Blue|Red|Green|Black/);
  await captureStableElement(row, info.outputPath("exercise-break.png"));
  await dragDrill(page,"Possession","end",25/2100);
  await button("Exercises").click();
  await expect(editor.locator("[name=start]").last()).toHaveValue(String(start/1000));
  expect(Number(await editor.locator("[name=end]").first().inputValue())).toBeCloseTo(745,-1);
  await editor.locator("[data-at-clock=end]").first().click();
  expect(Number(await editor.locator("[name=end]").first().inputValue())).toBeCloseTo(760,-1);
  await button("Cancel").click();
  await dragDrill(page,"Possession","end",-160/2100);
  expect((await planWrites(page))[2].setup.exercises[0].endMs).toBe(601000);
  await button("Exercises").click();
  await editor.locator("[name=end]").first().fill("590");
  await button("Save exercises").click();
  await expect(editor.getByRole("alert")).toContainText("bib change");
  await button("Cancel").click();
  expect(await planWrites(page)).toHaveLength(3);
  await button("Game").click();
  await expect(page.locator("[data-video-analysis-player-tag=p0]")).toHaveAttribute("data-bib","Green");
});

async function plannedTraining(page, trainingCount = 1) {
  const colors = Object.fromEntries(Array.from({length:28}, (_,i) => ["p" + i, palette[i % palette.length].value]));
  await page.addInitScript(plan => { window.__videoAnalysisTrainingPlans = {"2026-06-02":plan}; }, {
    palette, trainingCount, blocks:[
      {title:"Rondo", minutes:4, playerBoardColors:colors},
      {title:"Press", minutes:6, playerBoardColors:{p0:"#fbbf24"}},
    ],
  });
  await open(page, 1418, "training", {revision:0, exercises:[], groups:[]});
}

test("planned blocks appear without a write and a drag saves the same exercise identities", async ({page}) => {
  await plannedTraining(page);
  const blocks = page.locator(".fs-exercise-segment");
  await expect(blocks).toHaveText(["Rondo","Press"]);
  const ids = await blocks.evaluateAll(rows => rows.map(r=>r.dataset.id));
  await expect(page.locator("[data-video-analysis-player-tag=p0]")).toHaveAttribute("data-bib","Blue");
  expect(await planWrites(page)).toEqual([]);
  await page.reload();
  await expect(blocks).toHaveText(["Rondo","Press"]);
  expect(await blocks.evaluateAll(rows=>rows.map(r=>r.dataset.id))).toEqual(ids);
  await dragDrill(page,"Press","start",0.1);
  const writes = await planWrites(page);
  expect(writes).toHaveLength(1);
  expect(writes[0].expectedRevision).toBe(0);
  expect(writes[0].setup.exercises.map(ex=>ex.id)).toEqual(ids);
  expect(writes[0].setup.exercises[0].groups).toHaveLength(28);
  expect(writes[0].setup.exercises[1].startMs/1000).toBeCloseTo(300,-1);
});

test("moving a block both ways carries its timed bib, leaves the playhead alone and supports cancel", async ({page},info)=>{
  const exercise = { id:crypto.randomUUID(), name:"Rondo", pitch:"Pitch 1",startMs:120000,endMs:240000,
    groups:[{playerId:"p0",bib:"Blue"}], bibChanges:[{playerId:"p0",atMs:165000,bib:"Red"}] };
  await open(page,1418,"training",{revision:5,groups:[],exercises:[exercise]});
  const block = page.locator(".fs-exercise-segment");
  const title = await block.getAttribute("title");
  await dragDrill(page,"Rondo","move",-0.1,true);
  await expect(block).toHaveAttribute("title",title);
  const clock = page.locator("[data-video-analysis-player-current-time]");
  await expect(clock).toHaveText("0:00:42");
  expect(await planWrites(page)).toHaveLength(0);
  await dragDrill(page,"Rondo","move",0.15);
  await expect(clock).toHaveText("0:00:42");
  await dragDrill(page,"Rondo","move",-0.1);
  await expect(clock).toHaveText("0:00:42");
  const writes = await planWrites(page);
  expect(writes.map(w=>w.expectedRevision)).toEqual([5,6]);
  for (const [i,{setup:{exercises:[moved]}}] of writes.entries()) {
    expect(moved.startMs/1000).toBeCloseTo(i?150:210,-1);
    expect(moved.endMs-moved.startMs).toBe(120000);
    expect(moved.bibChanges[0].atMs-moved.startMs).toBe(45000);
  }
  await expect(page.locator(".fs-active-drill")).toHaveCount(0);
  await page.locator(".fs-drill-row").screenshot({path:info.outputPath("moved-block.png")});
  await block.click();
  await expect(page.locator(".fs-active-drill")).toHaveText(/Rondo/);
  expect(await planWrites(page)).toHaveLength(2);
  expect(await saves(page)).toEqual([]);
});

test("a staff conflict restores the original times and adjacent blocks cannot overwrite each other", async ({page})=>{
  await plannedTraining(page);
  const block = page.getByRole("button",{name:"Rondo",exact:true});
  await expect(block).toHaveAttribute("title",/0:04:00/);
  const original = await block.getAttribute("title");
  await dragDrill(page,"Rondo","end",0.08);
  expect(await planWrites(page)).toHaveLength(0);
  await page.evaluate(()=>{
    const initial = window.__videoAnalysisSmokeRequest;
    window.__videoAnalysisSmokeRequest = (url,options)=>url.searchParams.get("action")==="save-training-setup"
      ? Response.json({ok:false,reason:"The plan changed. Reopen this session before saving."},{status:409})
      : initial(url,options);
  });
  await dragDrill(page,"Rondo","end",-0.08);
  await expect(page.getByRole("alert")).toContainText(/plan changed|save|409/i);
  await expect(block).toHaveAttribute("title",original);
  expect(await planWrites(page)).toHaveLength(1);
});

test("Session Planner prefills 28 players and six colors, with a timed correction only in this exercise", async ({page}, info) => {
  await plannedTraining(page);
  await expect(page.locator(".fs-exercise-segment")).toHaveCount(2);
  await page.getByTitle("Edit exercises").click();
  const editor = page.getByRole("dialog", {name:"Exercises"});
  await expect(editor.locator("[name=name]").first()).toHaveValue("Rondo");
  await expect(editor.locator("[name=start]").last()).toHaveValue("240");
  await expect(editor.locator("[name=end]").last()).toHaveValue("600");
  await editor.screenshot({path:info.outputPath("planner-import.png")});
  await editor.getByText("Save exercises").click();
  const players = page.locator("[data-video-analysis-player-tag]");
  const player = page.locator("[data-video-analysis-player-tag=p0]");
  await expect(player).toHaveAttribute("data-bib","Blue");
  expect(await players.evaluateAll(buttons => buttons.map(button => button.dataset.bib))).toEqual(
    Array.from({length:28}, (_,i) => palette[i % palette.length].label));
  const groups = page.locator("[data-fs-session=groups]");
  await groups.click();
  const dialog = page.getByRole("dialog",{name:"Training groups"});
  await expect(dialog.getByText("From 00:42")).toHaveAttribute("aria-pressed","true");
  await dialog.locator('[data-id="p0"]').selectOption("Red");
  await dialog.screenshot({path:info.outputPath("timed-bibs.png")});
  await page.setViewportSize({width:390,height:758});
  expect(await dialog.locator("section").evaluate(el=>el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.setViewportSize({width:1418,height:758});
  await dialog.getByText("Save groups").click();
  await expect(player).toHaveAttribute("data-bib","Red");
  await player.click();
  await expect.poll(async () => (await saves(page))[0]?.metadata?.trainingExercise?.groups).toEqual([{playerId:"p0",bib:"Red"}]);
  await page.locator(".fs-drill-row").getByText("Rondo").click();
  await expect(player).toHaveAttribute("data-bib","Blue");
  await page.locator(".fs-drill-row").getByText("Press").click();
  await expect(player).toHaveAttribute("data-bib","Yellow");
  await page.locator(".video-analysis-clip-block").first().click();
  await expect(player).toHaveAttribute("data-bib","Red");
  await groups.click();
  await dialog.getByRole("button",{name:/Remove change/}).click();
  await dialog.getByText("Save groups").click();
  await expect(player).toHaveAttribute("data-bib","Blue");
  expect((await saves(page)).length).toBe(1);
});

test("two sessions on one date require an explicit plan choice and cancel leaves the setup untouched", async ({page}) => {
  await plannedTraining(page, 2);
  await page.getByTitle("Review Session Planner exercises").click();
  const editor = page.getByRole("dialog", {name:"Exercises"});
  await expect(editor.locator("[name=name]")).toHaveValue("");
  await editor.getByText("Use plan for this video").click();
  await expect(editor.locator("[name=name]").first()).toHaveValue("Rondo");
  await editor.getByText("Cancel").click();
  await expect(page.locator(".fs-exercise-segment")).toHaveCount(0);
  expect(await page.evaluate(() => window.__videoAnalysisRequests.filter(r => r.action === "save-training-setup"))).toEqual([]);
});

test("match roster searches safely, tags by number and offers a substitution without changing the lineup on cancel", async ({ page }, info) => {
  await open(page, 1418, "match");
  await page.getByTitle("Open player list").click();
  const roster = page.locator(".fs-roster");
  const find = roster.getByRole("searchbox");
  await find.pressSequentially("gm");
  await expect(find).toHaveValue("gm");
  await expect(roster.getByText("No matching players")).toBeVisible();
  await find.fill("Player");
  await find.press("Enter");
  expect(await saves(page)).toHaveLength(0);
  await find.fill("0");
  await expect(roster.locator("[data-video-analysis-player-tag]:visible")).toHaveCount(1);
  await find.press("Enter");
  await expect.poll(async () => (await saves(page))[0]?.players[0]?.playerId).toBe("p0");
  await roster.getByText("Lineup").click();
  for (let i = 0; i < 11; i++) await page.locator(".fs-starter input").nth(i).check();
  await page.getByText("Save lineup").click();
  await roster.locator('[data-bib="Starting XI"][data-fs-session]').click();
  await expect(roster.locator("[data-video-analysis-player-tag]")).toHaveCount(11);
  await page.screenshot({ clip: await roster.boundingBox(), path: info.outputPath("lineup.png") });
  await roster.getByTitle("Substitution at video time").click();
  await expect(page.locator(".fs-sub [name=at]")).toHaveValue("0");
  await page.locator(".fs-sub [name=outId]").selectOption("p0");
  await page.locator(".fs-sub [name=inId]").selectOption("p27");
  await page.getByRole("dialog").getByText("Cancel").click();
  await expect(roster.locator("[data-video-analysis-player-tag=p0]")).toHaveCount(1);
  await expect(roster.locator("[data-video-analysis-player-tag=p27]")).toHaveCount(0);
  await roster.getByText("Tags").click();
  await expect(page.getByTitle("Open player list")).toBeVisible();
  expect(await saves(page)).toHaveLength(1);
});

test("roster tags all 28 exactly once, keeps selections when searching and fits narrow panels", async ({ page }, info) => {
  await open(page);
  await page.getByTitle("Open player list").click();
  const roster = page.locator(".fs-roster");
  await roster.getByText("Select all").click();
  const find = roster.getByRole("searchbox");
  await find.fill("27");
  await expect(roster.getByText("Deselect all")).toBeHidden();
  await find.press("Enter");
  await expect(roster.getByText("Tag 27 players")).toBeVisible();
  await roster.locator("[data-video-analysis-player-tag=p27]").click();
  await expect(roster.locator("[data-video-analysis-player-tag][aria-pressed=true]")).toHaveCount(28);
  expect(await roster.locator(".fs-roster-grid").evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true);
  await roster.screenshot({ path: info.outputPath("roster.png") });
  await page.setViewportSize({ width: 390, height: 758 });
  expect(await roster.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await roster.getByText("Tag 28 players").click();
  await expect.poll(() => saves(page)).toHaveLength(1);
  expect(new Set((await saves(page))[0].players.map(p => p.playerId)).size).toBe(28);
});

test("roster bib picker counts all 28, discards cancelled edits and tags just the chosen group", async ({ page }, info) => {
  await open(page);
  await page.getByTitle("Open player list").click();
  const roster = page.locator(".fs-roster");
  const editor = page.getByRole("dialog", { name: "Training groups" });
  const swatch = color => editor.locator('.fs-bib-palette [data-bib="' + color + '"]');
  const names = editor.locator("[data-assign-player]");
  await roster.getByText("Groups").click();
  await names.first().click();
  await editor.getByText("Cancel").click();
  await roster.getByText("Groups").click();
  await expect(swatch("")).toHaveText("None 28");
  for (const [index, color] of ["Blue", "Red", "Green"].entries()) {
    await swatch(color).click();
    for (let i = 0; i < 7; i++) await names.nth(index * 7 + i).click();
    await expect(swatch(color)).toHaveText(color + " 7");
  }
  await expect(swatch("")).toHaveText("None 7");
  await editor.locator("section").evaluate(el => el.scrollTop = 0);
  await editor.screenshot({ path: info.outputPath("groups.png") });
  await editor.getByText("Save groups").click();
  await expect(roster.locator('.fs-bibs [data-bib="Red"]')).toHaveText("Red 7");
  await page.screenshot({ clip: await roster.boundingBox(), path: info.outputPath("groups-roster.png") });
  await roster.locator('.fs-bibs [data-bib="Red"]').click();
  await expect(roster.locator("[data-video-analysis-player-tag]")).toHaveCount(7);
  await roster.getByText("Select Red").click();
  await roster.getByText("Tag 7 players").click();
  await expect.poll(() => saves(page)).toHaveLength(1);
  await expect(roster.getByText("Tag 0 players")).toBeDisabled();
  expect((await saves(page))[0].players.map(p => p.playerId)).toEqual(["p7","p8","p9","p10","p11","p12","p13"]);
});

test("a slow individual save does not clear the next selection or its search", async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const request = window.__videoAnalysisSmokeRequest;
    window.__videoAnalysisSmokeRequest = async (url, options) => {
      if (url.searchParams.get("action") === "save-clip") {
        await new Promise(resolve => { window.releaseTag = resolve; });
      }
      return request(url, options);
    };
  });
  await page.getByTitle("Open player list").click();
  const roster = page.locator(".fs-roster");
  await roster.locator("[data-video-analysis-player-tag=p0]").click();
  await expect(roster.locator('[data-feedback-state="pending"]')).toHaveCount(1);
  await roster.getByText("Multi-select").click();
  await roster.locator("[data-video-analysis-player-tag=p2]").click();
  await roster.getByRole("searchbox").fill("27");
  await page.evaluate(() => window.releaseTag());
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(1);
  await expect(roster.getByText("Tag 1 player", { exact: true })).toBeEnabled();
  await expect(roster.getByRole("searchbox")).toHaveValue("27");
  await expect(roster.getByRole("searchbox")).toBeFocused();
});

test("Code mode offers the same player list while the tag panel header is hidden", async ({ page }, info) => {
  await open(page);
  await page.locator("[data-video-analysis-code-mode]").click();
  const dock = page.locator(".is-code-mode .video-analysis-code-window-dock");
  await dock.getByTitle("Open player list").click();
  await expect(dock.locator(".fs-roster [data-video-analysis-player-tag]")).toHaveCount(28);
  await dock.getByText("Select all", { exact: true }).click();
  await expect(dock.getByText("Tag 28 players")).toBeVisible();
  await page.screenshot({ clip: await dock.boundingBox(), path: info.outputPath("code-players.png") });
  await dock.getByText("Cancel").click();
  await dock.getByText("Tags", { exact: true }).click();
  await expect(dock.getByTitle("Open player list")).toBeVisible();
  expect(await saves(page)).toEqual([]);
});

test("queue a new tag offline, reload and sync in the same staff session", async ({ page }) => {
  await open(page);
  await page.evaluate(() => Object.defineProperty(navigator, "onLine", { value:false, configurable:true }));
  await page.locator("[data-video-analysis-player-tag]").first().click();
  await expect(page.locator("[data-save-history] b")).toHaveText("1");
  expect(await saves(page)).toHaveLength(0);
  await page.reload();
  await page.getByTitle("Save history").click();
  await page.getByText("Sync pending tags").click();
  await expect.poll(() => saves(page)).toHaveLength(1);
  expect((await saves(page))[0].retryViewer).toBe("a");
  await expect(page.locator("[data-save-history] b")).toHaveCount(0);
});

test("match halves preview decoded frames at both edges before release and Escape restores the original frame", async ({page}) => {
  const media = execFileSync(ffmpegPath, ["-loglevel", "error", "-f", "lavfi", "-i", "color=red:size=160x90:rate=10",
    "-vf", "drawbox=color=blue:t=fill:enable='gte(t,10)'", "-t", "20", "-c:v", "libx264", "-g", "10",
    "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"]).toString("base64");
  const exercises = [
    { id:"first", name:"1st half", pitch:"Match", startMs:0, endMs:8000 },
    { id:"second", name:"2nd half", pitch:"Match", startMs:15000, endMs:20000 },
  ];
  await open(page, 1470, "match", { revision:1, groups:[{playerId:"p0",bib:"Starting XI"},{playerId:"p1",bib:"Bench"}],
    substitutions:[{outId:"p0",inId:"p1",atMs:10000}], exercises }, media, 0);
  const video = page.locator("[data-video-analysis-video]");
  const checkFrame = async (time, color) => {
    await expect.poll(() => video.evaluate(el => {
      if (el.seeking || el.readyState < 2 || !el.paused) return null;
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(el, 0, 0, 1, 1);
      const [r,,b] = ctx.getImageData(0, 0, 1, 1).data;
      return [Math.round(el.currentTime * 1000), r > 200 ? "red" : b > 200 ? "blue" : "other"];
    })).toEqual([time * 1000, color]);
    await expect(page.locator("[data-video-analysis-player-current-time]")).toHaveText("0:00:" + String(time).padStart(2, "0"));
    await expect.poll(() => page.locator(".video-analysis-playhead").first().evaluate(el => parseFloat(el.style.left))).toBeCloseTo(time * 5);
  };
  await video.evaluate(el => el.play());
  await holdDrill(page, "1st half", "end", 0.2);
  await checkFrame(12, "blue");
  await expect(page.locator(".fs-exercise-hint")).toBeVisible();
  expect(await planWrites(page)).toHaveLength(0);
  await page.mouse.up();
  await expect.poll(() => planWrites(page)).toHaveLength(1);
  await checkFrame(12, "blue");
  await holdDrill(page, "1st half", "start", 0.2);
  await checkFrame(4, "red");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await checkFrame(12, "blue");
  expect(await planWrites(page)).toHaveLength(1);
  await holdDrill(page, "1st half", "end", 0.3);
  await checkFrame(15, "blue");
  await page.mouse.up();
  await expect.poll(async () => (await planWrites(page)).map(w => w.setup.exercises[0].endMs)).toEqual([12000,15000]);
  expect(await saves(page)).toEqual([]);
});

test("match halves start at 45/15/45 and resize or move without moving tags or substitutions", async ({page},info) => {
  const groups = [{playerId:"p0",bib:"Starting XI"},{playerId:"p1",bib:"Bench"}];
  const substitutions = [{outId:"p0",inId:"p1",atMs:3900000}];
  await open(page,1470,"match",{revision:3,groups,substitutions,exercises:[]},"",9000000);
  const row = page.locator(".fs-drill-row");
  const halves = row.locator(".fs-half-segment");
  await expect(halves).toHaveCount(2);
  await expect(row.locator(".fs-half-time")).toHaveText("HT · 15:00");
  await expect(halves.first()).toHaveAttribute("title",/0:00:00 - 0:45:00/);
  await expect(halves.last()).toHaveAttribute("title",/1:00:00 - 1:45:00/);
  await captureStableElement(row, info.outputPath("match-default.png"));
  await dragDrill(page,"1st half","end",0.02,true);
  expect(await planWrites(page)).toEqual([]);
  await dragDrill(page,"1st half","end",0.02);
  await dragDrill(page,"2nd half","move",0.03);
  await dragDrill(page,"2nd half","start",-0.01);
  await dragDrill(page,"2nd half","end",0.02);
  await expect(page.locator(".fs-training-editor")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-player-current-time]")).toHaveText("0:00:42");
  const writes = await planWrites(page);
  expect(writes.map(w => w.expectedRevision)).toEqual([3,4,5,6]);
  for (const w of writes) {
    expect(w.matchSetup).toBe(true);
    expect(w.setup.groups).toEqual(groups);
    expect(w.setup.substitutions).toEqual(substitutions);
    expect(w.setup.exercises.map(ex=>ex.id)).toEqual(writes[0].setup.exercises.map(ex=>ex.id));
  }
  const [first,second] = writes.at(-1).setup.exercises;
  expect(first.endMs/1000).toBeCloseTo(2880,-2);
  expect(second.startMs/1000).toBeCloseTo(3780,-2);
  expect(second.endMs/1000).toBeCloseTo(6750,-2);
  await dragDrill(page,"1st half","end",0.3);
  await expect(row.locator(".fs-half-time")).toHaveCount(0);
  expect((await planWrites(page)).at(-1).setup.exercises[0].endMs).toBe(second.startMs);
  expect(await saves(page)).toEqual([]);
});

test("match halves work without media and keep the selected half when first saved", async ({page}) => {
  await open(page,1470,"match",null,"",0);
  await expect(page.locator(".video-analysis-timeline-tick b").last()).toHaveText("1:45:00");
  const second = page.getByRole("button",{name:"2nd half",exact:true});
  await second.click();
  await expect(page.locator("[data-video-analysis-player-current-time]")).toHaveText("1:00:00");
  await dragDrill(page,"2nd half","end",-0.04);
  await expect(second).toHaveAttribute("aria-pressed","true");
  await expect(page.locator(".fs-half-time")).toHaveText("HT · 15:00");
  await page.getByTitle("Edit halves").click();
  const first = page.locator(".fs-half").first();
  await first.locator("[data-at-clock=end]").click();
  await expect(first.locator("[name=end]")).toHaveValue("3600");
  await page.getByText("Cancel",{exact:true}).click();
  expect(await planWrites(page)).toHaveLength(1);
});

test("match halves can add, edit and tag extra time on the recording", async ({page},info) => {
  await open(page,1470,"match",null,"",9000000);
  await page.getByTitle("Edit halves").click();
  const dialog = page.getByRole("dialog",{name:"Match halves"});
  await dialog.getByText("Add extra time").click();
  const extras = dialog.locator(".fs-half");
  await expect(extras).toHaveCount(4);
  await expect(extras.last().locator("[name=end]")).toHaveValue("8100");
  await dialog.screenshot({ path:info.outputPath("match-editor.png") });
  await page.setViewportSize({width:320,height:640});
  expect(await dialog.locator("section").evaluate(s=>s.scrollWidth<=s.clientWidth)).toBe(true);
  await page.setViewportSize({width:1470,height:763});
  await dialog.getByText("Save halves").click();
  await dragDrill(page,"Extra time 2","move",0.02);
  const periods = (await planWrites(page)).at(-1).setup.exercises;
  expect(periods[3].endMs-periods[3].startMs).toBe(900000);
  expect(periods[3].startMs).toBeGreaterThan(periods[2].endMs);
  await page.locator(".fs-drill-row").screenshot({path:info.outputPath("match-extra.png")});
  await page.getByRole("button",{name:"Extra time 2",exact:true}).click();
  await page.locator("[data-video-analysis-player-tag]:enabled").first().click();
  await expect.poll(async () => (await saves(page))[0]?.metadata.matchHalf).toBe("Extra time 2");
});

test("match lineup and standalone second half", async ({ page }) => {
  await open(page, 1418, "match");
  await page.getByText("Lineup", { exact: true }).click();
  const checks = page.locator(".fs-starter input");
  for (let i = 0; i < 11; i++) await checks.nth(i).check();
  await expect(checks.nth(11)).toBeDisabled();
  await page.getByText("Save lineup").click();
  const filter = page.getByRole("combobox", { name: "Filter match players" });
  await expect(filter.locator("option")).toHaveText(["All players (28)", "Starting XI (11)", "Bench (17)"]);
  await filter.selectOption("Bench");
  await expect(page.locator("[data-video-analysis-player-tag]:enabled")).toHaveCount(17);
  const panel = page.locator(".fs-player-select");
  await panel.getByRole("button", { name: "Multi-select" }).click();
  await panel.getByRole("button", { name: "Select Bench (17)" }).click();
  await expect(page.locator('[data-video-analysis-player-tag][aria-pressed=true][data-bib="Bench"]')).toHaveCount(17);
  await panel.getByRole("button", { name: "Cancel" }).click();
  await filter.selectOption("Starting XI");
  await expect(page.locator("[data-video-analysis-player-tag]:enabled")).toHaveCount(11);
  await panel.getByRole("button", { name: "Multi-select" }).click();
  await panel.getByRole("button", { name: "Select Starting XI (11)" }).click();
  await expect(page.locator('[data-video-analysis-player-tag][aria-pressed=true]')).toHaveCount(11);
  await panel.getByRole("button", { name: "Cancel" }).click();
  expect(await saves(page)).toEqual([]);
  await page.getByTitle("Edit halves").click();
  await page.locator(".fs-half").first().locator("[type=checkbox]").uncheck();
  const half = page.locator(".fs-half").last();
  await half.locator("[type=checkbox]").check();
  await half.locator("[name=start]").fill("0");
  await half.locator("[name=end]").fill("300");
  await page.getByText("Save halves").click();
  await page.locator("[data-fs-session=focus]").click();
  await page.locator("[data-video-analysis-player-tag]:enabled").first().click();
  await expect.poll(async () => (await saves(page))[0]?.metadata.matchHalf).toBe("2nd half");
});

for (const type of ["match", ""]) test(`compact selection keeps the player grid in place: ${type || "no video"}`, async ({ page }, info) => {
  const groups = Array.from({ length: 11 }, (_, i) => ({ playerId: "p" + i, bib: "Starting XI" }));
  await open(page, 1470, type, type ? { revision: 1, groups, exercises: [] } : null);
  // The staff picker renders before local video restoration replaces the initial panel.
  await expect.poll(() => page.evaluate(async () => {
    const { runtime } = await import("/src/modules/video-analysis/video-analysis.context.js");
    return runtime?.store.getState().status;
  })).toBe("ready");
  const controls = page.locator(".fs-player-select");
  if (type) await expect(controls.getByRole("combobox")).toBeVisible();
  const first = page.locator("[data-video-analysis-player-tag=p0]");
  const selected = page.locator("[data-video-analysis-player-tag][aria-pressed=true]");
  const button = name => controls.getByRole("button", { name, exact: true });
  const gridOffset = () => first.evaluate(el => el.getBoundingClientRect().top -
    el.closest(".video-analysis-player-tag-panel").getBoundingClientRect().top);
  for (const width of [1470, 390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    const checkRow = async () => {
      const measurements = await controls.evaluate(el => {
        const rect = el.getBoundingClientRect();
        return [...el.querySelectorAll("button, select")].map(button => {
          const bounds = button.getBoundingClientRect();
          return { top: Math.round(bounds.top - rect.top), left: bounds.left - rect.left, right: rect.right - bounds.right };
        });
      });
      expect(new Set(measurements.map(b => b.top)).size, JSON.stringify({width, measurements})).toBe(1);
      expect(measurements.every(b => b.left >= -1 && b.right >= -1), JSON.stringify({width, measurements})).toBe(true);
    };
    const panel = page.locator(".video-analysis-player-tag-panel");
    await expect(first).toBeVisible();
    await captureStableElement(panel, info.outputPath(`compact-${width}.png`));
    await checkRow();
    const offset = await gridOffset();
    expect(offset).toBeGreaterThan(0);
    if (type) {
      if (width === 1470) await expect(controls.getByRole("combobox")).toHaveValue("Starting XI");
      await controls.getByRole("combobox").selectOption({ label: "All players (28)" });
      await expect(button("Select all (28)")).toHaveCount(0);
      await button("Multi-select").click();
      await checkRow();
    }
    await button("Select all (28)").click();
    await expect(selected).toHaveCount(28);
    await captureStableElement(panel, info.outputPath(`selected-${width}.png`));
    await expect(first).toBeVisible();
    await checkRow();
    expect(await gridOffset()).toBe(offset);
    await button("Clear all (28)").click();
    await expect(selected).toHaveCount(0);
    await first.click();
    await expect(button("Tag 1 player")).toBeEnabled();
    await button("Cancel").click();
    await expect(button("Multi-select")).toBeVisible();
  }
  expect(await saves(page)).toEqual([]);
});

for (const type of ["match", "training"]) test(`Video focus preserves playback and player selection in ${type}`, async ({page}, info) => {
  const media = execFileSync(ffmpegPath, ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=320x180:rate=10",
    "-t", "20", "-c:v", "libx264", "-g", "10", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"]).toString("base64");
  const groups = Array.from({ length: type === "match" ? 11 : 28 }, (_, i) => ({
    playerId:"p" + i, bib:type === "match" ? "Starting XI" : ["Red","Yellow","White"][i % 3],
  }));
  const exercises = type === "match" ? [] : [{ id:"rondo", name:"Rondo", startMs:0, endMs:20000, groups }];
  await open(page, 1470, type, { revision:1, groups, exercises }, media);
  await page.setViewportSize({width:1470, height:922});
  // Exercise the resizable fallback since native Chromium locks the screen size.
  await page.evaluate(() => { document.documentElement.requestFullscreen = () => Promise.reject(new Error("Denied")); });
  const mode = page.locator("[data-video-analysis-code-mode]");
  const heading = page.locator(".video-analysis-player__bar h2");
  const originalTitle = await heading.innerText();
  await mode.click();
  await expect(heading).toHaveCount(0);
  if (type === "training") await expect(page.locator(".video-analysis-player__bar .fs-active-drill")).toContainText("Rondo");
  await expect(page.locator(".video-analysis-player__actions > button")).toHaveAccessibleName("Settings");
  await page.getByRole("button", {name:"Settings", exact:true}).click();
  await expect(page.getByRole("menuitem", {name: type === "training" ? "Exercises" : "Match halves"})).toBeVisible();
  await expect(page.getByRole("menuitem", {name:"Body Motion & 3D"})).toBeVisible();
  await page.keyboard.press("Escape");
  expect(await page.evaluate(() => document.fullscreenElement === null)).toBe(true);
  const focus = page.getByRole("button", {name:"Video focus"});
  await expect(focus).toHaveAttribute("aria-pressed", "false");
  const dock = page.locator(".video-analysis-code-window-dock");
  const frame = page.locator(".video-analysis-video-frame");
  const box = await frame.boundingBox();
  await page.screenshot({path: info.outputPath("tagging.png")});
  expect(box.height).toBeGreaterThan(638);
  await dock.getByRole("button", {name:"Multi-select"}).click();
  const first = dock.locator('[data-video-analysis-player-tag="p0"]');
  await first.click();
  const video = page.locator("[data-video-analysis-video]");
  await video.evaluate(async el => {
    window.originalPlayer = el;
    el.currentTime = 4;
    await el.play();
  });
  await focus.click();
  await expect(focus).toHaveAttribute("aria-pressed","true");
  await expect(heading).toHaveCount(0);
  await expect(first).toHaveAttribute("aria-pressed","true");
  await expect.poll(() => first.evaluate(el => getComputedStyle(el).backgroundColor !== getComputedStyle(el.nextElementSibling).backgroundColor)).toBe(true);
  await expect.poll(() => video.evaluate(el => el === window.originalPlayer && !el.paused && el.currentTime > 4)).toBe(true);
  await video.evaluate(el => el.pause());
  const pausedAt = await video.evaluate(el => el.currentTime);
  await page.screenshot({path: info.outputPath("focus.png")});
  expect((await frame.boundingBox()).height).toBeGreaterThan(712);
  await expect(dock.locator("[data-video-analysis-player-tag]")).toHaveCount(28);
  const fitsSquad = await dock.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    return [...el.querySelectorAll("[data-video-analysis-player-tag]")].every(player => {
      const box = player.getBoundingClientRect();
      return box.top >= bounds.top && box.bottom <= bounds.bottom;
    });
  });
  expect(fitsSquad).toBe(true);
  for (const width of [1470, 1280, 1100, 960, 840, 720]) {
    await page.setViewportSize({width,height:width === 1470 ? 922 : 758});
    const overflow = await page.evaluate(() => [...document.querySelectorAll(
      ".video-analysis-player-transport, .video-analysis-player__actions, .video-analysis-template-scroll, .fs-player-select, .video-analysis-code-grid"
    )].filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
    expect(overflow, String(width)).toEqual([]);
  }
  await page.setViewportSize({width:1470, height:922});
  const beforeDrag = await frame.boundingBox();
  const handle = page.locator('[data-video-analysis-code-pip="video"] [data-video-analysis-code-pip-resize="e"]');
  await handle.hover();
  await page.mouse.down();
  await page.mouse.move(beforeDrag.x + beforeDrag.width - 70, beforeDrag.y + 150);
  await page.mouse.up();
  const resized = await frame.boundingBox();
  expect(resized.width).toBeLessThan(beforeDrag.width - 60);
  await focus.click();
  await expect(first).toHaveAttribute("aria-pressed","true");
  expect(await frame.boundingBox()).toEqual(box);
  expect(await video.evaluate(el => el === window.originalPlayer && el.paused)).toBe(true);
  expect(await video.evaluate(el => el.currentTime)).toBeCloseTo(pausedAt, 3);
  await focus.click();
  expect(await frame.boundingBox()).toEqual(resized);
  await page.setViewportSize({width: 960, height: 680});
  await expect.poll(async () => {
    const bounds = await frame.boundingBox();
    return bounds && bounds.width > 0 && bounds.width < 960 && bounds.height > 0;
  }).toBe(true);
  await expect(first).toHaveAttribute("aria-pressed","true");
  expect(await video.evaluate(el => el === window.originalPlayer && el.paused)).toBe(true);
  expect(await video.evaluate(el => el.currentTime)).toBeCloseTo(pausedAt, 3);
  await page.keyboard.press("Escape");
  await expect(heading).toHaveText(originalTitle);
  await mode.click();
  await expect(focus).toHaveAttribute("aria-pressed","false");
  expect(await saves(page)).toEqual([]);
});

test("match Code mode keeps the filter and tagging actions together in the narrow dock", async ({ page }, info) => {
  const groups = Array.from({ length: 11 }, (_, i) => ({ playerId: "p" + i, bib: "Starting XI" }));
  await open(page, 960, "match", { revision: 1, groups, exercises: [] });
  await page.locator("[data-video-analysis-code-mode]").click();
  const dock = page.locator(".is-code-mode .video-analysis-code-window-dock");
  const controls = dock.locator(".fs-player-select");
  await expect(controls.getByTitle("Open player list")).toBeVisible();
  const filter = controls.getByRole("combobox", { name: "Filter match players" });
  await filter.selectOption("Starting XI");
  await controls.screenshot({ path: info.outputPath("match-code.png") });
  await controls.getByRole("button", { name: "Multi-select" }).click();
  await controls.screenshot({ path: info.outputPath("match-multi.png") });
  await controls.getByRole("button", { name: "Select Starting XI (11)" }).click();
  await expect(dock.locator('[data-video-analysis-player-tag][aria-pressed=true]')).toHaveCount(11);
  await expect(controls.getByRole("button", { name: "Tag 11 players" })).toBeEnabled();
  const dimensions = await controls.evaluate(el => ({ width: el.clientWidth, scroll: el.scrollWidth, height: el.offsetHeight }));
  expect(dimensions.scroll).toBeLessThanOrEqual(dimensions.width);
  expect(dimensions.height).toBeLessThanOrEqual(28);
  await controls.getByRole("button", { name: "Cancel" }).click();
  expect(await saves(page)).toEqual([]);
});

test("select all 28, then a bib group, with one save per selection", async ({ page }, info) => {
  await open(page);
  await expect(page.locator("[data-video-analysis-player-tag]")).toHaveCount(28);
  await page.screenshot({ path: info.outputPath("training.png") });
  await page.getByRole("button", { name: "Multi-select" }).click();
  await page.locator('[data-fs-session="all"]').click();
  await page.getByRole("button", { name: "Tag 28 players" }).click();
  await expect.poll(() => saves(page)).toHaveLength(1);
  expect(new Set((await saves(page))[0].players.map(p => p.playerId)).size).toBe(28);
  await page.locator('[data-fs-session="groups"]').click();
  const editor = page.getByRole("dialog", { name: "Training groups" });
  await editor.locator("select").first().selectOption("Blue");
  await editor.locator("select").last().selectOption("Blue");
  await editor.getByText("Save groups").click();
  await page.locator('.fs-bibs [data-bib="Blue"]').click();
  await expect(page.locator('[data-video-analysis-player-tag][aria-pressed=true]')).toHaveCount(2);
  await page.getByText("Tag 2 players", { exact: true }).click();
  await expect.poll(() => saves(page)).toHaveLength(2);
  expect((await saves(page))[1].players.map(p => p.playerId)).toEqual(["p0","p27"]);
});

const groups = Array.from({ length:28 }, (_,i) => ({ playerId:"p"+i, bib:i < 9 ? "Blue" : i < 18 ? "Red" : "Green" }));
const parallelSetup = { revision:1, groups, exercises:[
  { id:"a", name:"Rondo", pitch:"Pitch 1", startMs:0, endMs:120000 },
  { id:"b", name:"Press", pitch:"Pitch 2", startMs:10000, endMs:120000,
    groups:[{ playerId:"p27", bib:"Blue" }] },
] };

test("mobile Code mode keeps the selected clip visible below two parallel exercises", async ({ page }) => {
  await open(page, 390, "training", parallelSetup, "", 120000);
  await page.locator("[data-staff-picker]").click();
  await page.locator('[data-staff-scope="all"]').click();
  const clip = page.locator('[data-video-analysis-seek="other"]');
  await clip.click();
  await page.locator("[data-video-analysis-code-mode]").click();
  await expect(page.locator(".is-code-mode .fs-drill-row")).toHaveCount(2);
  await expect(clip).toHaveAttribute("aria-pressed", "true");
  await expect(clip).toBeInViewport({ ratio: 0.9 });
});

test("successive exercises use one timeline row, seek and tag the right group without a pitch choice", async ({ page }, info) => {
  await open(page, 1418, "training", { ...parallelSetup, exercises:[
    { ...parallelSetup.exercises[0], endMs:60000 },
    { ...parallelSetup.exercises[1], startMs:60000, endMs:240000 },
  ] });
  const row = page.locator(".fs-drill-row");
  const active = page.locator(".video-analysis-player__bar .fs-active-drill");
  const blue = page.locator('[data-fs-session=pick-group][data-bib="Blue"]');
  await expect(row).toHaveCount(1);
  await expect(active).toContainText("Rondo");
  await expect(page.locator(".fs-training-pitches")).toHaveCount(0);
  await row.locator("[data-fs-session=exercises]").click();
  const editor = page.getByRole("dialog", { name:"Exercises" });
  await expect(editor.locator("[name=pitch]:visible")).toHaveCount(0);
  await editor.screenshot({path:info.outputPath("training-editor.png")});
  await editor.getByText("Cancel").click();
  await blue.click();
  await expect(page.locator("[data-fs-session=tag]")).toHaveText("Tag 9 players");
  await row.getByText("Press", {exact:true}).click();
  await expect(active).toContainText("Press");
  await expect(row.locator("[aria-current=time]")).toHaveText("Press");
  await expect(row.locator("[data-fs-session=clear]")).toHaveCount(0);
  await expect(page.locator("[data-video-analysis-player-tag][aria-pressed=true]")).toHaveCount(0);
  await expect(blue).toHaveText("Blue 1");
  await blue.click();
  await page.locator("[data-fs-session=tag]").click();
  await expect.poll(() => saves(page)).toHaveLength(1);
  expect((await saves(page))[0]).toMatchObject({players:[{playerId:"p27"}], metadata:{trainingExercise:{id:"b"}, taggedAtMs:60000}});
  await page.screenshot({path:info.outputPath("training-clock.png")});
  await row.getByText("Rondo", {exact:true}).click();
  await expect(active).toContainText("Rondo");
  await expect(blue).toHaveText("Blue 9");
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(1);
  await blue.click();
  await page.locator(".video-analysis-clip-block").click();
  await expect(active).toContainText("Press");
  await expect(page.locator("[data-video-analysis-player-tag][aria-pressed=true]")).toHaveCount(0);
});

test("playing through a change, a break and a backwards seek updates the current exercise", async ({ page }) => {
  const media = execFileSync(ffmpegPath, ["-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=size=160x90:rate=10",
    "-t", "20", "-c:v", "libx264", "-g", "10", "-movflags", "frag_keyframe+empty_moov", "-f", "mp4", "pipe:1"]).toString("base64");
  await open(page, 1418, "training", { ...parallelSetup, exercises:[
    { ...parallelSetup.exercises[0], endMs:2000 },
    { ...parallelSetup.exercises[1], startMs:2000, endMs:12000 },
  ] }, media);
  const video = page.locator("[data-video-analysis-video]");
  const header = page.locator(".fs-active-drill");
  await expect(header).toContainText("Rondo");
  await video.evaluate(el => el.play());
  await expect(header).toContainText("Press", {timeout:8000});
  await expect.poll(() => video.evaluate(el => !el.paused && el.currentTime > 2.5)).toBe(true);
  await video.evaluate(el => { el.pause(); el.currentTime = 14; });
  await expect(header).toHaveCount(0);
  await expect(page.locator(".fs-drill-row [aria-current=time]")).toHaveCount(0);
  await video.evaluate(el => { el.currentTime = 1; });
  await expect(header).toContainText("Rondo");
  await expect(page.locator(".fs-drill-row [aria-current=time]")).toHaveText("Rondo");
});

test("quick groups combine, adjust and recall only a confirmed selection on the same pitch", async ({ page }, info) => {
  await open(page, 1418, "training", parallelSetup);
  const chip = color => page.locator('[data-fs-session=pick-group][data-bib="'+color+'"]');
  const pitch = key => page.locator('[data-fs-session=switch-pitch][data-id="'+key+'"]');
  const tag = page.locator("[data-fs-session=tag]");
  const last = page.locator("[data-fs-session=last-group]");
  const pressed = page.locator('[data-video-analysis-player-tag][aria-pressed=true]');
  await page.locator("[data-video-analysis-player-tag=p0]").click();
  await expect(page.getByText("Choose an exercise before tagging.", {exact:true})).toBeVisible();
  expect(await saves(page)).toHaveLength(0);
  await pitch("a").click();
  const header = page.locator(".fs-player-select > div:first-child");
  await expect(header.getByRole("button",{name:"All 28"})).toHaveCount(1);
  expect(await header.evaluate(el => {
    const all = el.querySelector('[data-fs-session="pick-group"]').getBoundingClientRect();
    const title = el.querySelector("strong").getBoundingClientRect();
    return all.right <= title.left && title.top >= all.top && title.bottom <= all.bottom;
  })).toBe(true);
  await expect(page.locator(".fs-quick-groups [data-bib='']")).toHaveCount(0);
  await chip("Blue").click();
  await chip("Red").click();
  await expect(tag).toHaveText("Tag 18 players");
  await chip("Red").click();
  await expect(pressed).toHaveCount(9);
  await page.locator("[data-video-analysis-player-tag=p0]").click();
  await expect(chip("Blue")).toHaveAttribute("aria-pressed", "mixed");
  await expect(tag).toHaveText("Tag 8 players");
  await expect(last).toHaveCount(0);
  await tag.click();
  await expect(last).toHaveText("Last 8");
  await expect(tag).toBeDisabled();
  await last.click();
  await expect(pressed).toHaveCount(8);
  await expect(page.locator('[data-video-analysis-player-tag=p0]')).toHaveAttribute("aria-pressed", "false");
  await chip("Blue").click();
  await expect(pressed).toHaveCount(9);
  await chip("").click();
  await expect(pressed).toHaveCount(28);
  const controls = page.locator(".fs-player-select");
  // The tag confirmation can re-render the dock between scrolling and capture.
  const bounds = locator => locator.evaluate(el => el.getBoundingClientRect().toJSON());
  await page.screenshot({clip:await bounds(controls), path:info.outputPath("training-quick.png")});
  await page.screenshot({clip:await bounds(page.locator(".video-analysis-code-window-dock")), path:info.outputPath("training-dock.png")});
  await expect.poll(() => page.locator("[data-video-analysis-player-tag=p27]").evaluate(player =>
    player.getBoundingClientRect().bottom <= player.closest(".video-analysis-code-window-dock").getBoundingClientRect().bottom
  )).toBe(true);
  for (const width of [1418, 960, 390, 320]) {
    await page.setViewportSize({width, height:758});
    expect(await controls.evaluate(el => [el,...el.querySelectorAll("button")].every(node =>
      node.scrollWidth <= node.clientWidth + 1)), String(width)).toBe(true);
  }
  await pitch("b").click();
  await expect(pressed).toHaveCount(0);
  await expect(last).toHaveCount(0);
  await chip("Blue").click();
  await expect(tag).toHaveText("Tag 1 player");
  await tag.click();
  await expect.poll(async () => (await saves(page)).length).toBe(2);
  const results = await saves(page);
  expect(results.map(c => [c.startMs,c.metadata.trainingExercise.id])).toEqual([[42000,"a"], [42000,"b"]]);
  expect(results[0].players.map(p => p.playerId)).toEqual(groups.slice(1,9).map(g => g.playerId));
  expect(results[1].players.map(p => p.playerId)).toEqual(["p27"]);
  await pitch("a").click();
  await last.click();
  await expect(pressed).toHaveCount(8);
  await page.getByTitle("Open player list").click();
  const roster = page.locator(".fs-roster");
  await expect(roster.locator("[data-fs-session=tag]")).toHaveText("Tag 8 players");
  await roster.getByRole("searchbox").fill("25");
  await pitch("b").click();
  await expect(roster.getByRole("searchbox")).toHaveValue("");
  await expect(roster.locator("[data-fs-session=tag]")).toBeDisabled();
  expect(await saves(page)).toHaveLength(2);
});

test("a rejected training group stays selected and never becomes a last group", async ({ page }) => {
  await open(page, 1418, "training", parallelSetup);
  await page.evaluate(() => {
    const request = window.__videoAnalysisSmokeRequest;
    window.__videoAnalysisSmokeRequest = (url, options) => url.searchParams.get("action") === "save-clip"
      ? Response.json({ ok:false, reason:"Group rejected" }, { status:409 }) : request(url, options);
  });
  await page.locator("[data-fs-session=switch-pitch][data-id=a]").click();
  await page.locator("[data-fs-session=pick-group][data-bib=Blue]").click();
  const tag = page.locator("[data-fs-session=tag]");
  await tag.click();
  await expect(page.getByText("Group rejected", { exact:true })).toBeVisible();
  await expect(tag).toHaveText("Tag 9 players");
  await expect(tag).toBeEnabled();
  await expect(page.locator("[data-fs-session=last-group]")).toHaveCount(0);
});

test("parallel exercise copies only time and starts on a separate pitch", async ({ page }, info) => {
  await open(page);
  await page.locator('[data-fs-session="exercises"]').click();
  const editor = page.getByRole("dialog", { name:"Exercises" });
  await editor.locator("[name=name]").fill("Rondo");
  await editor.locator("[name=start]").fill("20");
  await editor.locator("[name=end]").fill("95");
  await editor.locator("[data-parallel]").click();
  await expect(editor.locator("[name=name]").last()).toBeFocused();
  await editor.locator("[name=name]").last().fill("Finishing");
  await expect(editor.locator("[name=start]").last()).toHaveValue("20");
  await expect(editor.locator("[name=end]").last()).toHaveValue("95");
  await expect(editor.locator("[name=pitch]").last()).toHaveValue("Pitch 2");
  await editor.screenshot({path:info.outputPath("training-parallel.png")});
  await page.setViewportSize({width:320,height:710});
  expect(await editor.locator("section").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await editor.getByText("Save exercises").click();
  await expect(page.locator(".fs-drill-row")).toHaveCount(2);
  expect(await saves(page)).toEqual([]);
});

test("parallel drills keep tags on the selected pitch, clearing shows both", async ({ page }) => {
  await open(page);
  await page.locator('[data-fs-session="exercises"]').click();
  const editor = page.getByRole("dialog", { name: "Exercises" });
  await editor.locator('[name="name"]').fill("Rondo");
  await editor.locator("[data-add]").click();
  await editor.locator('[name="name"]').last().fill("Press");
  await editor.locator('[name="start"]').last().fill("0");
  await editor.locator('[name="pitch"]').last().fill("Pitch 2");
  await editor.getByText("Save exercises").click();
  for (const name of ["Rondo","Press"]) {
    await page.locator(".fs-drill-row").getByText(name, { exact: true }).click();
    await page.locator('[data-video-analysis-player-tag="p0"]').click();
    await expect(page.locator(".video-analysis-clip-block")).toHaveCount(1);
  }
  await page.locator('[data-fs-session="clear"]').click();
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(2);
  await expect(page.locator(".video-analysis-lane:has(.video-analysis-clip-block)")).toHaveCount(2);
  await expect(page.locator(".video-analysis-lane__name")).toHaveText([/Pitch 1/, /Pitch 2/]);
  expect((await saves(page)).map(c => c.metadata.trainingExercise.pitch)).toEqual(["Pitch 1", "Pitch 2"]);
});

test("add an observation on a colleague's tag without editing or sharing their original", async ({ page }) => {
  await open(page);
  await page.locator("[data-staff-picker]").click();
  await page.locator('[data-staff-scope="all"]').click();
  await page.locator(".video-analysis-clip-block").click();
  await page.locator('[data-fs-session="observations"]').click();
  const form = page.getByRole("dialog", { name: "Observations" });
  await expect(form).toContainText("Ben");
  await form.locator("textarea").fill("Look at the second defender.");
  await form.getByText("Add observation").click();
  await expect(form).toBeHidden();
  const requests = await saves(page);
  expect(requests).toHaveLength(1);
  expect(requests[0]).toMatchObject({ startMs: 10000, endMs: 25000, visibility: "team",
    metadata: { clipKind: "observation", observationOf: "other" } });
  expect(requests[0].id).toBeFalsy();
  expect(requests[0].players).toBeFalsy();
  await page.locator("[data-staff-picker]").click();
  await page.locator('[data-staff-scope="mine"]').click();
  await expect(page.locator(".video-analysis-clip-block")).toHaveCount(1);
  await page.locator(".video-analysis-clip-block").click();
  await page.locator('[data-fs-session="observations"]').click();
  await expect(form).toContainText("Look at the second defender.");
});

test("The match presentation preselects eleven, a manual starter and substitution follow video time without changing the plan", async ({ page }, info) => {
  const planned = Array.from({ length: 11 }, (_, i) => "p" + i);
  await page.addInitScript(ids => {
    window.__videoAnalysisPlannedLineups = { "2026-05-31": { "schedule-match-1": ids } };
  }, planned);
  await open(page, 1470, "match", null, "", 7200000);
  const filter = page.getByRole("combobox", { name: "Filter match players" });
  const enabled = page.locator("[data-video-analysis-player-tag]:enabled");
  const lineup = page.getByRole("button", { name: "Lineup", exact: true });
  const check = id => page.locator(`.fs-starter input[data-id="${id}"]`);
  const read = () => enabled.evaluateAll(nodes => nodes.map(el => el.dataset.videoAnalysisPlayerTag));
  await expect(filter).toHaveValue("Starting XI");
  expect(await read()).toEqual(planned);
  expect(await planWrites(page)).toEqual([]);
  await page.getByTitle("Edit halves").click();
  await page.getByText("Save halves").click();
  await expect(page.locator(".fs-training-editor")).toHaveCount(0);
  expect((await planWrites(page))[0].setup.groups).toEqual([]);
  await lineup.click();
  await expect(page.getByRole("button", { name: "Planned XI" })).toBeDisabled();
  await check("p0").uncheck();
  await check("p11").check();
  await page.locator("[data-add-sub]").click();
  const change = page.locator(".fs-sub");
  await change.locator("[name=at]").fill("3600");
  await change.locator("[name=outId]").selectOption("p11");
  await change.locator("[name=inId]").selectOption("p27");
  await page.screenshot({ path: info.outputPath("planned-lineup.png") });
  await page.getByText("Save lineup").click();
  await expect(page.locator(".fs-training-editor")).toHaveCount(0);
  const saved = (await planWrites(page)).at(-1).setup;
  expect(saved.groups.filter(g => g.bib === "Starting XI").map(g => g.playerId)).toEqual([...planned.slice(1), "p11"]);
  expect(saved.substitutions).toEqual([{ atMs: 3600000, outId: "p11", inId: "p27" }]);
  for (const [half, id] of [["2nd half", "p27"], ["1st half", "p11"]]) {
    await page.locator(".fs-drill-row").getByText(half).click();
    await expect.poll(read).toEqual([...planned.slice(1), id]);
    await expect(filter).toHaveValue("Starting XI");
  }
  await lineup.click();
  await expect(check("p11")).toBeChecked();
  await page.getByRole("button", { name: "Use planned XI", exact: true }).click();
  await expect(check("p0")).toBeChecked();
  await expect(change.locator("[name=outId]")).toHaveValue("p11");
  expect(await change.locator("[name=outId]").evaluate(el => el.validity.valid)).toBe(false);
  await page.keyboard.press("Escape");
  await expect(page.locator(".fs-training-editor")).toHaveCount(0);
  expect(await read()).toEqual([...planned.slice(1), "p11"]);
  expect(await planWrites(page)).toHaveLength(2);
  expect(await saves(page)).toEqual([]);
});

test("an incomplete planned XI shows its size before replacing a saved lineup and Cancel preserves all starters", async ({ page }) => {
  await page.addInitScript(() => {
    window.__videoAnalysisPlannedLineups = {
      "2026-05-31": { "schedule-match-1": Array.from({ length: 10 }, (_, i) => "p" + i) },
    };
  });
  const groups = Array.from({ length: 11 }, (_, i) => ({ playerId: "p" + i, bib: "Starting XI" }));
  await open(page, 390, "match", { revision: 1, exercises: [], groups });
  const lineup = page.getByRole("button", { name: "Lineup", exact: true });
  await lineup.click();
  const use = page.getByRole("button", { name: "Use planned XI (10/11)", exact: true });
  await expect(use).toBeEnabled();
  await expect(page.locator(".fs-starter input:checked")).toHaveCount(11);
  await use.click();
  await expect(page.locator(".fs-starter input:checked")).toHaveCount(10);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await lineup.click();
  await expect(page.locator(".fs-starter input:checked")).toHaveCount(11);
  expect(await planWrites(page)).toEqual([]);
});

test("a substitution changes the pitch selection at the second half and reverses on seek", async ({ page }) => {
  await open(page, 1418, "match");
  await page.getByTitle("Edit halves").click();
  const halves = page.locator(".fs-half");
  for (let i = 0; i < 2; i++) {
    await halves.nth(i).locator("input[type=checkbox]").check();
    await halves.nth(i).locator("[name=start]").fill(String(300*i));
    await halves.nth(i).locator("[name=end]").fill(String(300*(i+1)));
  }
  await page.getByText("Save halves").click();
  await page.locator("[data-fs-session=groups]").click();
  await page.locator(".fs-starter input").first().check();
  await page.locator("[data-add-sub]").click();
  const row = page.locator(".fs-sub");
  await row.locator("[name=at]").fill("300");
  await row.locator("[name=outId]").selectOption("p0");
  await row.locator("[name=inId]").selectOption("p27");
  await page.getByText("Save lineup").click();
  await expect(page.locator(".fs-training-editor")).toHaveCount(0);
  for (const [half, id] of [["2nd half","p27"], ["1st half","p0"]]) {
    await page.locator(".fs-drill-row").getByText(half).click();
    await page.getByRole("combobox", { name: "Filter match players" }).selectOption({ label: "On pitch (1)" });
    await expect(page.locator("[data-video-analysis-player-tag]:enabled")).toHaveAttribute("data-video-analysis-player-tag",id);
  }
  await page.locator("[data-fs-session=groups]").click();
  await expect(row.locator("[name=inId]")).toHaveValue("p27");
  await page.setViewportSize({width: 320, height: 640});
  expect(await page.locator(".fs-training-editor section").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await page.locator("[data-remove-sub]").click();
  await page.getByText("Save lineup").click();
  await expect(page.getByRole("combobox", { name: "Filter match players" }).locator("option")).toContainText(["Starting XI (1)"]);
  expect(await saves(page)).toEqual([]);
});

test("select the squad in two clicks and edit drill groups without changing defaults", async ({ page }) => {
  await open(page);
  await page.locator("[data-fs-session=select-group]").click();
  await page.getByText("Tag 28 players", { exact: true }).click();
  await expect.poll(async () => (await saves(page))[0]?.players.length).toBe(28);
  await page.locator("[data-fs-session=exercises]").click();
  await page.locator("[name=name]").fill("Press");
  await page.getByText("Save exercises").click();
  await page.locator("[data-fs-session=groups]").click();
  const scope = page.locator("[data-scope]");
  const player = page.locator(".fs-assignment select").first();
  await scope.selectOption({ index: 0 });
  await player.selectOption("Blue");
  await scope.selectOption({ index: 1 });
  await expect(player).toHaveValue("Blue");
  await player.selectOption("Red");
  await page.getByText("Save groups").click();
  const button = page.locator("[data-video-analysis-player-tag=p0]");
  await expect(button).toHaveAttribute("data-bib", "Red");
  await page.locator("[data-fs-session=groups]").click();
  await scope.selectOption({ index: 0 });
  await expect(player).toHaveValue("Blue");
  await scope.selectOption({ index: 1 });
  await page.locator("[data-inherit]").click();
  await page.getByText("Save groups").click();
  await expect(button).toHaveAttribute("data-bib", "Blue");
  expect(await saves(page)).toHaveLength(1);
});

test("training editors fit a phone", async ({ page }) => {
  await open(page, 390);
  for (const action of ["groups", "exercises"]) {
    await page.locator('[data-fs-session="' + action + '"]').click();
    const editor = page.locator(".fs-training-editor");
    await expect(editor).toBeVisible();
    expect(await editor.locator("section").evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    await page.keyboard.press("Escape");
    await expect(editor).toHaveCount(0);
  }
});
