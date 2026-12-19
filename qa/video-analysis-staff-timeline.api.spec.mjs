import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { createStaffSync } from "../src/modules/video-analysis/timeline/timeline.staff-sync.js";
import { staffTimelineClips } from "../src/modules/video-analysis/timeline/timeline.staff.js";
import { overlappingStaffTags } from "../src/modules/video-analysis/components/StaffMoment.js";

const require = createRequire(import.meta.url);
const { handleVideoAnalysisRequest } = require("../api/_lib/video-analysis-database.js");
const sharing = require("../api/_lib/video-analysis-clip-sharing.js");
const matchId = "11111111-1111-4111-8111-111111111111";
const videoId = "22222222-2222-4222-8222-222222222222";

test("overlap excludes the next moment, other pitches, private tags and observations", () => {
  const source = { id:"source", videoId, matchId, startMs:500, endMs:1000, ownerId:"me", metadata:{ trainingExercise:{ id:"one" } } };
  const clips = [source, ...[{ startMs:999 }, { startMs:1000 }, { endMs:500 }, { videoId:"other" },
    { visibility:"private" }, { matchId:"other" }, { metadata:{ trainingExercise:{ id:"two" } } },
    { metadata:{ ...source.metadata, clipKind:"observation" } }].map((patch,i) => ({ ...source, ownerId:"other", id:"t"+i, ...patch }))];
  const state = { match:{id:matchId}, video:{id:videoId}, staff:{viewerId:"me"}, clips };
  expect(overlappingStaffTags(state, source).map(c=>c.id)).toEqual(["t0"]);
});

test("review action counts shared rows once, uses current times and excludes other views and stale tags", async () => {
  const { selectedReviewClips } = await import("../src/modules/video-analysis/timeline/timeline.selection.js");
  const mine = {id:"mine", ownerId:"me", startMs:4000, endMs:19000};
  const other = {id:"other", ownerId:"peer", startMs:2000, endMs:17000};
  const hidden = {...other, id:"hidden", visibility:"private"};
  const state = {staff:{viewerId:"me"}, clips:[mine, other, hidden, mine], timeline:{
    selectedClipIds:["mine","other","mine","hidden","removed"],
    selectedReviewClips:{mine:{...mine, startMs:0}, removed:{...other, id:"removed"}}
  }};
  expect(selectedReviewClips(state)).toEqual([mine]);
  state.timeline.staffIds = [];
  expect(selectedReviewClips(state)).toEqual([other, mine]);
  state.timeline.staffIds = ["peer"];
  expect(selectedReviewClips(state)).toEqual([other]);
});

test("review skips only identical ranges within one situation, keeping the sub-phase and parallel drills", async () => {
  const { timelineReviewPlan } = await import("../src/modules/video-analysis/timeline/timeline.selection.js");
  const phase = { id:"phase", ownerId:"me", videoId, matchId, startMs:1000, endMs:16000,
    metadata:{ momentKey:"moment", clipKind:"phase", trainingExercise:{ id:"A" } } };
  const sub = { ...phase, id:"sub", metadata:{ ...phase.metadata, clipKind:"subPhase" } };
  const cut = { ...sub, id:"cut", endMs:18000 };
  const parallel = { ...sub, id:"parallel", metadata:{ ...sub.metadata, trainingExercise:{ id:"B" } } };
  const hidden = { ...sub, id:"private", ownerId:"peer", visibility:"private" };
  const clips = [phase, sub, cut, parallel, hidden];
  const state = { staff:{ viewerId:"me" }, clips, timeline:{ staffIds:[], selectedClipIds:clips.map(c => c.id) } };
  const plan = timelineReviewPlan(state);
  expect(plan).toMatchObject({ situationCount:2, tagCount:4, durationMs:17000 });
  expect(plan.unique.map(c => c.id)).toEqual(["sub", "parallel", "cut"]);
  expect(plan.selected.map(c => c.id)).toEqual(["phase", "sub", "parallel", "cut"]);
  expect(state.timeline.selectedClipIds).toEqual(["phase", "sub", "cut", "parallel", "private"]);
});

