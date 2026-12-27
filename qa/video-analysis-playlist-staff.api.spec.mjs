import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";

const require = createRequire(import.meta.url);
const { handleVideoAnalysisRequest } = require("../api/_lib/video-analysis-database.js");
const { recordAnalysisOperation } = require("../api/_lib/video-analysis-collaboration-database.js");
const uuid = () => crypto.randomUUID();
const clubId = uuid(), teamId = uuid(), organizationId = uuid();
const member = (role, firstName) => ({ id: uuid(), appMetadataRole: role, role, firstName, status: "active", clubId, teamId });
const coach = member("coach", "Alex"), analyst = member("analyst", "Sam"), peer = member("coach", "Lee");
const others = [{ ...member("coach", "Out"), teamId: uuid() }, { ...member("coach", "Paused"), status: "paused" },
  member("guest", "Guest"), member("player-portal", "Player")];
const staff = [coach, analyst, peer, ...others];
const timeline = uuid(), rowId = uuid(), presentation = uuid();
const reference = "timeline:" + timeline + ":stable-key";
const data = { requestId: uuid(), rowId, reference, recipientIds: [analyst.id] };

async function request(actor, action, body) {
  const req = Readable.from(body ? [JSON.stringify(body)] : []);
  req.url = "/api/video-analysis?action=" + action;
  req.method = body ? "POST" : "GET";
  const res = { setHeader(k, v) { this[k] = v; }, end(raw) { this.body = JSON.parse(raw); } };
  await handleVideoAnalysisRequest(req, res, actor);
  if (action !== "timeline-operations") expect(res["Cache-Control"]).toBe("private, no-store");
  return { status: res.statusCode, ...res.body };
}

