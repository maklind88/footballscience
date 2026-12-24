import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";

const require = createRequire(import.meta.url);
const actor = { id: "coach", clubId: "club", teamId: "team" };
const clipId = randomUUID();
const presentationId = randomUUID();
const sectionId = randomUUID();

async function add(destination, method = "POST") {
  const { handleVideoAnalysisRequest } = require("../api/_lib/video-analysis-database.js");
  const req = Readable.from([JSON.stringify({ clipId, ...destination })]);
  req.method = method;
  req.url = "/api/video-analysis?action=add-presentation-clip";
  const res = { setHeader() {}, end(value) { this.payload = JSON.parse(value); } };
  await handleVideoAnalysisRequest(req, res, actor);
  return { status: res.statusCode, ...res.payload };
}

test("adding one clip uses scoped records, never replaces presentation contents or shares", async () => {
  const originalFetch = globalThis.fetch;
  const original = { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY };
  process.env.SUPABASE_URL = "https://playlist-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
  const source = { id: clipId, status: "active", created_by: actor.id, metadata: { visibility: "private" } };
  const tables = {
    video_clip_instances: [source],
    video_presentations: [{ id: presentationId, owner_id: "owner", title: "Seattle", updated_at: "2026-09-21T10:00:00Z",
      metadata: { clipCount: 1, original: true } }],
    video_presentation_sections: [{ id: sectionId, presentation_id: presentationId, title: "First" }],
    video_presentation_items: [{ id: randomUUID(), presentation_id: presentationId, section_id: sectionId,
      sort_order: 6, clip_instance_id: randomUUID(), coach_note: "Keep this" }],
  };
  const writes = [];
  try {
    globalThis.fetch = async (url, options) => {
      const parsed = new URL(url);
      const table = parsed.pathname.split("/").at(-1);
      const params = parsed.searchParams;
      const body = options.body ? JSON.parse(options.body) : null;
      if (options.method !== "POST") {
        expect(params.get("organization_id")).toBe("eq.club");
        expect(params.get("team_id")).toBe("eq.team");
      }
      if (body) writes.push({ table, body });
      if (options.method === "POST") {
        expect(body).toMatchObject({ team_id: "team", organization_id: "club", created_by: "coach" });
        const row = { ...body, id: randomUUID() };
        tables[table].push(row);
        return Response.json([row]);
      }
      const rows = (tables[table] || []).filter(row => ["id", "presentation_id"].every(key =>
        !params.get(key)?.startsWith("eq.") || params.get(key) === `eq.${row[key]}`));
      if (body && !params.has("id")) return Response.json([]);
      if (body) rows.forEach(row => Object.assign(row, body));
      return Response.json(rows);
    };
    expect((await add({ presentationId }, "PATCH")).status).toBe(405);
    expect((await add({ presentationId: "bad", title: "New" })).status).toBe(400);
    expect((await add({ presentationId: randomUUID() })).status).toBe(404);
    source.created_by = "other";
    expect((await add({ presentationId })).status).toBe(404);
    source.created_by = actor.id;
    expect(writes).toEqual([]);
    const added = await add({ presentationId });
    expect(added.status).toBe(200);
    expect(added.presentation.sections[0].items).toMatchObject([{ coachNote: "Keep this" }, { clipId, sortOrder: 7 }]);
    expect(writes.map(item => item.table)).toEqual(["video_presentation_items", "video_presentations"]);
    expect(writes[1].body).toEqual({ metadata: { clipCount: 2, original: true } });
    expect((await add({ presentationId })).status).toBe(409);
    expect(writes).toHaveLength(2);
    const created = await add({ title: "  Post-match  " });
    expect(created.status).toBe(200);
    expect(created.presentation).toMatchObject({ title: "Post-match", ownerId: actor.id, shareTargets: [],
      sections: [{ title: "Clips", items: [{ clipId }] }] });
    expect(created.presentation.id).not.toBe(presentationId);
  } finally {
    globalThis.fetch = originalFetch;
    for (const [key, value] of Object.entries(original)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});
