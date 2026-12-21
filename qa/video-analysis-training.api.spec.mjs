import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { normalizeClipPayload, handleVideoAnalysisRequest } = require("../api/_lib/video-analysis-database.js");
const { normalizeSetup, saveTrainingSetup } = require("../api/_lib/video-analysis-training.js");

test("match metadata rejects excess starters and overlapping halves", () => {
  const groups = Array.from({ length:12 }, (_,i) => ({ playerId: String(i), bib:"Starting XI" }));
  expect(() => normalizeSetup({ exercises:[], groups }, 1000, true)).toThrow(/11 starters/);
  const exercises = ["1st half", "2nd half"].map((name,i) => ({ name, id:"9b4454be-5ec1-46ce-8271-48232d507db" + i,
    pitch:"Match", startMs:100*i, endMs:200+i }));
  expect(() => normalizeSetup({ exercises, groups:[] }, 1000, true)).toThrow(/overlap/);
});
const matchId = crypto.randomUUID();
const videoId = crypto.randomUUID();
const actor = { id: "coach", clubId: "club", teamId: "team" };
const drill = { id: crypto.randomUUID(), pitch: "North", name: "Rondo", startMs: 0, endMs: 60000 };
const setup = { exercises: [drill], groups: [{ playerId: "p1", bib: "Blue" }] };

test("match defaults leave half time unassigned, honour saved periods and fit the recording", async () => {
  const { setupFor, withSessionContext } = await import("../src/modules/video-analysis/services/trainingSession.js");
  const { matchSetupForSave } = await import("../src/modules/video-analysis/services/matchPeriods.js");
  const state = {match:{id:matchId,event_type:"match"},video:{id:videoId}};
  const at = startMs => withSessionContext(state,{videoId,matchId,startMs}).metadata.matchHalf;
  expect([0,2699999,2700000,3599999,3600000,6299999,6300000].map(at))
    .toEqual(["1st half","1st half",undefined,undefined,"2nd half","2nd half",undefined]);
  expect(state.video.metadata).toBeUndefined();
  const initial = setupFor(state);
  const persisted = normalizeSetup(matchSetupForSave(initial), 6300000, true);
  expect(persisted.exercises.map(ex => ex.name)).toEqual(["1st half","2nd half"]);
  const short = setupFor({...state,videoRef:{durationMs:2701000}});
  expect(short.exercises.map(ex => ex.endMs)).toEqual([2700000]);
  expect(setupFor({...state,videoRef:{durationMs:5400000}}).exercises.at(-1).endMs).toBe(5400000);
  const cleared = normalizeSetup(matchSetupForSave({groups:[],exercises:[]}),6300000,true);
  expect(setupFor({...state,video:{id:videoId,metadata:{matchSetup:cleared}}}).exercises).toEqual([]);
});

test("extra time supports two distinct periods in order, with gaps and no overlap", () => {
  const periods = ["1st half","2nd half","Extra time 1","Extra time 2"].map((name,i) =>
    ({name,id:crypto.randomUUID(),pitch:"Match",startMs:i*10000,endMs:i*10000+9000}));
  const save = exercises => normalizeSetup({groups:[],exercises},40000,true);
  expect(save(periods).exercises).toEqual(periods);
  for (const invalid of [{name:"Extra time 1"},{name:"Bogus"},{startMs:28000},{endMs:40001}]) {
    expect(() => save([...periods.slice(0,3), {...periods[3],...invalid}])).toThrow();
  }
});

