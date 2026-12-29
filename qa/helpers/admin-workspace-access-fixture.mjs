import { expect } from "@playwright/test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const handler = require("../../api/app-state.js");
const hub = "football-workspace-hub-v3";
const schedule = "football-schedule-v1";
const period = "football-periodization-v2";
const id = n => "79f132ab-3994-4025-9117-" + String(n).padStart(12,"0");
const [admin, first, second, third, paused, forged, player, team, org] = Array.from({length: 9}, (_, n) => id(n + 1));
export const moduleAdmin = id(10);
export const scout = id(11);
export const departmentAdmin = id(12);

// The regular HTTP handler, auth, access, CAS and audit implementation run in
// process. All requests end at this fixture, including storage compatibility I/O.
async function fixture(run, legacy = false, academyPolicy, extraRows = []) {
  const env = process.env, fetch = global.fetch;
  process.env = { ...env, SUPABASE_URL: "https://example.supabase.co", APP_STATE_DATABASE_MODE: "database",
    SUPABASE_ANON_KEY: "synthetic", SUPABASE_SERVICE_ROLE_KEY: "synthetic" };
  const db = { writes: 0, audits: [], race: false, identities: new Map() };
  const rows = [
    [hub, "platform-shell", { workspaces: [{ id: "schedule" }], workspaceAccess: { academy: academyPolicy, schedule: {
      view: ["admin", "coach", ...(legacy ? ["scout"] : [])], edit: ["admin", "coach", ...(legacy ? ["scout"] : [])],
    } } }],
    [schedule, "schedule", { events: [] }],
    [period, "periodization", { days: {} }],
    ...extraRows,
  ].map(([state_key, module_id, value]) => ({
    state_key, module_id, value: JSON.stringify(value), organization_id: "global", revision: 5, removed: false,
  }));
  global.fetch = async (url, options = {}) => {
    const { origin, pathname, searchParams } = new URL(url);
    expect(origin).toBe("https://example.supabase.co");
    if (pathname === "/auth/v1/user") {
      const token = new Headers(options.headers).get("authorization").slice(7);
      const identity = db.identities.get(token) || {};
      const user = identity.id || token;
      return Response.json({ id: user, user_metadata: { role: "admin", department: "Football", ...identity.profile },
        app_metadata: { role: user === forged ? undefined : user === player ? "player-portal"
          : [admin, moduleAdmin, departmentAdmin, paused].includes(user) ? "admin" : user === scout ? "scout" : "coach",
          status: user === paused ? "paused" : "active", ...identity.app } });
    }
    if (pathname === "/rest/v1/platform_app_state_records") {
      const keys = searchParams.get("state_key");
      return Response.json(rows.filter(row => !keys || keys.includes(row.state_key)));
    }
    if (pathname.endsWith("/rpc/write_platform_app_state_record")) {
      const write = JSON.parse(options.body);
      const row = rows.find(item => item.state_key === write.p_state_key);
      if (db.race || row.revision !== write.p_expected_revision) return Response.json([{ ...row, applied: false }]);
      Object.assign(row, { value: write.p_value, revision: write.p_next_revision, removed: write.p_removed,
        value_hash: write.p_value_hash, updated_by: write.p_updated_by, metadata: write.p_metadata });
      db.writes++;
      return Response.json([{ ...row, applied: true }]);
    }
    if (pathname.startsWith("/storage/v1/object/")) {
      if ((options.method || "GET") === "GET") return Response.json({}, { status: 404 });
      if (pathname.includes("football-platform-audit-log-v1")) {
        db.audits.push(...JSON.parse(JSON.parse(options.body).value).entries);
      }
      return Response.json({});
    }
    if (pathname.startsWith("/storage/v1/bucket/")) return Response.json({});
    return Response.json([]);
  };
  const call = async (user, body, keys = [hub, schedule, period], query = "", method = body ? "POST" : "GET") => {
    const req = { method, url: "/api/app-state?" + (query || "fresh=1&keys=" + keys.join(",")),
      query: Object.fromEntries(new URLSearchParams(query)),
      headers: { authorization: "Bearer " + user, "content-type": "application/json" },
      async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); } };
    const res = { setHeader() {}, end(payload) { this.data = JSON.parse(payload); } };
    await handler(req, res);
    return { status: res.statusCode, ...res.data };
  };
  const save = (user, workspaceAccess, revision = rows[0].revision) =>
    call(user, { key: hub, metadata: { revision }, value: JSON.stringify({ workspaceAccess }) });
  const saved = () => JSON.parse(rows[0].value).workspaceAccess;
  try { await run({ db, call, save, saved }); }
  finally { process.env = env; global.fetch = fetch; }
}

export { fixture, hub, schedule, period, admin, first, second, third, paused, forged, player, team, org };
