import { expect, test } from "@playwright/test";
import { createSquadProfileSelectedRenderer, createSquadProfileSupportRenderer, playerProfileTabOptions }
  from "../src/modules/squad/index.mjs";
import { createPlayerProfileHelpers } from "../src/modules/squad/player-profile-helpers.mjs";

const optionSet = (options, selectedKey = "") =>
  options.map((option) => `<option value="${option.key}" ${option.key === selectedKey ? "selected" : ""}>${option.label}</option>`).join("");

test("Squad selected profile renderer owns selected workbench and modal markup", () => {
  const player = {
    id: "p1",
    name: "Mak Player",
    number: "8",
    position: "CM",
    status: "available",
    rosterType: "squad",
    primaryRole: "8",
    secondaryRoles: ["10"],
    preferredSide: "center",
    roleGroup: "midfielder",
    squadStatus: "important",
    careerPhase: "prime",
    attributeRatings: { tactical: 4 },
    idp: { status: "active", primaryFocus: "Scanning", strengths: "Vision", focusAreas: "Tempo", nextAction: "Review clips", reviewDate: "2026-06-10" },
    futureData: { performanceNotes: "Strong", scoutingNotes: "Watch", analysisNotes: "Good" },
    coachNotes: "Ready",
  };
  let activeTabKey = "overview";
  const { renderTabs } = createSquadProfileSupportRenderer({
    getActiveTab: () => activeTabKey,
    playerProfileTabOptions,
  });
  const renderer = createSquadProfileSelectedRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    canEditPlayerProfiles: () => true,
    getActiveTab: () => activeTabKey,
    getPlayerProfileDisplayBirthDateValue: () => "2000-01-01",
    getPlayerProfileEffectiveStatusFromSnapshot: () => "available",
    getPlayerProfileMedicalSnapshot: () => ({ returnLabel: "" }),
    getPlayerProfileOption: (options, key) => options.find((option) => option.key === key) || options[0],
    isCurrentPlatformUserAdmin: () => true,
    isProfileModalOpen: () => true,
    normalizePlayerProfileTab: createPlayerProfileHelpers().normalizePlayerProfileTab,
    playerProfileCareerPhaseOptions: [{ key: "prime", label: "Prime" }],
    playerProfileIdpStatusOptions: [{ key: "active", label: "Active" }],
    playerProfilePreferredSideOptions: [{ key: "center", label: "Center" }],
    playerProfileRoleGroupOptions: [{ key: "midfielder", label: "Midfielder" }],
    playerProfileRosterTypeOptions: [{ key: "squad", label: "Squad" }],
    playerProfileSquadStatusOptions: [{ key: "important", label: "Important" }],
    playerProfileStatusOptions: [{ key: "available", label: "Available" }],
    playerProfileTabOptions,
    playerProfileCountsInSquad: () => true,
    renderPlayerProfileAvatarUpload: () => '<span class="avatar-upload"></span>',
    renderPlayerProfileFuturePanel: () => "",
    renderPlayerProfileHistoryPanel: () => "",
    renderPlayerProfileMedicalPanel: () => "",
    renderPlayerProfileOptionSet: optionSet,
    renderPlayerProfileRoleOptions: () => '<option value="8" selected>8</option>',
    renderPlayerProfileScoutingSpider: () => "<article>Performance Radar</article>",
    renderPlayerProfileSecondaryRoleChoices: () => '<label class="squad-secondary-role-option"><input type="checkbox" name="secondaryRoles" value="10" checked /><span>10</span></label>',
    renderPlayerProfileStatusChip: () => '<span class="squad-status-pill">Available</span>',
    renderPlayerProfileTabs: renderTabs,
  });

  const panelMarkup = renderer.renderSelectedPanel(player);
  expect(panelMarkup).toContain("squad-player-workbench");
  expect(panelMarkup).toContain('id="playerProfileEditForm"');
  expect(panelMarkup).toContain('name="playerId"');
  expect(panelMarkup).toContain("Profile settings");
  expect(panelMarkup.match(/<section class="squad-overview-group(?: [^"]*)?"/g)).toHaveLength(3);
  expect(panelMarkup).toContain("Player details");
  expect(panelMarkup).toContain("Position &amp; roles");
  expect(panelMarkup).toContain("Roster &amp; availability");
  expect(panelMarkup).toContain('name="name" value="Mak Player"');
  expect(panelMarkup).toContain('name="number" value="8"');
  expect(panelMarkup).toContain('name="birthDate" type="date" value="2000-01-01"');
  expect(panelMarkup).toContain('name="position" value="CM"');
  expect(panelMarkup).not.toContain("Role Suitability");
  expect(panelMarkup).not.toContain("Player Development System");
  expect(panelMarkup).not.toContain("Open Player Development");
  expect(panelMarkup).toMatch(/<label class="squad-tab-field-overview">\s*<span(?: [^>]*)?>\s*Primary role\s*<\/span>/);
  expect(panelMarkup).toContain('class="squad-role-select" name="primaryRole"');
  expect(panelMarkup).not.toContain('<label class="squad-tab-field-roles">\n              <span>Primary role</span>');
  expect(panelMarkup).toMatch(/<fieldset class="squad-tab-field-overview squad-secondary-role-field">\s*<legend>\s*Secondary roles\s*<\/legend>/);
  expect(panelMarkup).toContain('class="squad-secondary-role-picker"');
  expect(panelMarkup).toContain('type="checkbox" name="secondaryRoles" value="10" checked');
  expect(panelMarkup).not.toContain('class="squad-role-select squad-role-select-scroll"');
  expect(panelMarkup).not.toContain('<label class="squad-tab-field-roles">\n              <span>Secondary roles</span>');
  expect(panelMarkup).toMatch(/<label class="squad-tab-field-overview">\s*<span(?: [^>]*)?>\s*Role group\s*<\/span>/);
  expect(panelMarkup).not.toContain('<label class="squad-tab-field-roles">\n              <span>Role group</span>');
  expect(panelMarkup).toMatch(/<label class="squad-tab-field-overview">\s*<span(?: [^>]*)?>\s*Preferred side\s*<\/span>/);
  expect(panelMarkup).not.toContain('<label class="squad-tab-field-roles">\n              <span>Preferred side</span>');
  expect(panelMarkup).not.toContain("Individual Development Plan");
  expect(panelMarkup).not.toContain('name="idpPrimaryFocus"');
  expect(panelMarkup).toContain('name="idpStatus"');
  expect(panelMarkup).not.toContain('name="idpFocusAreas"');
  expect(panelMarkup).not.toContain('name="idpNextAction"');
  expect(panelMarkup).not.toContain('name="idpReviewDate"');
  expect(panelMarkup).not.toContain("Profile ratings");
  expect(panelMarkup).not.toContain("squad-rating-grid");
  expect(panelMarkup).not.toContain('name="rating.tactical"');
  expect(panelMarkup).not.toContain('data-player-profile-remove="p1"');
  expect(panelMarkup).not.toContain('name="squadStatus"');
  expect(panelMarkup).not.toContain("Squad status");
  expect(panelMarkup).not.toContain('name="careerPhase"');
  expect(panelMarkup).not.toContain("Career phase");
  expect(panelMarkup).not.toContain("Performance Radar");
  const modalMarkup = renderer.renderModal(player);
  expect(modalMarkup).toContain("data-player-profile-modal-overlay");
  expect(modalMarkup).toContain("Mak Player player profile");

  activeTabKey = "idp";
  const legacyTabMarkup = renderer.renderSelectedPanel(player);
  expect(legacyTabMarkup).toContain('data-active-tab="overview"');
  expect(legacyTabMarkup).toMatch(/aria-current="true"\s+data-player-profile-tab="overview"/);
  expect(legacyTabMarkup).toContain('name="idpStatus"');
  expect(legacyTabMarkup).not.toContain("Open Player Development");
});

