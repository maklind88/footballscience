import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";

const require = createRequire(import.meta.url);
const { handleVideoAnalysisRequest } = require("../api/_lib/video-analysis-database.js");
const { recordAnalysisOperation } = require("../api/_lib/video-analysis-collaboration-database.js");
const uuid = () => crypto.randomUUID();
const clubId = uuid(), teamId = uuid(), organizationId = uuid();
const coach = { id:uuid(), appMetadataRole:"coach", status:"active", teamId, clubId };
const peer = { ...coach, id:uuid() };
const source = { matchId:uuid(), videoId:uuid() };
const clip = { id:uuid(), revision:1, start_ms:2000, end_ms:17000, created_by:coach.id, metadata:{ visibility:"team" } };
const body = { ...source, requestId:uuid(), clipId:clip.id, revision:1, startMs:2000, endMs:17000, message:"Review" };

async function request(actor, data, action = data ? "send-bench-clip" : "bench-inbox") {
  const req = Readable.from(data ? [JSON.stringify(data)] : []);
  req.url = "/api/video-analysis?" + new URLSearchParams({ ...source, action });
  req.method = data ? "POST" : "GET";
  const headers = {};
  const res = { setHeader(k,v) { headers[k] = v; }, end(raw) { this.body = JSON.parse(raw); } };
  await handleVideoAnalysisRequest(req, res, actor);
  if (action !== "timeline-operations") expect(headers["Cache-Control"]).toBe("private, no-store");
  return { status:res.statusCode, ...res.body };
}

test("bench validates membership, original, retry and read-time access without leaking staff notes", async () => {
  const original = { fetch, url:process.env.SUPABASE_URL, key:process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = "https://bench-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "service-role-test";
  const saved = [];
  let member = true;
  let legacy = false;
  const team = { id:teamId, organization_id:organizationId, club_id:clubId, status:"active" };
  global.fetch = async (url, options) => {
    const { pathname, searchParams:p } = new URL(url);
    const table = pathname.split("/").pop();
    if (pathname.includes("/auth/")) return Response.json({ id:table, app_metadata:{ role:"coach", status:"active" } });
    const platform = {
      platform_memberships: member ? [{ ...team, id:uuid(), team_id:teamId, scope:"team", role:"coach", accepted_at:"2026-01-01" }] : [],
      platform_user_profiles:[{ status:"active" }],
      platform_organizations:[{ id:organizationId, status:"active", metadata:{ legacyOrganization:legacy ? "football-science-live" : "" } }],
      platform_clubs:[{ id:clubId, organization_id:organizationId, status:"active" }],
      platform_teams:[team],
      platform_module_migration_checkpoints:[],
    };
    if (platform[table]) return Response.json(platform[table]);
    if (options.method === "POST") {
      expect(table).toBe("video_analysis_operations");
      const row = JSON.parse(options.body);
      expect(row.actor_id).toBe(coach.id);
      expect(row.team_id).toBe(teamId);
      if (saved.some(item => item.idempotency_key === row.idempotency_key)) return Response.json({}, { status:409 });
      expect(row.payload).toEqual({ message:"Review" });
      saved.push({ ...row, id:uuid(), created_at:new Date().toISOString() });
      return Response.json(saved);
    }
    expect(p.get("organization_id")).toBe("eq." + (legacy ? "club-ncc" : clubId));
    expect(p.get("team_id")).toBe("eq." + (legacy ? "team-ncc-first" : teamId));
    if (p.get("operation_type") === "not.in.(bench.send,playlist.share)") return Response.json([]);
    expect(p.get("match_id")).toBe("eq." + source.matchId);
    expect(p.get("video_id")).toBe("eq." + source.videoId);
    if (table === "video_clip_instances") {
      expect(p.get("status")).toBe("eq.active");
      expect(p.get("archived_at")).toBe("is.null");
      expect(p.get("id")).toBe("in.(" + clip.id + ")");
      return Response.json([clip]);
    }
    expect(p.get("operation_type")).toBe("eq.bench.send");
    return Response.json(saved);
  };
  try {
    for (const invalid of [{ teamId:uuid() }, { playerOnly:true }, { status:"paused" }, { appMetadataRole:"" }, { appMetadataRole:"guest" }]) {
      expect((await request({ ...peer, ...invalid })).status).toBe(403);
    }
    member = false;
    expect((await request(peer)).status).toBe(403);
    member = true;
    const legacyCoach = { ...coach, teamId:"team-ncc-first", clubId:"club-ncc" };
    team.legacy_team_id = "team-north-carolina-courage";
    expect((await request(legacyCoach)).status).toBe(403);
    legacy = true;
    expect((await request(legacyCoach)).messages).toEqual([]);
    legacy = false;
    expect((await request(peer,body)).status).toBe(403);
    expect((await request(coach,{ ...body, endMs:18000 })).status).toBe(409);
    expect((await request(coach,{ ...body, message:"x".repeat(501) })).status).toBe(400);
    expect((await recordAnalysisOperation({ operationType:"bench.send", entityType:"clip" },coach)).status).toBe(403);
    expect(saved).toHaveLength(0);
    expect((await request(coach,{ ...body, actorId:peer.id, teamId:uuid() })).sent).toBe(true);
    expect((await request(coach,body)).sent).toBe(true);
    expect((await request(coach,{ ...body, message:"Different" })).status).toBe(409);
    expect(saved).toHaveLength(1);
    expect(saved[0].payload).toEqual({ message:"Review" });
    expect((await request(peer)).messages).toMatchObject([{ clipId:clip.id, message:"Review" }]);
    expect((await request(peer,null,"timeline-operations")).operations).toEqual([]);
    clip.revision++;
    expect((await request(peer)).messages).toEqual([]);
    clip.revision--;
    clip.metadata.visibility = "private";
    expect((await request(coach)).messages).toEqual([]);
    expect((await request(coach,body)).status).toBe(403);
  } finally {
    global.fetch = original.fetch;
    for (const [key,value] of [["SUPABASE_URL",original.url],["SUPABASE_SERVICE_ROLE_KEY",original.key]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