test("a queued outcome cannot follow a stale revision, archive, different coach or session", async () => {
  const { waitForPendingTag } = await import("../src/modules/video-analysis/services/pendingTagOutcome.js");
  const saved = { id:"sub", ownerId:"me", matchId, videoId, revision:1 };
  const state = { staff:{ viewerId:"me" }, match:{ id:matchId }, video:{ id:videoId }, clips:[saved],
    sessionRevision:1, draft:{ subPhase:"Build Up" } };
  for (const change of [{ clips:[{ ...saved, revision:2 }] }, { clips:[{ ...saved, ownerId:"peer" }] },
    { timeline:{ pendingArchiveClipIds:["sub"] } }, { staff:{ viewerId:"peer" } }, { sessionRevision:2 }, { canEdit:false }]) {
    const store = { setState(){}, getState:() => ({ ...state, ...change }) };
    expect(await waitForPendingTag({ store }, { state, promise:Promise.resolve(saved) }, "Positive")).toBeNull();
  }
});

test("staff sync compares setup separately beyond 1000 clips and coalesces rapid checks", async () => {
  const timers = new Map();
  const win = Object.assign(new EventTarget(), { document:new EventTarget(),
    clearTimeout: key => timers.delete(key), setTimeout(fn,ms) { timers.set(fn, ms); return fn; } });
  let revision = 12, reads = 0, reloads = 0;
  const sync = createStaffSync({win, active:()=>true, refresh:async()=>{ reloads++; },
    list:async ({offset}) => {
      reads++;
      return {viewerId:"me", pageSize:offset ? 1 : 1000, versions:offset ? ["f"] : ["a","b","c","d","e","training:"+revision]};
    }});
  sync.watch({videoId,matchId}, ["a","training:12","b","c","d","e","f"], "me");
  sync.checkNow();
  sync.checkNow();
  expect([...timers.values()]).toEqual([0]);
  await [...timers.keys()][0]();
  expect([reads,reloads]).toEqual([2,0]);
  expect([...timers.values()]).toEqual([4000]);
  revision++;
  win.dispatchEvent(new Event("online"));
  expect([...timers.values()]).toEqual([0]);
  await [...timers.keys()][0]();
  expect([reads,reloads]).toEqual([4,1]);
  sync.stop();
  win.dispatchEvent(new Event("online"));
  expect(timers.size).toBe(0);
});

test("sharing an older tag exposes it to All staff, not My tags or the player app", () => {
  const owner = { id: "coach-a" };
  const peer = { id: "coach-b" };
  const existing = { id: "old", created_by: owner.id, metadata: { ownerId: owner.id, visibility: "private", clipKind: "phase" } };
  const shared = sharing.attachClipSharingState({
    ...existing, metadata: sharing.buildClipSharingMetadata({ existing, actor: owner, payload: { visibility: "team" } }),
  });
  expect(shared).toMatchObject({ owner_id: owner.id, visibility: "team", idp_shared: false });
  expect(sharing.canActorViewClip(shared, peer)).toBe(true);
  expect(sharing.canActorMutateClip(shared, peer)).toBe(false);
  const other = sharing.attachClipSharingState({ ...existing, id: "other" });
  expect(sharing.canActorViewClip(other, peer)).toBe(false);
  const state = { staff: { viewerId: peer.id }, clips: [shared, other] };
  expect(staffTimelineClips(state)).toEqual([]);
  expect(staffTimelineClips({ ...state, timeline: { staffIds: [] } })).toEqual([shared]);
  expect(staffTimelineClips({ ...state, staff: { viewerId: owner.id } })).toEqual([shared, other]);
});

test("staff can review team and player clips without permission to mutate the original", () => {
  const owner = { id: "coach-a", firstName: "Coach", lastName: "A" };
  const other = { id: "coach-b" };
  for (const visibility of ["team", "idp", "private"]) {
    const metadata = sharing.buildClipSharingMetadata({
      actor: owner, payload: { visibility, metadata: { ownerId: "coach-b", ownerName: "Someone else" } },
    });
    const clip = { id: "tag", metadata, created_by: owner.id };
    expect(metadata).toMatchObject({ ownerId: owner.id, ownerName: "Coach A" });
    expect(sharing.canActorViewClip(clip, other)).toBe(visibility !== "private");
    expect(sharing.canActorMutateClip(clip, other)).toBe(false);
    expect(sharing.canActorMutateClip(clip, owner)).toBe(true);
  }
  expect(sharing.canActorViewClip({ id: "legacy" }, other)).toBe(true);
});

