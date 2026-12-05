import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import { Readable } from "node:stream";

const require = createRequire(import.meta.url);
const { saveCodingTemplate } = require("../api/_lib/video-analysis-coding-template-database.js");
const { handleVideoAnalysisRequest } = require("../api/_lib/video-analysis-database.js");

test("new tag panels use a separate identity even if their title is taken", async () => {
  const originalId = "a31b0175-5b87-4367-a80d-fc6d897ac7b1";
  const newId = "037018d2-8743-4322-b430-186237755a66";
  const actor = { clubId: "club-a", teamId: "team-a", id: "analyst" };
  const saved = new Map([[originalId, { id: originalId, title: "Default", is_default: true }]]);
  const writes = [];
  const originalFetch = globalThis.fetch;
  const originalUrl = process.env.SUPABASE_URL;
  const originalKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://tag-panels-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
  try {
    globalThis.fetch = async (url, options = {}) => {
      const { pathname, searchParams } = new URL(url);
      const table = pathname.split("/").at(-1);
      const method = options.method || "GET";
      const id = searchParams.get("id")?.slice(3);
      if (method !== "POST") {
        expect(searchParams.get("organization_id")).toBe("eq.club-a");
        expect(searchParams.get("team_id")).toBe("eq.team-a");
      }
      if (method === "GET") {
        if (table !== "video_coding_templates") return Response.json([]);
        return Response.json(saved.has(id) ? [saved.get(id)] : []);
      }
      const body = JSON.parse(options.body);
      writes.push({ method, table, id: id || body.id || searchParams.get("template_id")?.slice(3) });
      if (table !== "video_coding_templates") return Response.json([]);
      if (method === "POST" && [...saved.values()].some(row => row.title === body.title)) {
        return Response.json({ message: "Duplicate title" }, { status: 409 });
      }
      const row = { ...body, id: id || body.id };
      saved.set(row.id, row);
      return Response.json([row]);
    };
    const draft = { id: newId, title: "Default", settings: { customTagPanel: true, momentHotkeys: { mg: "y" } }, buttons: [] };
    expect((await saveCodingTemplate(draft, actor)).status).toBe(409);
    expect(writes).toEqual([{ method: "POST", table: "video_coding_templates", id: newId }]);
    const created = await saveCodingTemplate({ ...draft, title: "Training" }, actor);
    expect(created.payload.template).toMatchObject({
      id: newId, databaseId: newId, isDefault: false, buttons: [], settings: { momentHotkeys: { mg: "y" } },
    });
    const retry = await saveCodingTemplate({ ...draft, title: "Training" }, actor);
    expect(retry.payload.template.databaseId).toBe(newId);
    expect(writes.every(entry => entry.id === newId)).toBe(true);
    expect(saved.get(originalId)).toEqual({ id: originalId, title: "Default", is_default: true });
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = originalUrl;
    if (originalKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = originalKey;
  }
});

test("archive only changes the selected custom panel in the actor's team and stale saves cannot restore it", async () => {
  const actor = { clubId: "club-a", teamId: "team-a", id: "analyst" };
  const panel = (suffix, options = {}) => ({
    id: `037018d2-8743-4322-b430-186237755a6${suffix}`,
    title: `Panel ${suffix}`, organization_id: "club-a", team_id: "team-a",
    is_default: false, status: "active", settings: { customTagPanel: true }, ...options,
  });
  const original = panel(1, { is_default: true });
  const custom = panel(2);
  const legacy = panel(3, { settings: {} });
  const otherTeam = panel(4, { team_id: "team-b" });
  const rows = [original, custom, legacy, otherTeam];
  const untouched = structuredClone([original, legacy, otherTeam]);
  const writes = [];
  const previous = globalThis.fetch;
  const previousUrl = process.env.SUPABASE_URL;
  const previousKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  process.env.SUPABASE_URL = "https://tag-panel-archive-test.supabase.co";
  process.env.SUPABASE_SERVICE_ROLE_KEY = "test-only";
  const archive = async (templateId, method = "POST") => {
    const req = Object.assign(Readable.from([JSON.stringify({ templateId })]), {
      method, url: "/api/video-analysis?action=archive-coding-template",
    });
    const res = { setHeader() {}, end() {} };
    await handleVideoAnalysisRequest(req, res, actor);
    return res.statusCode;
  };
  try {
    let staleRead = false;
    globalThis.fetch = async (url, options) => {
      const { pathname, searchParams } = new URL(url);
      expect(pathname).toBe("/rest/v1/video_coding_templates");
      expect(searchParams.get("organization_id")).toBe("eq.club-a");
      expect(searchParams.get("team_id")).toBe("eq.team-a");
      const row = rows.find(item => searchParams.get("id") === `eq.${item.id}` && item.team_id === actor.teamId);
      if (options.method === "GET") return Response.json(row ? [{ ...row, status: staleRead ? "active" : row.status }] : []);
      expect(options.method).toBe("PATCH");
      expect(searchParams.get("status")).toBe("eq.active");
      const body = JSON.parse(options.body);
      if (body.status === "archived") {
        expect(searchParams.get("is_default")).toBe("eq.false");
        expect(searchParams.get("settings")).toBe('cs.{"customTagPanel":true}');
        if (!row || row.status !== "active" || row.is_default || !row.settings.customTagPanel) return Response.json([]);
        expect(Object.keys(body).sort()).toEqual(["archived_at", "status"]);
      } else if (!row || row.status !== "active") return Response.json([]);
      writes.push(row.id);
      Object.assign(row, body);
      return Response.json([row]);
    };
    expect(await archive(custom.id, "DELETE")).toBe(405);
    expect(await archive("not-a-panel-id")).toBe(400);
    for (const row of [original, legacy, otherTeam]) expect(await archive(row.id)).toBe(404);
    expect(writes).toEqual([]);
    expect(await archive(custom.id)).toBe(200);
    expect(custom).toMatchObject({ status: "archived", title: "Panel 2", settings: { customTagPanel: true } });
    expect(await archive(custom.id)).toBe(404);
    expect((await saveCodingTemplate({ id: custom.id, title: custom.title }, actor)).status).toBe(409);
    staleRead = true;
    expect((await saveCodingTemplate({ id: custom.id, title: custom.title }, actor)).status).toBe(409);
    expect(writes).toEqual([custom.id]);
    expect([original, legacy, otherTeam]).toEqual(untouched);
  } finally {
    globalThis.fetch = previous;
    if (previousUrl === undefined) delete process.env.SUPABASE_URL; else process.env.SUPABASE_URL = previousUrl;
    if (previousKey === undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY = previousKey;
  }
});