test("staff deliveries are verified, atomic, idempotent and visible only to named team recipients", async () => {
  const original = { fetch, url: process.env.SUPABASE_URL, key: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = "https://playlist-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
  const saved = [];
  const videoId = uuid(), matchId = uuid();
  const base = { created_by: coach.id, video_id: videoId, match_id: matchId, start_ms: 1000, end_ms: 3000 };
  const teamClip = { ...base, id: uuid(), metadata: { visibility: "team" } };
  const secondClip = { ...base, id: uuid(), metadata: { visibility: "private", ownerId: analyst.id } };
  let clips = [teamClip, secondClip];
  let access = true;
  let archived = false;
  let legacy = false;
  const team = { id: teamId, organization_id: organizationId, club_id: clubId, status: "active" };
  global.fetch = async (url, options) => {
    const { pathname, searchParams: p } = new URL(url);
    const table = pathname.split("/").pop();
    if (pathname.includes("/auth/")) {
      const user = staff.find(s => s.id === table);
      const metadata = legacy && user.teamId === teamId ? { clubId: "club-north-carolina-courage", teamId: "team-north-carolina-courage" } : { clubId, teamId: user.teamId };
      return Response.json({ id: table, app_metadata: { role: user.role, status: user.status,
        fs_player_library: legacy && user === analyst ? "ncc-first" : undefined },
        user_metadata: metadata, email: "secret@example.org" });
    }
    const filter = p.get("user_id") || "";
    const platform = {
      platform_memberships: !access ? [] : staff.filter(s => !filter || filter === "eq." + s.id).map(s => ({
        ...team, id: uuid(), user_id: s.id, team_id: teamId, scope: "team", role: s.role, accepted_at: "2026-01-01",
      })),
      platform_user_profiles: staff.filter(s => filter.includes(s.id)).map(s => ({
        user_id: s.id, status: "active", display_name: s.firstName,
      })),
      platform_organizations: [{ id: organizationId, status: "active", metadata: { legacyOrganization: "football-science-live" } }],
      platform_clubs: [{ id: clubId, organization_id: organizationId, status: "active" }],
      platform_teams: [team],
      platform_module_migration_checkpoints: [],
    };
    if (platform[table]) {
      if (table === "platform_memberships" && !filter) {
        expect(p.get("organization_id")).toBe("eq." + organizationId);
        expect(p.get("or")).toContain("team_id.eq." + teamId);
        expect(p.get("accepted_at")).toBe("not.is.null");
      }
      return Response.json(platform[table]);
    }
    if (options.method === "POST") {
      expect(table).toBe("video_analysis_operations");
      const row = JSON.parse(options.body);
      if (saved.some(item => item.idempotency_key === row.idempotency_key)) return Response.json({}, { status: 409 });
      saved.unshift({ ...row, id: uuid(), created_at: new Date().toISOString() });
      return Response.json([row]);
    }
    if (legacy && p.get("team_id") === "eq.team-north-carolina-courage") {
      expect(table).toBe("video_analysis_operations");
      expect(p.get("organization_id")).toBe("eq.club-north-carolina-courage");
      return Response.json([]);
    }
    expect(p.get("organization_id")).toBe("eq." + (legacy ? "club-ncc" : clubId));
    expect(p.get("team_id")).toBe("eq." + (legacy ? "team-ncc-first" : teamId));
    if (table === "video_videos") {
      expect(p.get("archived_at")).toBe("is.null");
      expect(p.get("status")).toBe("neq.archived");
      return Response.json(archived ? [] : [{ id: videoId, match_id: matchId, local_video_identifier: "source" }]);
    }
    if (table === "video_presentations") return Response.json([{ id: presentation }]);
    if (table === "video_timelines") return Response.json([{ id: timeline }]);
    if (table === "video_timeline_lanes") {
      expect(p.get("timeline_id")).toBe("eq." + timeline);
      expect(p.get("status")).toBe("eq.active");
      expect(p.get("source_type")).toBe("eq.manual");
      return Response.json([{ id: rowId, label: "Moments", query_json: { source: "fs-player-playlist", playlistKey: "stable-key",
        clipEdits: { [teamClip.id]: { startMs: 1200, note: "not shared", drawings: [
          { tool: "arrow", atMs: 1500, sourceId: "local-video-" + "a".repeat(40), pauseSeconds: 7,
            weight:"bold", note: "not shared", geometry: { x1: 10, y1: 20, x2: 35, y2: 42, qx:20, qy:18, extra: "not shared" } },
          { tool:"area",atMs:1500,sourceId:"local-video-"+"a".repeat(40),weight:"not shared",
            geometry:{x1:1,y1:1,x2:30,y2:30,x3:26,y3:5,x4:2,y4:30,qx:"not shared"} },
          { tool: "track", atMs: 1600, sourceId: "local-video-" + "a".repeat(40),
            geometry: {cx: 30, cy: 40, rx: 2, ry: 4}, points: [[0,30,40],[80,31,42],[550,35,44,1]], note: "not shared" },
          { tool: "track", atMs: 1700, sourceId: "local-video-" + "a".repeat(40),
            geometry: {cx: 30, cy: 40, rx: 2, ry: 4}, points: [[0,30,40],[80,31,42,"not shared"]] },
        ] } } } }]);
    }
    if (table === "video_timeline_lane_clips" || table === "video_presentation_items") {
      expect(p.get("status")).toBe("eq.active");
      if (table === "video_timeline_lane_clips") {
        expect(p.get("timeline_id")).toBe("eq." + timeline);
        expect(p.get("lane_id")).toBe("eq." + rowId);
      } else expect(p.get("presentation_id")).toBe("eq." + presentation);
      return Response.json([teamClip, secondClip].map(clip => ({ clip_instance_id: clip.id })));
    }
    if (table === "video_clip_instances") {
      expect(p.get("id")).toBe("in.(" + teamClip.id + "," + secondClip.id + ")");
      expect(p.get("status")).toBe("eq.active");
      expect(p.get("archived_at")).toBe("is.null");
      return Response.json(clips);
    }
    expect(table).toBe("video_analysis_operations");
    if (p.get("operation_type") === "not.in.(bench.send,playlist.share)") return Response.json([]);
    expect(p.get("operation_type")).toBe("eq.playlist.share");
    if (p.get("idempotency_key")) return Response.json(saved.filter(row => "eq." + row.idempotency_key === p.get("idempotency_key")));
    expect(p.get("payload")).toMatch(/^cs\.\{"recipients":\["[a-z0-9-]+"\]\}$/);
    // Deliberately return other recipients as well to exercise the second check.
    return Response.json(saved);
  };
  try {
    const directory = await request(coach, "playlist-staff");
    expect(directory.staff).toEqual([{ id: peer.id, name: "Lee", role: "coach" }, { id: analyst.id, name: "Sam", role: "analyst" }]);
    expect((await request(coach, "share-playlist")).status).toBe(405);
    expect((await request({ ...coach, playerOnly: true }, "playlist-inbox")).status).toBe(403);
    expect((await request({ ...coach, teamId: uuid() }, "playlist-staff")).status).toBe(403);
    expect((await recordAnalysisOperation({ operationType: "playlist.share", entityType: "playlist" }, coach)).status).toBe(403);
    for (const bad of [coach, ...others, { id: uuid() }]) {
      expect((await request(coach, "share-playlist", { ...data, recipientIds: [analyst.id, bad.id] })).status).not.toBe(200);
    }
    expect((await request(coach, "share-playlist", { ...data, rowId: uuid() })).status).toBe(409);
    expect((await request(coach, "share-playlist", { ...data, reference: reference + "-missing" })).status).toBe(409);
    // The sender and analyst can access both clips, the second recipient cannot.
    const mixed = { ...data, recipientIds: [analyst.id, peer.id], clipIds: [teamClip.id] };
    expect(await request(coach, "share-playlist", mixed)).toMatchObject({ status: 409, reason: expect.stringContaining("private") });
    expect((await request(coach, "share-playlist", { ...mixed, reference: "presentation:" + presentation })).status).toBe(409);
    expect((await request(peer, "share-playlist", data)).status).toBe(409);
    clips = [teamClip];
    expect((await request(coach, "share-playlist", data)).status).toBe(409);
    secondClip.metadata.visibility = "team";
    clips = [teamClip, secondClip];
    expect(saved).toHaveLength(0);
    expect((await request(coach, "share-playlist", { ...data, actorId: peer.id, teamId: uuid() })).shared).toBe(1);
    expect((await request(coach, "share-playlist", data)).shared).toBe(1);
    expect((await request(coach, "share-playlist", { ...data, recipientIds: [peer.id] })).status).toBe(409);
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ actor_id: coach.id, team_id: teamId, organization_id: clubId });
    expect(saved[0].payload).toEqual({ reference, recipients: [analyst.id] });
    expect((await request(peer, "playlist-inbox")).shares).toEqual([]);
    expect((await request(analyst, "playlist-inbox")).shares).toEqual([{ reference, sharedBy: "Alex", sharedAt: saved[0].created_at }]);
    expect((await request(coach, "share-playlist", { ...data, requestId: uuid() })).shared).toBe(1);
    expect((await request(analyst, "playlist-inbox")).shares).toHaveLength(1);
    expect((await request(coach, "share-playlist", { requestId: uuid(), reference: "presentation:" + presentation,
      recipientIds: [analyst.id, peer.id, peer.id] })).shared).toBe(2);
    expect((await request(peer, "playlist-inbox")).shares).toMatchObject([{ reference: "presentation:" + presentation }]);
    expect((await request(analyst, "timeline-operations")).operations).toEqual([]);
    legacy = true;
    team.legacy_team_id = "team-north-carolina-courage";
    const firstTeam = { ...coach, clubId: "club-ncc", teamId: "team-ncc-first" };
    expect((await request(firstTeam, "playlist-staff")).staff).toEqual([
      { id: peer.id, name: "Lee", role: "coach" }, { id: analyst.id, name: "Sam", role: "analyst" },
    ]);
    const recipient = { ...peer, clubId: "club-north-carolina-courage", teamId: "team-north-carolina-courage" };
    const privateShare = { ...data, recipientIds: [peer.id], requestId: uuid() };
    secondClip.metadata.visibility = "private";
    expect((await request(firstTeam, "share-playlist", { ...privateShare, includeOwnPrivate: true })).status).toBe(409);
    secondClip.metadata.ownerId = coach.id;
    expect((await request(firstTeam, "share-playlist", privateShare)).status).toBe(412);
    expect((await request(firstTeam, "share-playlist", { ...privateShare, includeOwnPrivate: true })).shared).toBe(1);
    const review = saved[0];
    expect((await request(recipient, "playlist-inbox")).shares).toEqual([
      expect.objectContaining({ reviewId: review.id, reference, title: "Moments", clipCount: 2 }),
    ]);
    const read = "playlist-review&id=" + review.id;
    expect((await request({ ...recipient, id: analyst.id }, read)).status).toBe(404);
    const received = await request(recipient, read);
    expect(received.clips.map(item => item.id)).toEqual([teamClip.id, secondClip.id]);
    expect(received.clips[0]).toMatchObject({ videoSourceIdentifier: "source", startMs: 1200 });
    expect(received.clips[0].drawings).toMatchObject([
      { tool: "arrow", atMs: 1500, pauseSeconds: 7, weight:"bold", geometry:{qx:20,qy:18} },
      { tool:"area",atMs:1500,geometry:{x3:26,y3:5,x4:2,y4:30} },
      { tool: "track", atMs: 1600, points: [[0,30,40],[80,31,42],[550,35,44,1]] },
    ]);
    expect(JSON.stringify(received)).not.toMatch(/metadata|not shared|ownerId|created_by/);
    archived = true;
    expect((await request(recipient, read)).status).toBe(409);
    archived = false;
    review.payload.review.teamId = uuid();
    expect((await request(recipient, read)).status).toBe(404);
    review.payload.review.teamId = teamId;
    secondClip.end_ms += 1000;
    expect((await request(recipient, read)).status).toBe(409);
    access = false;
    expect((await request(recipient, read)).status).toBe(403);
    legacy = false;
    access = false;
    expect((await request(analyst, "playlist-inbox")).status).toBe(403);
  } finally {
    global.fetch = original.fetch;
    for (const [key, value] of [["SUPABASE_URL", original.url], ["SUPABASE_SERVICE_ROLE_KEY", original.key]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
