import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { saveCodingTemplate } = require("../api/_lib/video-analysis-coding-template-database.js");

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
