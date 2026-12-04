import { expect, test } from "@playwright/test";
import {
  renderWorkspaceTopCardIdentity,
  resolveWorkspaceClubIdentity,
} from "../src/modules/platform/workspace-top-card.mjs";

const club = { id: "riverside", name: "Riverside FC" };
const team = { id: "first-team", clubId: club.id, name: "First team" };
const getLogoUrl = (record) => record.logoUrl || (record === club ? "/club.svg" : "");
const identityScope = { user: { teamId: team.id, clubId: club.id }, structure: { clubs: [club] }, getLogoUrl };

test("workspace top cards use the active club and retain a configured team crest", () => {
  expect(resolveWorkspaceClubIdentity({ ...identityScope, team })).toMatchObject({
    name: "Riverside FC",
    logoUrl: "/club.svg",
  });
  expect(resolveWorkspaceClubIdentity({ ...identityScope, team: { ...team, logoUrl: "/custom.svg" } }))
    .toMatchObject({ name: "Riverside FC", logoUrl: "/custom.svg" });
});

test("workspace top cards fall back when the active team conflicts with the signed-in account", () => {
  expect(resolveWorkspaceClubIdentity({ ...identityScope, team: { ...team, id: "another-team" } })).toBeNull();
  expect(resolveWorkspaceClubIdentity({ ...identityScope, team: { ...team, clubId: "another-club" } })).toBeNull();
  expect(resolveWorkspaceClubIdentity({ ...identityScope, user: null, team })).toBeNull();
  const markup = renderWorkspaceTopCardIdentity({ title: "Schedule" });
  expect(markup).toContain("Football Science");
  expect(markup).toContain("<strong>FS</strong>");
  expect(markup).not.toContain("<img");
});

test("workspace top cards recognize the default club's account and structure IDs", () => {
  const defaultClub = { id: "club-north-carolina-courage", name: "North Carolina Courage" };
  const defaultTeam = { id: "team-north-carolina-courage", clubId: defaultClub.id };
  expect(resolveWorkspaceClubIdentity({
    user: { teamId: "team-ncc-first", clubId: "club-ncc" },
    structure: { clubs: [defaultClub] },
    team: defaultTeam,
  })).toMatchObject({ name: defaultClub.name });
});

test("workspace top cards escape club metadata and heading text", () => {
  const markup = renderWorkspaceTopCardIdentity({
    title: "Access & Users",
    identity: { name: "<Riverside>", logoUrl: '/crest?x="test"', initials: "<RF>" },
  });
  expect(markup).toContain("Access &amp; Users");
  expect(markup).toContain("&lt;Riverside&gt;");
  expect(markup).toContain('src="/crest?x=&quot;test&quot;"');
  expect(markup).toContain("<strong hidden>&lt;RF&gt;</strong>");
});