test("the training clock reacts to overlaps, keeps a chosen drill and clears players when it ends", async () => {
  const { moveSessionClock, sessionBoundary, needsPitch, withSessionContext } =
    await import("../src/modules/video-analysis/services/trainingSession.js");
  const second = { ...drill, id:"second", pitch:"South", startMs:10000, endMs:80000 };
  const trainingSetup = { ...setup, exercises:[drill, second] };
  const state = { video:{ id:videoId, metadata:{ trainingSetup } }, match:{ id:matchId, event_type:"training" },
    playerSelection:{ videoId, ids:["p1"], exerciseId:drill.id }, timeline:{ playheadMs:5000 } };
  expect(sessionBoundary(state, 9999)).toBe(false);
  expect(sessionBoundary(state, 10000)).toBe(true);
  const parallel = moveSessionClock(state, 10000);
  expect(parallel.playerSelection.ids).toEqual(["p1"]);
  const tag = { matchId, videoId, startMs:3000, metadata:{ taggedAtMs:10000 } };
  expect(withSessionContext(parallel, tag).metadata.trainingExercise.pitch).toBe("North");
  const idle = { ...parallel, playerSelection:null };
  expect(needsPitch(idle, 10000)).toBe(true);
  expect(() => withSessionContext(idle, tag)).toThrow(/Choose an exercise/);
  const back = moveSessionClock(parallel, 5000);
  expect(back.playerSelection.exerciseId).toBe("");
  expect(back.playerSelection.ids).toEqual(["p1"]);
  expect(withSessionContext(idle, { ...tag, id:"saved" }).metadata).toEqual(tag.metadata);
  const next = moveSessionClock(parallel, 60000);
  expect(next.playerSelection).toMatchObject({ ids:[], exerciseId:"" });
  expect(needsPitch(next, 60000)).toBe(false);
  expect(sessionBoundary({ ...idle, timeline:{ playheadMs:85000 } }, 10000)).toBe(true);
});

test("time selects the drill at the tag instant, excludes gaps and never reuses a previous drill's moment", async () => {
  const { exerciseLanes, moveSessionClock, withSessionContext } = await import("../src/modules/video-analysis/services/trainingSession.js");
  const { resolveCodingTargetClip } = await import("../src/modules/video-analysis/services/codingInteractionService.js");
  const next = { ...drill, id:"second", name:"Finishing", pitch:"South", startMs:60000, endMs:90000 };
  const trainingSetup = { ...setup, exercises:[next, drill] };
  const state = { video:{ id:videoId, metadata:{ trainingSetup } }, match:{ id:matchId, event_type:"training" },
    playerSelection:{ videoId, ids:["p1"] }, timeline:{ playheadMs:59999 } };
  const tag = taggedAtMs => withSessionContext(state, { matchId, videoId, startMs:55000, endMs:70000, metadata:{ taggedAtMs } });
  expect(exerciseLanes(trainingSetup.exercises)).toEqual([[drill,next]]);
  const previous = { ...tag(59999), id:"first-clip" };
  expect(previous.metadata.trainingExercise.id).toBe(drill.id);
  expect(tag(60000).metadata.trainingExercise.id).toBe(next.id);
  expect(tag(90000).metadata.trainingExercise).toBeUndefined();
  const moved = moveSessionClock({ ...state, clips:[previous] }, 60000);
  expect(moved.playerSelection.ids).toEqual([]);
  expect(resolveCodingTargetClip(moved, 60000)).toBeNull();
  expect(resolveCodingTargetClip(moved, 59999)?.id).toBe(previous.id);
});

test("last groups stay in their own drill and disappear on setup, squad or staff changes", async () => {
  const { afterPlayerTag, lastTrainingGroup, updateSetup } = await import("../src/modules/video-analysis/services/trainingSession.js");
  const trainingSetup = { ...setup, revision:2, exercises:[drill,{ ...drill, id:"b", pitch:"South" }] };
  const state = { video:{ id:videoId, metadata:{ trainingSetup } }, match:{ id:matchId, event_type:"training" },
    staff:{viewerId:"a"}, players:["1","2","3"].map(id => ({ id })), playerSelection:{ videoId, ids:["1","2"], exerciseId:drill.id } };
  const save = () => { state.playerSelection = afterPlayerTag(state, state.playerSelection.ids, true); };
  save();
  expect(lastTrainingGroup(state)).toEqual(["1","2"]);
  state.playerSelection = { ...state.playerSelection, exerciseId:"b", ids:["2","3"] };
  expect(lastTrainingGroup(state)).toBeNull();
  save();
  expect(lastTrainingGroup(state)).toEqual(["2","3"]);
  state.playerSelection.exerciseId = drill.id;
  expect(lastTrainingGroup(state)).toEqual(["1","2"]);
  expect(lastTrainingGroup({ ...state, staff:{ viewerId:"b" } })).toBeNull();
  expect(lastTrainingGroup({ ...state, players:state.players.slice(1) })).toBeNull();
  expect(lastTrainingGroup(updateSetup(state, videoId, { ...trainingSetup, revision:3 }))).toBeNull();
});

