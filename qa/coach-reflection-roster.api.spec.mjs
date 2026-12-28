import { test, expect } from "@playwright/test";
import { reflectionRoster } from "../api/_lib/coach-reflection-roster.js";

const id = n => "81cfc286-4527-4b9f-95c7-" + String(n).padStart(12, "0");
const teamId = id(100), clubId = id(101), organizationId = id(102);
const stamp = "2026-12-22T23:00:00Z";

function fixture() {
  const actor = { id: id(1), role: "admin", appMetadataRole: "admin", status: "active", canPreviewWorkspaces: true };
  const team = { id: teamId, organizationId, clubId, status: "active" };
  const member = { teamId, clubId, organizationId, role: "admin", scope: "team", status: "active", relationship: "staff" };
  const platform = { ok: true, actor, scope: { memberships: [member], teams: [team] } };
  const members = [], profiles = [], players = [], reads = [];
  function add(n, name, role, membership = {}, profile = {}) {
    members.push({ id: id(200 + members.length), user_id: id(n), role, scope: "team", relationship: "staff",
      status: "active", team_id: teamId, organization_id: organizationId, club_id: clubId,
      created_at: stamp, updated_at: stamp, ...membership });
    if (name) profiles.push({ user_id: id(n), display_name: name, status: "active", ...profile });
  }
  const tables = { platform_memberships: members, platform_user_profiles: profiles, performance_player_accounts: players };
  const hub = { workspaceAccess: {} };
  const deps = {
    resolveTeam: () => ({ teamId, organizationId }),
    readRecord: key => ({ ok: true, entry: { key, organizationId: "global", value: JSON.stringify(hub) } }),
    readRows: (table, params) => {
      reads.push(table);
      expect(params.select).not.toContain("email");
      if (table === "platform_memberships") {
        expect(params).toMatchObject({ organization_id: "eq." + organizationId, status: "eq.active",
          relationship: "eq.staff", deleted_at: "is.null" });
        expect(params.or).toContain(teamId);
        expect(params.select).toContain("accepted_at");
        expect(params.select).toContain("created_at");
      }
      if (table === "platform_user_profiles") expect(params.select).toContain("title");
      return { ok: true, rows: tables[table].filter(row => !params.user_id || params.user_id.includes(row.user_id)) };
    },
  };
  const ctx = { actor, team, role: actor.role, platform, deps, zone: "America/New_York" };
  return { ctx, add, players, reads, hub };
}

test("the owner sees each current coach once, with the first qualifying appointment in local time", async () => {
  const { ctx, add, hub } = fixture();
  add(1, "Owner", "admin");
  add(2, "Alex", "coach", { accepted_at: "2027-01-02T03:30:00Z" });
  add(2, null, "coach", { scope: "club", team_id: null, accepted_at: "2027-01-05T15:00:00Z" });
  add(2, null, "admin", { created_at: "2026-01-01T15:00:00Z" });
  add(3, "Beth", "team-admin", {}, { title: "Goalkeeper Coach" });
  add(4, "Cam", "club-admin", { scope: "club", team_id: null }, { title: "Head Coach" });
  add(5, "Admin", "admin", {}, { title: "Director" });
  add(6, "Staff", "team-admin");
  add(7, "private@example.test", "coach", { created_at: null }, { first_name: "Dani" });
  add(8, "Other", "medical", {}, { title: "Coach" });
  expect(await reflectionRoster(ctx)).toEqual([
    { id: id(2), name: "Alex", since: "2027-01-01" },
    { id: id(3), name: "Beth", since: "2026-12-22" },
    { id: id(4), name: "Cam", since: "2026-12-22" },
    { id: id(7), name: "Dani", since: "" },
    { id: id(1), name: "Owner", since: "2026-12-22" },
  ]);
  hub.workspaceAccess.schedule = ["admin"];
  expect(await reflectionRoster(ctx)).toEqual([{ id: id(1), name: "Owner", since: "2026-12-22" }]);
});

test("foreign, inactive, deleted, non-staff and player accounts stay out of the roster", async () => {
  const { ctx, add, players } = fixture();
  add(2, "Other team", "coach", { team_id: id(96) });
  add(3, "Other club", "coach", { club_id: id(97), scope: "club", team_id: null });
  add(4, "Other organization", "coach", { organization_id: id(98) });
  add(5, "Paused", "coach", { status: "paused" });
  add(6, "Deleted", "coach", { deleted_at: stamp });
  add(7, "Inactive", "coach", {}, { status: "paused" });
  add(8, "External", "coach", { relationship: "external" });
  add(9, "Player", "coach");
  players.push({ user_id: id(9) });
  expect(await reflectionRoster(ctx)).toEqual([]);
});

test("a reader without owner rights, mismatched source or incomplete lookup cannot infer missing responses", async () => {
  const { ctx, reads, add } = fixture();
  add(2, "A", "coach");
  const other = { ...ctx.actor, canPreviewWorkspaces: false };
  await expect(reflectionRoster({ ...ctx, actor: other })).rejects.toThrow();
  await expect(reflectionRoster(ctx, { resolveTeam: () => ({ teamId: id(99), organizationId }) })).rejects.toThrow();
  await expect(reflectionRoster(ctx, { readRecord: () => ({ ok: false }) })).rejects.toThrow();
  expect(reads).toEqual([]);
  const readRows = (table, params) => table === "performance_player_accounts"
    ? { ok: false } : ctx.deps.readRows(table, params);
  await expect(reflectionRoster(ctx, { readRows })).rejects.toThrow("Staff directory unavailable.");
});
