import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createSquadRosterRenderer } from "../src/modules/squad/index.mjs";

const getOption = (options, key, fallback = options[0]) => options.find((option) => option.key === key) || fallback || options[0];

test("Squad roster renderer owns roster table, temporary section, and status markup", () => {
  const medicalSnapshotCalls = [];
  const squadPlayer = {
    id: "p1",
    name: "Mak Player",
    number: "8",
    position: "CM",
    primaryRole: "8",
    secondaryRoles: ["10"],
    squadStatus: "important",
    rosterType: "squad",
    status: "available",
    idp: { status: "active", primaryFocus: "Scanning" },
  };
  const temporaryPlayer = {
    id: "p2",
    name: "Guest Player",
    number: "22",
    position: "FW",
    primaryRole: "ST",
    secondaryRoles: [],
    squadStatus: "development",
    rosterType: "guest",
    temporaryGroup: "Academy Training Group",
    status: "injured",
    idp: { status: "none" },
  };
  const renderer = createSquadRosterRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    getAllPlayerProfiles: () => [squadPlayer, temporaryPlayer],
    getAllTemporaryPlayerProfiles: () => [temporaryPlayer],
    getPlayerProfileDisplayAgeValue: () => "24",
    getPlayerProfileEffectiveStatusFromSnapshot: (player) => player.status,
    getPlayerProfileIdpFollowUpLabel: () => "Review in 7d",
    getPlayerProfileMedicalSnapshot: (playerId, dateValue, options) => {
      medicalSnapshotCalls.push({ playerId, dateValue, options });
      return {
        returnLabel: playerId === "p2" ? "10 Jun" : "",
        trainingAvailability: options?.includeTrainingAvailability === false
          ? null
          : {
              season: { average: 82, count: 12 },
              range: options?.availabilityRange ? { average: 90, count: 5 } : undefined,
            },
      };
    },
    getPlayerProfileOption: getOption,
    getPlayerProfileRosterLabel: (player) =>
      player.rosterType === "guest" ? `Guest / ${player.temporaryGroup || "Training guest"}` : "Squad",
    getPlayerProfileRosterSummary: (players) => ({
      squadCount: players.filter((player) => player.rosterType === "squad").length,
      temporaryCount: players.filter((player) => player.rosterType !== "squad").length,
    }),
    getPlayerProfileRosterTypeOption: (value) => ({ key: value || "squad", shortLabel: value === "guest" ? "Guest" : "Squad" }),
    getPlayerProfileTemporaryWindowLabel: () => "1 Jun - 7 Jun",
    getSelectedPlayerId: () => "p1",
    getTemporarySectionCollapsed: () => false,
    isTemporaryPlayerProfile: (player) => player.rosterType !== "squad",
    playerProfileCountsInSquad: (player) => player.rosterType === "squad",
    playerProfileIdpStatusOptions: [
      { key: "none", label: "None" },
      { key: "active", label: "Active" },
    ],
    playerProfileStatusOptions: [
      { key: "available", label: "Available", tone: "available" },
      { key: "injured", label: "Injured", tone: "injured" },
    ],
    playerProfileSquadStatusOptions: [{ key: "important", label: "Important" }],
    renderPlayerProfileAvatar: (player, className) => `<span class="${className}">${player.name[0]}</span>`,
  });

  const markup = renderer.renderRosterSections([squadPlayer, temporaryPlayer], {
    medicalStateReady: true,
  });

  expect(markup).toContain("squad-roster-section");
  expect(markup).not.toContain("Squad List");
  expect(markup).toMatch(/data-squad-roster-section="squad">\s*<div class="squad-table-wrap">/);
  expect(markup).toContain('data-player-profile-select="p1"');
  expect(markup).toContain('class="squad-table-player" data-label="Player"');
  expect(markup.match(/class="squad-table-availability" data-label="Availability"/g)).toHaveLength(2);
  expect(markup).toContain("is-selected");
  expect(markup).toContain("Mak Player");
  expect(markup).not.toContain("<th>Squad</th>");
  expect(markup).not.toContain("<th>Planning</th>");
  expect(markup).toContain("<th>Status</th>");
  expect(markup).toContain("<th>IDP</th>");
  const headerRows = markup.match(/<thead>[\s\S]*?<\/thead>/g) || [];
  expect(headerRows).toHaveLength(2);
  for (const header of headerRows) {
    expect(header.match(/<th(?:\s|>)/g)).toHaveLength(6);
  }
  expect(headerRows[0]).toContain('aria-label="Availability"');
  expect(headerRows[0]).toContain("data-squad-availability-trigger");
  expect(headerRows[0]).toContain('popovertarget="squadAvailabilityPeriod"');
  expect(headerRows[1]).toMatch(/<th[^>]*>Availability<\/th>/);
  expect(markup.match(/data-squad-availability-trigger/g)).toHaveLength(1);
  expect(markup).not.toContain("<th>Profile</th>");
  expect(markup).not.toContain("% complete");
  expect(markup).toContain("82%");
  expect(markup).toContain("12 trainings");
  expect(markup).not.toContain("90%");
  expect(markup).not.toContain("squad-planning-cell");
  expect(markup).not.toContain(">Important<");
  expect(markup).toContain("Training guests");
  expect(markup).toContain("Guest Player");
  expect(markup).toContain("Guest / Academy Training Group");
  expect(markup).toContain("1 Jun - 7 Jun");
  expect(markup).not.toContain("Squad player");
  expect(medicalSnapshotCalls).toEqual([
    {
      playerId: "p1",
      dateValue: undefined,
      options: { medicalStateReady: true, includeTrainingAvailability: true, snapshotContext: undefined },
    },
    {
      playerId: "p2",
      dateValue: undefined,
      options: { medicalStateReady: true, includeTrainingAvailability: true, snapshotContext: undefined },
    },
  ]);
  expect(renderer.renderStatusChip("injured", { returnLabel: "10 Jun" })).toContain("10 Jun");

  medicalSnapshotCalls.length = 0;
  const pendingContext = { latestManualLogByPlayerId: new Map() };
  const pendingMarkup = renderer.renderRosterSections([squadPlayer, temporaryPlayer], {
    medicalStateReady: true,
    includeTrainingAvailability: false,
    medicalSnapshotContext: pendingContext,
  });
  expect(pendingMarkup.match(/aria-busy="true"/g)).toHaveLength(2);
  expect(pendingMarkup).toContain("Loading availability");
  expect(medicalSnapshotCalls[0]?.options).toEqual({
    medicalStateReady: true,
    includeTrainingAvailability: false,
    snapshotContext: pendingContext,
  });

  medicalSnapshotCalls.length = 0;
  const availabilityRange = { startDate: "2026-06-01", endDate: "2026-06-07" };
  const rangeMarkup = renderer.renderRosterSections([squadPlayer, temporaryPlayer], {
    medicalStateReady: true,
    availabilityRange,
  });
  expect(rangeMarkup.match(/title="90% - 5 trainings"/g)).toHaveLength(2);
  expect(rangeMarkup).not.toContain("82%");
  expect(medicalSnapshotCalls.map(({ options }) => options.availabilityRange)).toEqual([
    availabilityRange, availabilityRange,
  ]);

  medicalSnapshotCalls.length = 0;
  const hydratedSnapshot = {
    returnLabel: "",
    trainingAvailability: {
      season: { average: 88, count: 10 },
      range: { average: 96, count: 3 },
    },
  };
  const hydratedMarkup = renderer.renderRosterSections([squadPlayer, temporaryPlayer], {
    medicalStateReady: true,
    medicalSnapshotsByPlayerId: new Map([
      ["p1", hydratedSnapshot],
      ["p2", hydratedSnapshot],
    ]),
  });
  expect(hydratedMarkup).toContain("88%");
  expect(hydratedMarkup).not.toContain("96%");
  expect(medicalSnapshotCalls).toEqual([]);
});

