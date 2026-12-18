import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { normalizeClipPayload, handleVideoAnalysisRequest } = require("../api/_lib/video-analysis-database.js");
const { normalizeSetup, saveTrainingSetup } = require("../api/_lib/video-analysis-training.js");
const matchId = crypto.randomUUID();
const videoId = crypto.randomUUID();
const actor = { id: "coach", clubId: "club", teamId: "team" };
const drill = { id: crypto.randomUUID(), pitch: "North", name: "Rondo", startMs: 0, endMs: 60000 };
const setup = { exercises: [drill], groups: [{ playerId: "p1", bib: "Blue" }] };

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
