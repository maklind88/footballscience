import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const handler = require("../api/app-state.js");
const { rateLimitBuckets } = require("../api/_lib/platform-security.js");

const medical = "football-medical-team-v1", profiles = "football-player-profiles-v1", hub = "football-workspace-hub-v3";
const date = "2028-02-29", schema = "availability-v1";
const query = `keys=${medical}&homeMedical=${schema}&homeDate=${date}&fresh=1`;
const archivedAt = "2028-01-01T00:00:00Z";
const source = {
  [hub]: {},
  [profiles]: {
    players: [{ id: "linked", name: "Synthetic" }, { id: "ambiguous", name: "A" }, { id: "ambiguous", name: "B" }],
    archivedPlayers: [{ id: "old", medicalPlayerId: "former" }],
  },
  [medical]: {
    players: ["one", "two", "three", "former"].map(id => ({ id, name: "Private" })),
    records: [
      { date, playerId: "one", status: "full", comment: "Private note" },
      { date, playerId: "two", status: "monitor", shareWithCoach: true, coachNote: "Restricted" },
      { date, playerId: "three", participation: 25 },
      { date, playerId: "linked", status: "modified" },
      { date, playerId: "linked", status: "full" },
      { date, playerId: "former", status: "rehab" },
      { date, playerId: "ambiguous", status: "rehab" },
      { date, playerId: "unknown", status: "rehab" },
      { date, playerId: "one", status: "rehab", archivedAt },
      { date, playerId: "two", status: "rehab", deletedAt: archivedAt },
      { date: "2028-03-01", playerId: "one", status: "full" },
    ],
    injuryPlans: [{ injuryType: "Sensitive" }],
  },
};
const expected = details => ({ ok: true, entries: {}, metadata: {}, absentKeys: [], deniedKeys: [], homeMedical: { schema, ...details } });
const env = ["APP_STATE_DATABASE_MODE", "SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SECRET_KEY", "SUPABASE_ANON_KEY", "SUPABASE_PUBLISHABLE_KEY"];

async function read({ role = "coach", params = query, state = source, storage = false, status = 200, failure = false } = {}) {
  const previous = Object.fromEntries(env.map(key => [key, process.env[key]]));
  const original = global.fetch, writes = [], database = [], objects = [];
  env.forEach(key => delete process.env[key]);
  Object.assign(process.env, { APP_STATE_DATABASE_MODE: storage ? "off" : "database", SUPABASE_URL: "https://example.supabase.co",
    SUPABASE_SERVICE_ROLE_KEY: "synthetic-service", SUPABASE_ANON_KEY: "synthetic-anon" });
  rateLimitBuckets.clear();
  global.fetch = async (url, options = {}) => {
    const u = new URL(url);
    if ((options.method || "GET") !== "GET") writes.push(u.pathname);
    if (u.pathname === "/auth/v1/user") return Response.json({ id: `home-${role}`, app_metadata: { role, status: "active" } });
    if (u.pathname === "/rest/v1/performance_player_accounts") return Response.json([]);
    if (u.pathname === "/rest/v1/platform_app_state_records") {
      database.push(u.searchParams.get("state_key"));
      if (failure) return Response.json({ message: "Private database details" }, { status: 502 });
      return Response.json(Object.entries(state).map(([key, value]) => ({
        organization_id: "global", state_key: key, revision: 12, value: JSON.stringify(value), removed: false,
      })));
    }
    if (u.pathname.startsWith("/storage/v1/object/")) {
      const key = u.pathname.split("/").at(-1).replace(/\.json$/, "");
      objects.push(key);
      return source[key] ? Response.json({ key, value: JSON.stringify(source[key]) }) : new Response("{}", { status: 404 });
    }
    throw new Error(`Unmocked request ${u.pathname}`);
  };
  try {
    const res = { statusCode: 200, setHeader() {}, end(body) { this.body = JSON.parse(body); } };
    await handler({ method: "GET", url: "/api/app-state?" + params, headers: { authorization: `Bearer home-${role}` } }, res);
    expect(res.statusCode).toBe(status);
    expect(writes).toEqual([]);
    expect(database).toEqual(storage || status === 400 ? [] : [`in.(${medical},${profiles},${hub})`]);
    expect(objects).toEqual(storage ? [medical, profiles, hub] : []);
    return res.body;
  } finally {
    global.fetch = original;
    env.forEach(key => previous[key] === undefined ? delete process.env[key] : process.env[key] = previous[key]);
  }
}

for (const role of ["admin", "medical", "performance", "coach"]) {
  test(`Home returns only permitted day counts for ${role}`, async () => {
    // Home counts records, including two linked to one player. Coach-safe reads
    // omit the two archived records, while Squad archives are hidden for all roles.
    const counts = role === "coach" ? { logged: 5, limited: 2 } : { logged: 7, limited: 4 };
    expect(await read({ role })).toEqual(expected({ date, ...counts }));
  });
}

test("Legacy Storage remains read-only and uses the same availability projection", async () => {
  expect(await read({ storage: true })).toEqual(expected({ date, logged: 5, limited: 2 }));
});

test("Legacy default roster and explicit empty rosters keep their different membership rules", async () => {
  const { defaultMedicalPlayers } = await import("../src/modules/medical/medical-default-roster.mjs");
  const legacy = { players: [], records: [{ date, playerId: defaultMedicalPlayers[0].id, status: "full" }] };
  expect(await read({ state: { ...source, [medical]: legacy } })).toEqual(expected({ date, logged: 1, limited: 0 }));
  expect(await read({ state: { ...source, [medical]: { ...legacy, rosterVersion: "v1" } } }))
    .toEqual(expected({ date, logged: 0, limited: 0 }));
});

test("Denied, missing and invalid Medical never appear as successful zeroes or trigger backup repair", async () => {
  const unavailable = expected({ unavailable: true });
  expect(await read({ role: "guest" })).toEqual(unavailable);
  expect(await read({ state: { [hub]: {} } })).toEqual(unavailable);
  expect(await read({ state: { ...source, [medical]: {} } })).toEqual(unavailable);
  expect(await read({ params: query.replace(date, "2028-03-02") })).toEqual(expected({ date: "2028-03-02", logged: 0, limited: 0 }));
  expect(await read({ status: 503, failure: true })).toEqual({ ok: false, reason: "Home availability unavailable." });
});

test("Invalid or mixed opt-ins cannot fall through to a full state read", async () => {
  for (const params of [query.replace(date, "2027-02-29"), query.replace(date, ""), query.replace(schema, "unknown"),
    query.replace(`keys=${medical}&`, ""), query.replace(medical, profiles), query.replace(medical, medical + "," + profiles),
    query + "&keys=" + medical, query + "&homeDate=" + date, query + "&homeMedical=" + schema]) {
    expect((await read({ params, status: 400 })).ok).toBe(false);
  }
});