test("Squad availability separates missing data, recorded zero and pending calculations", () => {
  const { renderAvailabilityCell } = createSquadRosterRenderer();
  const missing = renderAvailabilityCell({ average: null, count: 0 });
  expect(missing).toContain('is-empty" title="No training data"');
  expect(missing).toContain('<small>No training data</small>');
  expect(missing).not.toContain('<strong>0%</strong>');
  expect(missing).not.toContain('squad-availability-track');

  const zero = renderAvailabilityCell({ average: 0, count: 1 });
  expect(zero).toContain('is-low" title="0% - 1 training"');
  expect(zero).toContain('<strong>0%</strong>');
  expect(zero).toContain('<small>1 training</small>');
  expect(zero).toContain('squad-availability-track');

  const loading = renderAvailabilityCell(undefined, "Loading availability", { pending: true });
  expect(loading).toContain('title="Loading availability" aria-busy="true"');
  expect(loading).toContain('<small>Loading availability</small>');
});

test("Squad roster stylesheet turns narrow tables into labelled player cards", () => {
  const stylesheet = readFileSync(new URL("../squad-roster-table.css", import.meta.url), "utf8");

  expect(stylesheet).toContain("@media (max-width: 820px)");
  expect(stylesheet).toContain("grid-template-areas:");
  expect(stylesheet).toContain("content: attr(data-label)");
  expect(stylesheet).toContain("height: 100dvh");
  expect(stylesheet).toContain('"player player player age"');
  expect(stylesheet).toContain('grid-template-areas: "value track" "detail detail";');
});

