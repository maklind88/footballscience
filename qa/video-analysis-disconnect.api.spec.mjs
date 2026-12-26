import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";

const require = createRequire(import.meta.url);
const { handleVideoAnalysisRequest } = require("../api/_lib/video-analysis-database.js");
const matchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9152";
const videoId = "26c70a43-5ee1-43f7-9e56-8e1c1be3a725";
const otherMatchId = "2a4e615e-f3e7-4fc7-bb70-a02db63c9153";
const actor = { clubId: "club-a", teamId: "team-a", id: "analyst" };

async function request(action, body) {
  const req = Object.assign(Readable.from(body ? [JSON.stringify(body)] : []), {
    url: `/api/video-analysis?action=${action}`, method: body ? "POST" : "GET", headers: {},
  });
  let data;
  const res = { setHeader() {}, end(raw) { data = JSON.parse(raw); } };
  await handleVideoAnalysisRequest(req, res, actor);
  return { status: res.statusCode, data };
}

test("manual IDP sessions create only a team-scoped training record for a valid calendar date", async () => {
  const originalFetch = globalThis.fetch;
  const { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY } = process.env;
  process.env.SUPABASE_URL = "https://video-link-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
  const writes = [];
  try {
    globalThis.fetch = async (url, options) => {
      const row = JSON.parse(options.body);
      writes.push({ path: new URL(url).pathname, method: options.method, row });
      return Response.json([{ id: matchId, ...row }]);
    };
    expect((await request("create-idp-session", { date: "2027-02-29" })).status).toBe(400);
    const response = await request("create-idp-session", {
      date: "2027-01-12", name: "Finishing", teamId: "other", matchId: otherMatchId, scheduleEventId: "training",
    });
    expect(response.data.match).toMatchObject({ id: matchId, event_type: "training", schedule_event_id: "", latest_video: null });
    expect(writes).toEqual([{
      path: "/rest/v1/video_matches", method: "POST",
      row: { organization_id: "club-a", team_id: "team-a", created_by: "analyst", match_date: "2027-01-12",
        title: "IDP - Finishing", metadata: { eventType: "training", sessionKind: "idp", scheduleDayKey: "2027-01-12", linkedFrom: "video-analysis-library" } },
    }]);
  } finally {
    globalThis.fetch = originalFetch;
    if (SUPABASE_URL === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = SUPABASE_URL;
    if (SUPABASE_SERVICE_ROLE_KEY === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = SUPABASE_SERVICE_ROLE_KEY;
  }
});

test("disconnect only updates the selected scoped video and relinking the same file retains its identity", async () => {
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://video-link-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
  const video = { id: videoId, match_id: matchId, title: "Wrong recording", local_video_identifier: "local-video-name", status: "active" };
  const mutations = [];
  try {
    globalThis.fetch = async (url, options = {}) => {
      const { pathname, searchParams } = new URL(url);
      const table = pathname.split("/").at(-1);
      const method = options.method || "GET";
      if (method !== "GET") mutations.push({ table, method, params: searchParams, body: JSON.parse(options.body) });
      if (table === "video_videos" && method === "PATCH") {
        expect(Object.fromEntries(searchParams)).toMatchObject({
          organization_id: "eq.club-a", team_id: "eq.team-a", id: `eq.${videoId}`,
        });
        if (searchParams.get("match_id") !== `eq.${matchId}`) return Response.json([]);
        Object.assign(video, JSON.parse(options.body));
      }
      if (table === "video_videos") return Response.json([video]);
      if (table === "video_matches") return Response.json([{ id: matchId, title: "Seattle" }]);
      if (table === "video_sources") return Response.json([{ id: "source-a", video_id: videoId, match_id: matchId }]);
      if (table === "video_clip_instances") return Response.json([{ match_id: matchId }, { match_id: matchId }]);
      return Response.json([]);
    };
    expect((await request("disconnect-video-link", { matchId: otherMatchId, videoId })).status).toBe(404);
    expect(video.status).toBe("active");
    mutations.length = 0;
    expect((await request("disconnect-video-link", { matchId, videoId })).status).toBe(200);
    expect(mutations.map(({ table, method, body }) => ({ table, method, body }))).toEqual([
      { table: "video_videos", method: "PATCH", body: { status: "missing-local-file" } },
    ]);
    const disconnected = (await request("matches")).data.matches[0];
    expect(disconnected).toMatchObject({
      id: matchId, latest_video: null, latest_source: null, disconnected_video_ids: [videoId], clip_count: 2,
    });
    const relink = { displayName: video.title, localVideoIdentifier: video.local_video_identifier };
    expect((await request("create-local-video-source", { ...relink, matchId: otherMatchId })).status).toBe(409);
    expect((await request("create-local-video-source", { ...relink, matchId })).data.video).toMatchObject({ id: videoId, status: "active" });
    expect((await request("matches")).data.matches[0]).toMatchObject({
      latest_video: { id: videoId }, disconnected_video_ids: [], clip_count: 2,
    });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
  }
});