test("Squad selected profile renderer keeps remove action on history only", () => {
  const player = {
    id: "p1",
    name: "Mak Player",
    number: "8",
    position: "CM",
    status: "available",
    rosterType: "squad",
    primaryRole: "8",
    secondaryRoles: ["10"],
    preferredSide: "center",
    roleGroup: "midfielder",
    idp: { status: "active", primaryFocus: "Scanning" },
    futureData: { performanceNotes: "", scoutingNotes: "", analysisNotes: "" },
    coachNotes: "",
  };
  const renderer = createSquadProfileSelectedRenderer({
    escapeHtml: (value) => String(value ?? "").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;"),
    canEditPlayerProfiles: () => true,
    canManagePlayerArchive: () => true,
    getActiveTab: () => "history",
    getPlayerProfileDisplayBirthDateValue: () => "",
    getPlayerProfileEffectiveStatusFromSnapshot: () => "available",
    getPlayerProfileMedicalSnapshot: () => ({ returnLabel: "" }),
    getPlayerProfileOption: (options, key) => options.find((option) => option.key === key) || options[0],
    isCurrentPlatformUserAdmin: () => true,
    isProfileModalOpen: () => true,
    normalizePlayerProfileTab: (tab) => tab,
    playerProfileIdpStatusOptions: [{ key: "active", label: "Active" }],
    playerProfilePreferredSideOptions: [{ key: "center", label: "Center" }],
    playerProfileRoleGroupOptions: [{ key: "midfielder", label: "Midfielder" }],
    playerProfileRosterTypeOptions: [{ key: "squad", label: "Squad" }],
    playerProfileStatusOptions: [{ key: "available", label: "Available" }],
    playerProfileTabOptions: [{ key: "history", label: "History" }],
    playerProfileCountsInSquad: () => true,
    renderPlayerProfileAvatarUpload: () => '<span class="avatar-upload"></span>',
    renderPlayerProfileFuturePanel: () => "",
    renderPlayerProfileHistoryPanel: () => "<article>Profile Audit Trail</article>",
    renderPlayerProfileMedicalPanel: () => "",
    renderPlayerProfileOptionSet: optionSet,
    renderPlayerProfileRoleOptions: () => '<option value="8" selected>8</option>',
    renderPlayerProfileSecondaryRoleChoices: () => '<label class="squad-secondary-role-option"><input type="checkbox" name="secondaryRoles" value="10" checked /><span>10</span></label>',
    renderPlayerProfileStatusChip: () => '<span class="squad-status-pill">Available</span>',
    renderPlayerProfileTabs: () => '<nav class="squad-profile-tabs"></nav>',
  });

  const panelMarkup = renderer.renderSelectedPanel(player);
  expect(panelMarkup).toContain("Profile Audit Trail");
  expect(panelMarkup).toContain('data-player-profile-archive-action="archive"');
  expect(panelMarkup).toContain('data-player-profile-remove="p1"');
  expect(panelMarkup).toContain("squad-history-danger-zone");
  expect(panelMarkup.indexOf("Archive player")).toBeLessThan(panelMarkup.indexOf("Remove player"));
  const archivedMarkup = renderer.renderSelectedPanel({ ...player, archivedAt: "2026-09-15T16:00:00.000Z" });
  expect(archivedMarkup).toContain('data-player-profile-archive-action="restore"');
  expect(archivedMarkup).not.toContain("data-player-profile-remove");
});

test("Squad player profile tabs keep role editing in overview", () => {
  expect(playerProfileTabOptions.map((tab) => tab.key)).toEqual(["overview", "medical", "performance", "notes", "history"]);
});