test("Squad roster renderer defaults training guests to hidden", () => {
  const squadPlayer = {
    id: "p1",
    name: "Mak Player",
    position: "CM",
    primaryRole: "8",
    secondaryRoles: [],
    rosterType: "squad",
    status: "available",
    idp: { status: "active" },
  };
  const temporaryPlayer = {
    id: "p2",
    name: "Guest Player",
    position: "FW",
    primaryRole: "ST",
    secondaryRoles: [],
    rosterType: "guest",
    status: "available",
    idp: { status: "none" },
  };
  const renderer = createSquadRosterRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    getAllPlayerProfiles: () => [squadPlayer, temporaryPlayer],
    getAllTemporaryPlayerProfiles: () => [temporaryPlayer],
    getPlayerProfileDisplayAgeValue: () => "24",
    getPlayerProfileEffectiveStatusFromSnapshot: (player) => player.status,
    getPlayerProfileIdpFollowUpLabel: () => "Review in 7d",
    getPlayerProfileMedicalSnapshot: () => ({ returnLabel: "", trainingAvailability: {} }),
    getPlayerProfileOption: getOption,
    getPlayerProfileRosterLabel: (player) => (player.rosterType === "guest" ? "Training guest" : "Squad"),
    getPlayerProfileRosterSummary: (players) => ({
      squadCount: players.filter((player) => player.rosterType === "squad").length,
      temporaryCount: players.filter((player) => player.rosterType !== "squad").length,
    }),
    getPlayerProfileRosterTypeOption: (value) => ({ key: value || "squad", shortLabel: value === "guest" ? "Guest" : "Squad" }),
    getPlayerProfileTemporaryWindowLabel: () => "1 Jun - 7 Jun",
    getSelectedPlayerId: () => "p1",
    isTemporaryPlayerProfile: (player) => player.rosterType !== "squad",
    playerProfileCountsInSquad: (player) => player.rosterType === "squad",
    playerProfileIdpStatusOptions: [
      { key: "none", label: "None" },
      { key: "active", label: "Active" },
    ],
    playerProfileStatusOptions: [{ key: "available", label: "Available", tone: "available" }],
    renderPlayerProfileAvatar: (player, className) => `<span class="${className}">${player.name[0]}</span>`,
  });

  const markup = renderer.renderRosterSections([squadPlayer, temporaryPlayer], {
  });

  expect(markup).toContain("Training guests");
  expect(markup).toContain('data-squad-roster-section="temporary"');
  expect(markup).toContain('aria-expanded="false"');
  expect(markup).toContain("Show 1");
  expect(markup).not.toContain("Guest Player");
  expect(renderer.renderRosterSections([squadPlayer])).not.toContain("Training guests");
  const guestsOnlyMarkup = renderer.renderRosterSections([temporaryPlayer]);
  expect(guestsOnlyMarkup).toContain("Show 1");
  expect(guestsOnlyMarkup).toContain("data-squad-availability-trigger");
  expect(guestsOnlyMarkup).not.toContain("<thead>");
  const emptyMarkup = renderer.renderRosterSections([]);
  expect(emptyMarkup).toContain("No players found. Adjust the search or filters.");
  expect(emptyMarkup).toMatch(/<thead>[\s\S]*data-squad-availability-trigger[\s\S]*<\/thead>/);
  expect(emptyMarkup).not.toContain("squad-roster-section-head");
});