test("timeline checks use the same team, video, owner visibility and stable revision order as tag loads", async () => {
  const original = { fetch, url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = "https://timeline-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  const rows = Array.from({ length: 205 }, (_, n) => ({
    id: crypto.randomUUID(), created_by: "coach-a", revision: 1,
    metadata: { visibility: n === 0 ? "private" : "team" }, match_id: matchId, video_id: videoId,
  }));
  const params = [];
  global.fetch = async url => {
    const parsed = new URL(url);
    if (!parsed.pathname.endsWith("/video_clip_instances")) return Response.json([]);
    const query = parsed.searchParams;
    params.push(Object.fromEntries(query));
    const offset = Number(query.get("offset"));
    return Response.json(rows.slice(offset, offset + Number(query.get("limit"))));
  };
  async function request(mode, offset = 0) {
    const url = `/api/video-analysis?action=clips&timeline=${mode}&matchId=${matchId}&videoId=${videoId}&limit=200&offset=${offset}`;
    let result;
    const response = { setHeader() {}, end(value) { result = JSON.parse(value); } };
    await handleVideoAnalysisRequest({ method: "GET", url }, response, { id: "coach-b", clubId: "club", teamId: "team" });
    expect(response.statusCode).toBe(200);
    return result;
  }
  try {
    const first = await request("load");
    const next = await request("load", 200);
    const check = await request("check");
    expect(first.clips).toHaveLength(199);
    expect(next.clips).toHaveLength(5);
    expect(check).toEqual({ viewerId: "coach-b", versions: [...first.versions, ...next.versions], pageSize: 205 });
    expect(JSON.stringify(first)).not.toContain(rows[0].id);
    rows[0].revision++;
    expect((await request("check")).versions).toEqual(check.versions);
    rows[201].revision++;
    expect((await request("check")).versions).not.toEqual(check.versions);
    for (const fields of params) expect(fields).toMatchObject({
      organization_id: "eq.club", team_id: "eq.team", match_id: "eq." + matchId,
      video_id: "eq." + videoId, status: "eq.active", order: "start_ms.asc,id.asc",
    });
  } finally {
    global.fetch = original.fetch;
    if (original.url === undefined) delete process.env.SUPABASE_URL;
    else process.env.SUPABASE_URL = original.url;
    if (original.key === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    else process.env.SUPABASE_SERVICE_ROLE_KEY = original.key;
  }
});

test("coding and deduplication only use the analyst's own tags even with all staff visible", async () => {
  const { codingClipsFromState, resolveOutcomeTargetClip, findReusableSameCategoryClip } =
    await import("../src/modules/video-analysis/services/codingInteractionService.js");
  const { includeTagAuthor, selectStaff, staffTimelineClips } = await import("../src/modules/video-analysis/timeline/timeline.staff.js");
  const tag = { startMs: 0, endMs: 15000, phase: "In Possession", subPhase: "Build Up", matchId, videoId };
  const clips = [{ ...tag, id: "b", ownerId: "B" }, { ...tag, id: "legacy" }, { ...tag, id: "a", createdBy: "A" }];
  const state = { clips, match: { id: matchId }, video: { id: videoId }, staff: { viewerId: "A" } };
  expect(staffTimelineClips(state)).toEqual([clips[2]]);
  const all = selectStaff(state, []);
  expect(staffTimelineClips(all)).toEqual(clips);
  expect(codingClipsFromState(all)).toEqual([clips[2]]);
  expect(resolveOutcomeTargetClip(all, 50)?.id).toBe("a");
  expect(resolveOutcomeTargetClip({ ...all, selectedClipId: "b" }, 50)).toBeNull();
  const colleague = selectStaff(all, ["B"]);
  expect(resolveOutcomeTargetClip(colleague, 50)).toBeNull();
  expect(staffTimelineClips(includeTagAuthor(colleague))).toEqual([clips[0], clips[2]]);
  expect(findReusableSameCategoryClip({ ...all, clips: [clips[0]] }, { laneMode: "subPhase", label: "Build Up" })).toBeNull();
  expect(staffTimelineClips(selectStaff(all, [""]))).toEqual([clips[1]]);
  expect(state.clips).toBe(clips);
});