test("drill overrides survive old edits, allow empty groups and reset to inheritance", () => {
  const plan = groups => ({ ...setup, exercises: [{ ...drill, groups }] });
  const custom = plan([{ playerId: "p2", bib: "Red" }]);
  expect(normalizeSetup(custom, 60000)).toEqual(custom);
  expect(normalizeSetup(setup, 60000, false, custom)).toEqual(custom);
  expect(normalizeSetup(plan(null), 60000, false, custom)).toEqual(setup);
  expect(normalizeSetup(plan([]), 60000)).toEqual(plan([]));
  expect(() => normalizeSetup(plan([...setup.groups, ...setup.groups]), 60000)).toThrow(/Duplicate/);
  expect(() => normalizeSetup(plan([{ playerId: "p1", bib: "Bench" }]), 60000)).toThrow(/group/);
});

test("substitutions use the recording clock, preserve the starting XI and reject invalid chains", async () => {
  const { sessionGroups, sessionBoundary, moveSessionClock } = await import("../src/modules/video-analysis/services/trainingSession.js");
  const groups = ["a", "b", "c", "d"].map((playerId,i) => ({ playerId, bib: i < 2 ? "Starting XI" : "Bench" }));
  const first = { outId: "a", inId: "c", atMs: 1000 };
  const second = { outId: "c", inId: "d", atMs: 3000 };
  const plan = substitutions => normalizeSetup({ groups, exercises: [], substitutions }, 6000, true);
  const matchSetup = plan([second, first]);
  expect(matchSetup.substitutions).toEqual([first, second]);
  expect(normalizeSetup({ groups, exercises: [] }, 6000, true, matchSetup)).toEqual(matchSetup);
  const state = { video: { id: videoId, metadata: { matchSetup } }, match: { id: matchId, event_type: "match" },
    playerSelection: { videoId, ids: ["a"], multi: true, bib: "Starting XI" } };
  const pitch = ms => sessionGroups(state,ms).filter(g => g.bib === "Starting XI").map(g => g.playerId);
  expect(pitch(999)).toEqual(["a","b"]);
  expect(pitch(1000)).toEqual(["b","c"]);
  expect(pitch(3500)).toEqual(["b","d"]);
  expect(pitch(0)).toEqual(["a","b"]);
  expect(sessionBoundary(state, 999)).toBe(false);
  expect(moveSessionClock(state, 1000).playerSelection.ids).toEqual([]);
  expect(sessionBoundary(moveSessionClock(state, 3500), 50)).toBe(true);
  expect(plan([first, { ...first, outId:"b", inId:"d" }]).substitutions).toHaveLength(2);
  for (const change of [second, { ...first, inId: "z" }, { ...first, inId: "b" }, { ...first, atMs: 6000 }]) {
    expect(() => plan([change])).toThrow();
  }
  expect(() => plan([first, { ...second, atMs: 1000 }])).toThrow();
});

test("28 player tags survive client and server normalization as one clip", async () => {
  const { buildPlayerOnlyClipPayload, toApiClipPayload } = await import("../src/modules/video-analysis/services/clipInstanceService.js");
  const players = Array.from({ length: 28 }, (_, i) => ({ id: "p" + i, name: "Player " + i }));
  const draft = buildPlayerOnlyClipPayload({ match: { id: matchId }, video: { id: videoId } }, [...players, players[0]], 2000);
  const result = normalizeClipPayload(toApiClipPayload(draft), actor);
  expect(result.players.map(p => p.playerId)).toEqual(players.map(p => p.id));
  expect(result.labels).toHaveLength(28);
  expect(result.descriptors).toHaveLength(28);
  expect(result.phase).toBe("Player");
  expect(() => normalizeClipPayload({ ...draft, players: Array(65).fill(players[0]) }, actor)).toThrow(/at most/);
});

