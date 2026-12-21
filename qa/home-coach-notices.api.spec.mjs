import { expect, test } from "@playwright/test";
import coach from "../api/_lib/home-coach-notices.js";
import participation from "../api/_lib/home-coach-participation.js";

const actor = { id: "4765b949-4f59-4303-9d91-1515353b0104", role: "coach", status: "active" };
const team = { organizationId: "4765b949-4f59-4303-9d91-1515353b0105", id: "4765b949-4f59-4303-9d91-1515353b0106", status: "active" };
const member = { scope: "team", relationship: "staff", role: actor.role, status: "active", teamId: team.id, organizationId: team.organizationId };
const platform = { ok: true, actor, scope: { memberships: [member], teams: [team] } };
const input = { actor, platform, team, role: actor.role, date: "2027-01-21", now: Date.parse("2027-01-21T18:35:00Z") };
const scope = { actor, teamId: team.id, organizationId: team.organizationId };
const profile = player_id => ({
  player_id, primary_owner_id: actor.id,
  idp_focuses: [{ player_id, status: "Active", review_date: input.date }],
});

function dependencies(items) {
  return {
    resolveTeam: async () => scope,
    readProfiles: async () => ({ ok: true, payload: items }),
    readRoster: async () => items.map(row => ({ id: row.player_id })),
    rpc: async () => false, participation: async () => null,
  };
}

test("Home shows grouped unread feedback and due reviews only for the active player's assigned coach", async () => {
  const first = profile("one");
  first.idp_focuses.push({ ...first.idp_focuses[0], status: "Reviewed", review_date: "2027-01-10" });
  const next = profile("two");
  next.idp_focuses[0].review_date = "2027-01-22";
  const old = profile("three");
  old.idp_focuses[0].status = "Completed";
  const rows = [first, next, old, profile("inactive"), profile("missing"), { ...profile("other"), primary_owner_id: team.id }];
  const calls = [];
  const deps = {
    ...dependencies(rows),
    readProfiles: async (table, params) => {
      expect(table).toBe("idp_profiles");
      expect(params.get("primary_owner_id")).toBe("ilike." + actor.id);
      expect(params.get("select")).not.toMatch(/message|name|metadata|notes/);
      expect(params.get("idp_focuses.deleted_at")).toBe("is.null");
      return { ok: true, payload: rows };
    },
    readRoster: async () => ["one","two","three","other","inactive"].map(id => ({
      id, idp: { status: id === "inactive" ? "none" : "active" },
    })),
    rpc: async (name, fields) => {
      expect(name).toBe("staff_player_idp_feedback_has_unread");
      expect(fields).toEqual({ p_actor_id: actor.id, p_team_id: team.id, p_organization_id: team.organizationId,
        p_player_id: expect.any(String), p_seen_ids: null });
      calls.push(fields.p_player_id);
      return fields.p_player_id !== "three";
    },
  };
  expect(await coach.coachNotices(input, deps)).toEqual([
    { kind: "reflections", count: 2 }, { kind: "idp-reviews", count: 1 },
  ]);
  expect(calls.sort()).toEqual(["one", "three", "two"]);
  expect(await coach.coachNotices(input, { ...deps, rpc: async () => false })).toEqual([{ kind: "idp-reviews", count: 1 }]);
});

test("Home rejects mismatched or inactive coaching contexts before reading any sources", async () => {
  let reads = 0;
  const deps = { ...dependencies([]), readProfiles: async () => { reads++; }, participation: async () => { reads++; } };
  for (const change of [
    { actor: { ...actor, playerOnly: true } }, { actor: { ...actor, role: "medical" } },
    { team: { ...team, id: actor.id } }, { role: "performance" },
    { platform: { ...platform, actor: { ...actor, profile: { status: "active", primaryTeamId: team.organizationId } } } },
    { platform: { ...platform, scope: { memberships: [{ ...member, relationship: "player" }] } } },
    { actor: { ...actor, status: "suspended" } },
  ]) expect(await coach.coachNotices({ ...input, ...change }, deps)).toEqual([]);
  expect(await coach.coachNotices(input, { ...deps, resolveTeam: async () => ({ ...scope, teamId: actor.id }) })).toEqual([]);
  expect(reads).toBe(0);
});

test("Home preserves verified changes when a player source fails and never trusts partial unread results", async () => {
  const deps = { ...dependencies([profile("one")]), rpc: async () => ({ unknown: true }) };
  await expect(coach.coachNotices(input, deps)).rejects.toThrow("Coach notifications unavailable");
  const change = { kind: "availability", count: 1 };
  expect(await coach.coachNotices(input, { ...deps, participation: async () => change })).toEqual([change]);
});

test("Squad and Performance share only today's approved, active, deduplicated participation updates", async () => {
  const row = { player_id: actor.id, updated_at: "2027-01-21T17:32:00Z", share_with_coach: true };
  const readRows = async (table, params) => {
    expect(params.organization_id).toBe("eq." + team.organizationId);
    expect(params.team_id).toBe("eq." + team.id);
    if (table === "squad_roster_memberships") return { ok: true, rows: [{ player_id: actor.id }] };
    expect(["medical_coach_availability", "medical_coach_availability_plans"]).toContain(table);
    expect(params.share_with_coach).toBe("eq.true");
    expect(params.updated_at).toBe("gte.2027-01-21T05:00:00.000Z");
    expect(params.select).toBe("player_id,updated_at,share_with_coach");
    return { ok: true, rows: [row, { ...row, player_id: team.id }, { ...row, updated_at: "2027-01-21T04:00:00Z" },
      { ...row, share_with_coach: false, updated_at: "2027-01-21T18:00:00Z" }] };
  };
  for (const role of ["coach", "performance"]) {
    expect(await participation.participationNotice({ ...input, role }, { readRows })).toEqual({
      kind: role === "coach" ? "availability" : "participation", count: 1,
      date: input.date, time: "12:32", revision: String(Date.parse(row.updated_at)),
    });
  }
  expect(await participation.participationNotice({ ...input, role: "guest" }, { readRows })).toBeNull();
});
