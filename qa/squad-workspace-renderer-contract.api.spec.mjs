import { expect, test } from "@playwright/test";
import { createSquadWorkspaceRenderer } from "../src/modules/squad/index.mjs";

const renderer = createSquadWorkspaceRenderer({
  escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
});

test("Squad workspace renderer owns message and pending import markup", () => {
  const messageMarkup = renderer.renderMessage({
    status: "warning",
    lines: ["Review import"],
    items: ["Row 1: duplicate"],
  });
  const importMarkup = renderer.renderPendingImport(
    { sourceRows: 2, canApply: true },
    { status: "success", lines: ["2 rows evaluated"], items: ["Row 1: CREATE"] },
    true
  );

  expect(messageMarkup).toContain("is-warning");
  expect(messageMarkup).toContain("Row 1: duplicate");
  expect(importMarkup).toContain("Import preview");
  expect(importMarkup).toContain("Source rows: 2");
  expect(importMarkup).toContain("Apply previewed import");
  expect(importMarkup).not.toContain("disabled");
});

test("Squad workspace renderer owns squad shell and filter controls", () => {
  const markup = renderer.renderWorkspace({
    canEdit: false,
    messageMarkup: '<div data-message></div>',
    newPlayerModalMarkup: '<section data-new-player></section>',
    pendingImportMarkup: '<section data-import></section>',
    playerModalMarkup: '<section data-player-modal></section>',
    roleGroupFilter: "midfield",
    roleGroupOptionsMarkup: '<option value="midfield" selected>Midfield</option>',
    rosterSectionsMarkup: '<table data-roster></table>',
    searchQuery: "Mak",
    teamLogoMarkup: '<span data-logo></span>',
    teamName: "North Carolina Courage",
  });

  expect(markup).toContain("Squad Room");
  expect(markup).toContain("North Carolina Courage");
  expect(markup).toContain('value="Mak"');
  expect(markup).toContain("data-player-profile-new-open");
  expect(markup).toContain("disabled");
  expect(markup).toContain("data-roster");
  expect(markup).toContain('data-player-profile-role-group-filter aria-label="Filter by role group"');
  expect(markup).toContain('<option value="midfield" selected>Midfield</option>');
  expect(markup).not.toContain('data-player-profile-roster-filter');
  expect(markup).not.toContain('data-player-profile-status-filter');
  expect(markup).not.toContain("data-player-profile-archive-view");
  expect(markup).not.toContain("data-player-profile-archive-season");
  expect(markup).toContain("data-player-modal");
  expect(markup).not.toContain("Birthday Calendar");
});

test("Squad archive season control shows the selected team season and loading recovery", () => {
  const seasons = [
    { id: "spring", label: "Spring & Cup", startsOn: "2025-11-01", endsOn: "2026-05-31" },
    { id: "autumn", label: "Autumn <Trials>", startsOn: "2026-07-01", endsOn: "2026-12-31" },
  ];
  const markup = renderer.renderWorkspace({
    archivedView: true,
    archiveSeasons: { status: "ready", seasons, selectedId: "autumn" },
  });

  expect(markup).toContain('aria-label="Filter by season"');
  expect(markup).toContain('<option value="">All seasons</option>');
  expect(markup).toContain('<option value="autumn" title="2026-07-01 – 2026-12-31" selected>Autumn &lt;Trials&gt;</option>');
  expect(markup).toContain('aria-label="Filter by role group"');
  expect(markup).toContain('aria-label="Search archived players"');
  expect(markup).not.toContain("data-player-profile-archive-view");
  expect(renderer.renderArchiveSeasonControls({ status: "ready", seasons, selectedId: "removed" }))
    .toContain('<option value="" selected>All seasons</option>');
  expect(renderer.renderArchiveSeasonControls({ status: "loading" })).toContain('aria-busy="true"');
  expect(renderer.renderArchiveSeasonControls({ status: "ready" })).toContain("No team seasons");
  expect(renderer.renderArchiveSeasonControls({ status: "error" })).toContain("data-player-profile-archive-season-retry");
});