test("player labels stay separate from possession in the library and analysis facts", async () => {
  const { listAnalysisFacts } = require("../api/_lib/video-analysis-intelligence-database.js");
  const player = { id: crypto.randomUUID(), phase: "In Possession", sub_phase: "Player", created_by: actor.id,
    match_id: matchId, video_id: videoId, metadata: { clipKind: "player", trainingExercise: drill } };
  const build = { ...player, id: crypto.randomUUID(), sub_phase: "Build Up", metadata: { clipKind: "subPhase" } };
  await mockDatabase(url => {
    const rows = [player, build];
    if (url.pathname.endsWith("/video_clip_instances")) return Response.json(rows);
    if (url.pathname.endsWith("/video_clip_analysis_facts")) {
      return Response.json(rows.map(({ id, phase, sub_phase }) => ({ id, phase, sub_phase })));
    }
    return Response.json([]);
  }, async () => {
    for (const [phase, expected] of [["Player", player.id], ["In Possession", build.id]]) {
      const url = "/api/video-analysis?action=clips&phase=" + encodeURIComponent(phase);
      let body;
      await handleVideoAnalysisRequest({ method: "GET", url }, { setHeader() {}, end(value) { body = JSON.parse(value); } }, actor);
      const { payload } = await listAnalysisFacts({ phase }, actor);
      for (const rows of [body.clips, payload.facts]) {
        expect(rows).toMatchObject([{ id: expected, phase }]);
        if (phase === "Player") expect(rows[0].metadata.trainingExercise.pitch).toBe(drill.pitch);
      }
    }
  });
});

test("a drill must fit the recording, overlap requires separate pitches", () => {
  const parallel = { ...drill, id: crypto.randomUUID(), pitch: "South" };
  expect(normalizeSetup({ ...setup, exercises: [drill, parallel] }, 60000).exercises).toHaveLength(2);
  expect(() => normalizeSetup({ ...setup, exercises: [drill, { ...parallel, pitch: "north" }] }, 60000)).toThrow(/different pitches/);
  expect(() => normalizeSetup(setup, 59999)).toThrow(/recording/);
});

async function mockDatabase(handler, run) {
  const original = { fetch, url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = "https://training-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  global.fetch = (url, options) => handler(new URL(url), options);
  try {
    await run();
  } finally {
    global.fetch = original.fetch;
    if (original.url === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = original.url;
    if (original.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = original.key;
  }
}

test("recovery of a lost response reads only the actor's original tag, and rejects another viewer", async () => {
  const recoveryKey = crypto.randomUUID(), id = crypto.randomUUID();
  let reads = 0;
  await mockDatabase((url, options) => {
    expect(options.method || "GET").toBe("GET");
    expect(url.pathname).toMatch(/video_clip_instances$/);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      team_id:"eq.team", organization_id:"eq.club", match_id:"eq."+matchId, video_id:"eq."+videoId,
      created_by:"eq.coach", "metadata->>recoveryKey":"eq."+recoveryKey,
    });
    reads++;
    return Response.json([{ id }]);
  }, async () => {
    async function send(retryViewer) {
      const clip = { matchId, videoId, startMs:0, endMs:1200, metadata:{ recoveryKey }, retryViewer };
      const req = { method:"POST", url:"/api/video-analysis?action=save-clip",
        async *[Symbol.asyncIterator]() { yield JSON.stringify({ action:"save-clip", clip }); } };
      let body;
      await handleVideoAnalysisRequest(req,{ setHeader() {}, end(value) { body = JSON.parse(value); } }, actor);
      return body;
    }
    expect((await send(actor.id)).clip.id).toBe(id);
    expect((await send("other")).ok).toBe(false);
    expect(reads).toBe(1);
  });
});

test("save scopes to team and recording, preserves metadata and rejects stale concurrent saves", async () => {
  let writes = 0;
  const video = { id: videoId, match_id: matchId, duration_ms: 90000, metadata: { keep: true }, updated_at: "stamp" };
  await mockDatabase((url, options) => {
    expect(url.pathname).toMatch(/video_videos$/);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      team_id: "eq.team", organization_id: "eq.club", match_id: "eq." + matchId, id: "eq." + videoId,
    });
    if (options.method === "PATCH") {
      writes++;
      expect(url.searchParams.get("updated_at")).toBe("eq.stamp");
      expect(url.searchParams.get("metadata->trainingSetup->>revision")).toBe("is.null");
      expect(JSON.parse(options.body)).toEqual({ metadata: { keep: true, trainingSetup: { ...setup, revision: 1 } } });
      if (writes > 1) return Response.json([]);
    }
    return Response.json([video]);
  }, async () => {
    const request = { setup, matchId, videoId, expectedRevision: 0 };
    expect((await saveTrainingSetup(request, actor)).payload.setup.revision).toBe(1);
    expect((await saveTrainingSetup(request, actor)).status).toBe(409);
    expect((await saveTrainingSetup({ ...request, expectedRevision: 8 }, actor)).status).toBe(409);
    expect(writes).toBe(2);
  });
});

test("library search finds a free tag after 1000 tag rows and returns all tags on its clip", async () => {
  const clips = Array.from({ length: 120 }, () => ({
    id: crypto.randomUUID(), video_id: videoId, match_id: matchId, created_by: actor.id,
  }));
  const tags = clips.flatMap((clip, index) => Array.from({ length: 9 }, (_, i) => ({
    clip_instance_id: clip.id, tag: index === 119 && i === 8 ? "Counterpress" : "Tag " + i,
  })));
  const offsets = [];
  await mockDatabase(url => {
    if (url.pathname.endsWith("/video_clip_instances")) return Response.json(clips);
    if (url.pathname.endsWith("/video_clip_tags")) {
      const offset = Number(url.searchParams.get("offset"));
      offsets.push(offset);
      return Response.json(tags.slice(offset, offset + 1000));
    }
    return Response.json([]);
  }, async () => {
    const url = `/api/video-analysis?action=clips&matchId=${matchId}&videoId=${videoId}&searchMode=words&search=counterpress&limit=200`;
    let body;
    await handleVideoAnalysisRequest({ method: "GET", url }, { setHeader() {}, end(value) { body = JSON.parse(value); } }, actor);
    expect(body.clips.map(clip => clip.id)).toEqual([clips.at(-1).id]);
    expect(body.clips[0].tags).toHaveLength(9);
    expect(offsets).toEqual([0, 1000]);
  });
});

test("timeline reads beyond 1000 player links and includes the training revision", async () => {
  const clips = Array.from({ length: 36 }, () => ({ id: crypto.randomUUID(), video_id: videoId, match_id: matchId, created_by: actor.id }));
  const links = clips.flatMap(clip => Array.from({ length: 28 }, (_, i) => ({ clip_instance_id: clip.id, player_id: "p" + i })));
  await mockDatabase(url => {
    if (url.pathname.endsWith("/video_clip_instances")) return Response.json(clips);
    if (url.pathname.endsWith("/video_clip_players")) {
      const offset = Number(url.searchParams.get("offset"));
      return Response.json(links.slice(offset, offset + 1000));
    }
    if (url.searchParams.get("select") === "setup:metadata->trainingSetup") return Response.json([{ setup: { ...setup, revision: 4 } }]);
    return Response.json([]);
  }, async () => {
    const url = `/api/video-analysis?action=clips&timeline=load&matchId=${matchId}&videoId=${videoId}&training=1`;
    let body;
    await handleVideoAnalysisRequest({ method: "GET", url }, { setHeader() {}, end(value) { body = JSON.parse(value); } }, actor);
    expect(body.clips).toHaveLength(36);
    expect(body.clips.every(c => c.players.length === 28)).toBe(true);
    expect(body.versions).toContain("training:4");
    expect(body.trainingSetup.revision).toBe(4);
  });
});
