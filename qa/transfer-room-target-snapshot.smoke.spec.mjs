import { expect, test } from "@playwright/test";

const workspaceHubKey = "football-workspace-hub-v3";
const playerProfilesKey = "football-player-profiles-v1";
const transferRoomKey = "football-transfer-room-v1";
const scoutingKey = "football-scouting-v1";
const scoutingDatabaseKey = "football-scouting-imported-database-v1";

async function dismissDashboardModal(page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const isOpen = await page.evaluate(() => {
      const modalRoot = document.getElementById("dashboardModalRoot");
      return Boolean(modalRoot && !modalRoot.hidden);
    });
    if (isOpen) {
      const closeButton = page
        .locator(
          "button[data-dashboard-news-dismiss], button[data-dashboard-tutorial-never], button[data-dashboard-tutorial-save], button[data-dashboard-modal-close]"
        )
        .first();
      if ((await closeButton.count()) > 0) {
        await closeButton.click({ force: true }).catch(() => {});
      }
    }
    await page.waitForTimeout(150);
  }
}

async function bootApp(page) {
  const pageErrors = [];
  page.on("pageerror", (error) => {
    pageErrors.push(error.message);
  });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#hubShell")).toBeVisible();
  await expect(page.locator("#loginScreen")).toBeHidden();
  await page.waitForFunction(() => Boolean(window.footballScienceDataSafety), null, { timeout: 15_000 });
  await page.waitForTimeout(450);
  await dismissDashboardModal(page);
  return { pageErrors };
}

async function setQaCurrentRole(page, role) {
  await page.evaluate((nextRole) => {
    const adminUser = {
      id: "dev-user-mak",
      email: "admin@footballscience.test",
      firstName: "QA",
      lastName: "Admin",
      username: "dev-user-mak",
      role: "admin",
      title: "QA",
      department: "Football",
      clubId: "club-ncc",
      clubName: "North Carolina Courage",
      teamId: "team-ncc-first",
      teamName: "North Carolina Courage",
      team: "North Carolina Courage",
      status: "active",
    };
    const scoutUser = {
      id: "qa-scout",
      email: "scout@footballscience.test",
      firstName: "QA",
      lastName: "Scout",
      username: "qa-scout",
      role: "scout",
      title: "Scout",
      department: "Scouting",
      clubId: "club-ncc",
      clubName: "North Carolina Courage",
      teamId: "team-ncc-first",
      teamName: "North Carolina Courage",
      team: "North Carolina Courage",
      status: "active",
    };
    const requestedUser = {
      id: nextRole === "admin" ? "dev-user-mak" : `qa-${nextRole}`,
      email: `${nextRole}@footballscience.test`,
      firstName: "QA",
      lastName: nextRole,
      username: `qa-${nextRole}`,
      role: nextRole,
      title: "QA",
      department: "Football",
      clubId: "club-ncc",
      clubName: "North Carolina Courage",
      teamId: "team-ncc-first",
      teamName: "North Carolina Courage",
      team: "North Carolina Courage",
      status: "active",
    };
    const users = new Map([adminUser, scoutUser, requestedUser].map((user) => [user.id, user]));
    window.platformAuthStore?.writeUsers?.(Array.from(users.values()));
    window.platformAuthStore?.setCurrentUser?.(requestedUser.id);
  }, role);
  await expect.poll(() => page.evaluate(() => document.body.dataset.userRole || ""), { timeout: 10_000 }).toBe(role);
}

async function openWorkspace(page, workspaceId, viewId = workspaceId) {
  await dismissDashboardModal(page);
  await page.evaluate((targetWorkspaceId) => {
    window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: targetWorkspaceId } }));
  }, workspaceId);
  await dismissDashboardModal(page);
  await expect(page.locator(`[data-workspace-view="${viewId}"].is-active`)).toBeVisible();
}

async function seedTransferRoomTarget(page) {
  await page.addInitScript(
    ({ hubKey, roomKey, scoutKey, scoutDbKey }) => {
      window.localStorage.removeItem(scoutKey);
      window.localStorage.removeItem(scoutDbKey);
      window.localStorage.setItem(
        hubKey,
        JSON.stringify({
          workspaceAccess: {
            home: { view: ["admin"], edit: ["admin"] },
            "transfer-room": { view: ["admin"], edit: ["admin"] },
            scouting: { view: ["admin"], edit: ["admin"] },
          },
        })
      );
      window.localStorage.setItem(
        roomKey,
        JSON.stringify({
          activeTab: "targets",
          activeTeamId: "team-ncc-first",
          settings: {
            currency: "USD",
            wagePeriod: "year",
            leagueProfileId: "nwsl-2026",
            activeTeamId: "team-ncc-first",
            salaryCap: 3700000,
            capBuffer: 0,
          },
          teams: [
            {
              id: "team-ncc-first",
              clubId: "club-ncc",
              name: "North Carolina Courage",
              shortName: "NCC",
              season: "2026",
              country: "United States",
              league: "NWSL",
              leagueProfileId: "nwsl-2026",
            },
          ],
          accessByTeam: {
            "team-ncc-first": { userIds: ["dev-user-mak"] },
          },
          targetPlans: {
            "qa-target-snapshot-1": {
              recordId: "qa-target-snapshot-1",
              name: "Maya Snapshot",
              position: "CM",
              club: "Snapshot United",
              stage: "negotiation",
              dealType: "transfer",
              fee: 125000,
              wage: 95000,
              wagePeriod: "year",
              contractStatus: "Under contract through 2027",
              agent: "Snapshot Sports",
              riskLevel: "medium",
              valuationConfidence: "high",
              decisionOwner: "Sporting Director",
              plannedWindow: "Summer 2026",
              nextAction: "Confirm agent availability",
              nextActionDate: "2026-06-01",
              whyThisPlayer: "Progressive passer who fits the Courage midfield succession plan.",
              source: "scouting",
            },
            "qa-target-incomplete": {
              recordId: "qa-target-incomplete",
              name: "Incomplete Target",
              position: "FW",
              club: "Gate FC",
              stage: "shortlist",
              dealType: "transfer",
              fee: "",
              wage: "",
              wagePeriod: "year",
              riskLevel: "unknown",
              valuationConfidence: "unknown",
              source: "scouting",
            },
          },
          squadPlans: {
            "ncc-2026-madison-white": {
              playerId: "ncc-2026-madison-white",
              name: "Madison White",
              position: "Goalkeeper",
              status: "loan",
              salary: 50000,
              wagePeriod: "year",
              estimatedValue: "",
              contractEnd: "2026-12-31",
              notes: "Scenario outgoing value needs review",
            },
          },
          targetSnapshots: {
            "qa-target-snapshot-1": {
              recordId: "qa-target-snapshot-1",
              name: "Maya Snapshot",
              club: "Snapshot United",
              position: "CM",
              age: "24",
              minutes: "1,840",
              birthCountry: "United States",
              passportCountry: "United States",
              nationalityCode: "US",
              nationalityLabel: "United States",
              league: "NWSL",
              season: "2026",
              bestRole: "Box-to-box midfielder",
              fit: "P86",
              signalLabel: "Progressive passes per 90",
              signalPercentile: "91",
              summary: "Best role: Box-to-box midfielder. Role fit P86. Best signal: Progressive passes per 90 P91",
              facts: [
                { label: "Contract context", value: "Snapshot kept in Transfer Room" },
                { label: "Scouting note", value: "Can be opened without scouting database" },
              ],
              metrics: [
                { label: "Progressive passes per 90", value: "8.4", percentile: "91", quality: "trusted", group: "Best signal" },
                { label: "Received passes per 90", value: "42.1", percentile: "84", quality: "trusted", group: "Box-to-box midfielder" },
              ],
              updatedAt: "2026-05-17T12:00:00.000Z",
            },
            "qa-target-incomplete": {
              recordId: "qa-target-incomplete",
              name: "Incomplete Target",
              club: "Gate FC",
              position: "FW",
              age: "22",
              league: "NWSL",
              season: "2026",
              fit: "P72",
              signalLabel: "Shot volume",
              summary: "Incomplete target used for stage-gate checks",
              updatedAt: "2026-05-17T12:00:00.000Z",
            },
          },
          auditEvents: Array.from({ length: 12 }, (_, index) => ({
            id: `qa-audit-${index + 1}`,
            type: "qa-seeded",
            message: `Seeded audit activity ${index + 1}`,
            actorName: "QA Audit",
            actorRole: "admin",
            createdAt: new Date(Date.UTC(2026, 4, 17, 11, index)).toISOString(),
          })),
        })
      );
    },
    { hubKey: workspaceHubKey, roomKey: transferRoomKey, scoutKey: scoutingKey, scoutDbKey: scoutingDatabaseKey }
  );
}

async function seedShadowBoardTransferTarget(page) {
  await page.addInitScript(
    ({ hubKey, roomKey, scoutKey, scoutDbKey }) => {
      window.localStorage.removeItem(scoutDbKey);
      window.localStorage.setItem(
        hubKey,
        JSON.stringify({
          workspaceAccess: {
            home: { view: ["admin"], edit: ["admin"] },
            "transfer-room": { view: ["admin"], edit: ["admin"] },
            scouting: { view: ["admin"], edit: ["admin"] },
          },
        })
      );
      window.localStorage.setItem(
        roomKey,
        JSON.stringify({
          activeTab: "targets",
          activeTeamId: "team-ncc-first",
          settings: {
            currency: "USD",
            wagePeriod: "year",
            leagueProfileId: "nwsl-2026",
            activeTeamId: "team-ncc-first",
            salaryCap: 3700000,
            capBuffer: 0,
          },
          teams: [
            {
              id: "team-ncc-first",
              clubId: "club-ncc",
              name: "North Carolina Courage",
              shortName: "NCC",
              season: "2026",
              country: "United States",
              league: "NWSL",
              leagueProfileId: "nwsl-2026",
            },
          ],
          accessByTeam: {
            "team-ncc-first": { userIds: ["dev-user-mak"] },
          },
          targetPlans: {},
          targetSnapshots: {},
        })
      );
      window.localStorage.setItem(
        scoutKey,
        JSON.stringify({
          activeTab: "shadow-xi",
          playerSnapshots: {
            "qa-shadow-board-target": {
              recordId: "qa-shadow-board-target",
              name: "Board Snapshot",
              club: "Board FC",
              position: "DM",
              age: "25",
              league: "NWSL",
              season: "2026",
              bestRole: "Holding midfielder",
              fit: "P81",
              signalLabel: "Ball recoveries",
              signalPercentile: "88",
              summary: "Shadow XI board snapshot with enough profile data for Transfer Room.",
              metrics: [{ label: "Ball recoveries", value: "9.1", percentile: "88", quality: "trusted", group: "Defensive midfield" }],
              updatedAt: "2026-05-17T12:00:00.000Z",
            },
          },
          shadowXi: {
            formation: "4-3-3",
            slots: {},
            selectedSlotId: "",
            activeBoardId: "default-shadow-xi",
            boards: [
              {
                id: "default-shadow-xi",
                name: "My Shadow XI",
                visibility: "private",
                ownerName: "QA",
                formation: "4-3-3",
                slots: {},
                meta: {},
                createdAt: "2026-05-17T12:00:00.000Z",
                updatedAt: "2026-05-17T12:00:00.000Z",
              },
              {
                id: "qa-shadow-board",
                name: "Summer Shadow XI",
                visibility: "private",
                ownerName: "QA",
                formation: "4-3-3",
                slots: { dmf: ["qa-shadow-board-target"] },
                meta: {
                  "dmf:qa-shadow-board-target": {
                    playerName: "Board Snapshot",
                    team: "Board FC",
                    league: "NWSL",
                    season: "2026",
                    position: "DM",
                    updatedAt: "2026-05-17T12:00:00.000Z",
                  },
                },
                createdAt: "2026-05-17T12:00:00.000Z",
                updatedAt: "2026-05-17T12:00:00.000Z",
              },
            ],
          },
        })
      );
    },
    { hubKey: workspaceHubKey, roomKey: transferRoomKey, scoutKey: scoutingKey, scoutDbKey: scoutingDatabaseKey }
  );
}

test("Transfer Room opens a saved target profile without loading scouting database", async ({ page }) => {
  await seedTransferRoomTarget(page);
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);
  await setQaCurrentRole(page, "admin");
  await openWorkspace(page, "transfer-room");

  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "transfer-room");
  await expect(page.locator('.transfer-room-tabs [data-transfer-room-tab="access"]')).toHaveCount(0);
  await expect(page.locator(".transfer-room-pipeline")).toContainText("2/2 budget-active");
  await expect(page.locator('[data-transfer-pipeline-stage="negotiation"]')).toContainText("Negotiation");
  await expect(page.locator('[data-transfer-pipeline-stage="approved-signed"]')).toContainText("Approved / Signed");
  await expect(page.locator('[data-transfer-target-lane="shortlist"]')).toContainText("Incomplete Target");
  await expect(page.locator('[data-transfer-target-lane="negotiation"]')).toContainText("Maya Snapshot");
  await page.getByRole("searchbox", { name: "Search targets" }).fill("snapshot united");
  await expect(page.locator('[data-transfer-target-card="qa-target-snapshot-1"]')).toBeVisible();
  await expect(page.locator('[data-transfer-target-card="qa-target-incomplete"]')).toBeHidden();
  await page.getByRole("searchbox", { name: "Search targets" }).clear();
  await page.locator('[data-transfer-pipeline-stage="negotiation"]').click();
  await expect(page.locator('[data-transfer-target-lane="shortlist"]')).toBeHidden();
  await page.locator('[data-transfer-pipeline-stage=""]').click();
  const mayaTargetCard = page.locator('[data-transfer-target-card="qa-target-snapshot-1"]');
  await expect(mayaTargetCard).toContainText("Maya Snapshot");
  await expect(mayaTargetCard).toContainText("Confirm agent availability");
  const capLogic = page.locator(".transfer-room-cap-logic").first();
  await expect(capLogic).toContainText("Current cap");
  await expect(capLogic.locator('[data-transfer-cap-card="currentCap"]')).toContainText("$3,650,000");
  await expect(capLogic.locator('[data-transfer-cap-card="projectedCap"]')).toContainText("$3,605,000");
  await expect(capLogic.locator('[data-transfer-cap-card="selectedScenarioCap"]')).toContainText("$3,605,000");
  await expect(capLogic).toContainText("Cash / budget only");
  await expect(capLogic.locator('[data-transfer-cap-ledger="deals"]')).toContainText("Maya Snapshot");
  await expect(capLogic.locator('[data-transfer-cap-ledger="deals"]')).toContainText("+$95,000");

  const capSpace = page.locator('[data-transfer-budget-value="capSpace"]').first();
  await expect(capSpace).toHaveText("$3,605,000");
  await page.locator('[data-transfer-room-tab="squad"]').click();
  const playerId = "ncc-2026-kailen-sheridan";
  const firstSalary = page.locator(`[data-transfer-player-id="${playerId}"][data-transfer-squad-field="salary"]`);
  await page.getByRole("searchbox", { name: "Search squad" }).fill("sheridan");
  await expect(firstSalary).toBeVisible();
  await page.locator(`[data-transfer-player-id="${playerId}"][data-transfer-squad-field="status"]`).selectOption("keep");
  await firstSalary.fill("120000");
  await expect(capSpace).toHaveText("$3,485,000");
  await expect(page.locator("[data-transfer-wage-coverage]")).not.toHaveText(/^0\//);
  await firstSalary.evaluate((node) => node.dispatchEvent(new Event("change", { bubbles: true })));
  await expect
    .poll(() =>
      page.evaluate(
        ({ key, id }) => {
          const state = JSON.parse(window.localStorage.getItem(key) || "{}");
          return state.squadPlans?.[id]?.salary;
        },
        { key: transferRoomKey, id: playerId }
      )
    )
    .toBe(120000);

  await page.locator('[data-transfer-room-tab="targets"]').click();
  const incompleteWage = page.locator('[data-transfer-record-id="qa-target-incomplete"][data-transfer-target-field="wage"]').first();
  const incompleteProfile = page.locator('[data-transfer-open-target-profile="qa-target-incomplete"]');
  await incompleteProfile.click();
  await incompleteWage.fill("60000");
  await expect(capSpace).toHaveText("$3,425,000");
  await expect(capLogic.locator('[data-transfer-cap-card="projectedCap"]')).toContainText("$3,425,000");
  await expect(capLogic.locator('[data-transfer-cap-ledger="deals"]')).toContainText("Incomplete Target");
  await expect(capLogic.locator('[data-transfer-cap-ledger="deals"]')).toContainText("+$60,000");
  await incompleteWage.evaluate((node) => node.dispatchEvent(new Event("change", { bubbles: true })));
  await page.keyboard.press("Escape");
  await expect(incompleteProfile).toBeFocused();
  await expect(page.locator(".transfer-room-target-card").filter({ hasText: "Incomplete Target" })).toContainText("$60,000 cap impact");

  await page.evaluate(
    ({ profilesKey, scoutKey }) => {
      const profileValue = JSON.stringify({
        players: [
          {
            id: "qa-late-sync-player",
            name: "Late Sync Player",
            number: "8",
            position: "CM",
            primaryRole: "8",
            roleGroup: "midfielder",
            rosterOrder: 1,
            countsInSquad: true,
          },
        ],
      });
      window.localStorage.setItem(profilesKey, profileValue);
      window.dispatchEvent(new StorageEvent("storage", { key: profilesKey, newValue: profileValue }));

      const scoutingValue = JSON.stringify({
        activeTab: "shadow-xi",
        shadowXi: {
          activeBoardId: "default-shadow-xi",
          slots: { lcmf: ["qa-late-shadow-target"] },
          meta: {
            "lcmf:qa-late-shadow-target": {
              playerName: "Late Shadow Target",
              team: "Sync FC",
              position: "CM",
              league: "NWSL",
              season: "2026",
            },
          },
          boards: [
            {
              id: "secondary-shadow-board",
              name: "Secondary Shadow XI",
              formation: "4-3-3",
              slots: { cf: ["qa-board-only-target"] },
              meta: {
                "cf:qa-board-only-target": {
                  playerName: "Board Only Target",
                  team: "Board FC",
                  position: "ST",
                  league: "NWSL",
                  season: "2026",
                },
              },
            },
          ],
        },
        playerSnapshots: {
          "qa-late-shadow-target": {
            recordId: "qa-late-shadow-target",
            name: "Late Shadow Target",
            club: "Sync FC",
            position: "CM",
            league: "NWSL",
            season: "2026",
            signalLabel: "Central sync profile",
            summary: "Synced into Transfer Room after Transfer Room was already open.",
          },
          "qa-board-only-target": {
            recordId: "qa-board-only-target",
            name: "Board Only Target",
            club: "Board FC",
            position: "ST",
            league: "NWSL",
            season: "2026",
            signalLabel: "Saved Shadow XI board",
            summary: "Synced from a saved Shadow XI board, not only the active board.",
          },
        },
      });
      window.localStorage.setItem(scoutKey, scoutingValue);
      window.dispatchEvent(new StorageEvent("storage", { key: scoutKey, newValue: scoutingValue }));
    },
    { profilesKey: playerProfilesKey, scoutKey: scoutingKey }
  );
  await expect(page.locator(".transfer-room-target-grid")).toContainText("Late Shadow Target");
  await expect(page.locator(".transfer-room-target-grid")).toContainText("Board Only Target");
  await page.locator('[data-transfer-room-tab="squad"]').click();
  await expect(page.locator(".transfer-room-squad-table")).toContainText("Late Sync Player");
  await page.locator('[data-transfer-room-tab="targets"]').click();

  const incompleteStage = page.locator('select[data-transfer-record-id="qa-target-incomplete"][data-transfer-target-field="stage"]');
  await incompleteProfile.click();
  await incompleteStage.selectOption("approved");
  await expect(page.locator(".transfer-room-notice")).toContainText("Stage gate blocked");
  await expect(incompleteStage).toHaveValue("shortlist");
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const state = JSON.parse(window.localStorage.getItem(key) || "{}");
        return {
          stage: state.targetPlans?.["qa-target-incomplete"]?.stage,
          hasBlockedAudit: (state.auditEvents || []).some((event) => event.type === "stage-blocked"),
        };
      }, transferRoomKey)
    )
    .toEqual({ stage: "shortlist", hasBlockedAudit: true });

  await page.keyboard.press("Escape");
  await page.locator('[data-transfer-room-tab="overview"]').click();
  await expect(page.locator(".transfer-room-scenario")).toContainText("Window priorities");
  await expect(page.locator(".transfer-room-scenario")).toContainText("Maya Snapshot");
  await expect(page.locator(".transfer-room-scenario")).toContainText("Confirm agent availability");
  await expect(page.locator(".transfer-room-rule-check")).toContainText("Rule check");
  await expect(page.locator(".transfer-room-rule-check")).toContainText("Deal data");
  const outgoingDecision = page.locator('[data-transfer-open-squad-plan-player="ncc-2026-madison-white"]');
  await expect(outgoingDecision).toContainText("Not set value");
  await outgoingDecision.click();
  await expect(page.locator('[data-transfer-room-tab="squad"]')).toHaveClass(/is-active/);
  const focusedSquadRow = page.locator('[data-transfer-squad-player-row="ncc-2026-madison-white"]');
  await expect(focusedSquadRow).toHaveClass(/is-focused/);
  await expect(focusedSquadRow.locator('[data-transfer-squad-field="estimatedValue"]')).toBeFocused();
  await page.locator('[data-transfer-room-tab="overview"]').click();
  await page.locator('[data-transfer-open-target-profile="qa-target-snapshot-1"]').first().click();
  let dialog = page.locator(".transfer-room-target-profile-dialog").first();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Maya Snapshot");
  await expect(dialog).toContainText("Snapshot United");
  await page.locator('[data-transfer-close-target-profile]').click();
  const auditPanel = page.locator(".transfer-room-audit").first();
  await expect(auditPanel).toContainText("Latest activity");
  await expect(auditPanel).toHaveClass(/is-collapsed/);
  await expect(auditPanel.locator(".transfer-room-audit-list article")).toHaveCount(0);
  await auditPanel.locator("[data-transfer-audit-toggle]").click();
  await expect(auditPanel).toHaveClass(/is-expanded/);
  await expect(auditPanel.locator(".transfer-room-audit-list article")).toHaveCount(10);
  await expect(auditPanel.locator(".transfer-room-audit-pagination")).toContainText("1-10 of 15");
  await auditPanel.locator('[data-transfer-audit-page-direction="1"]').click();
  await expect(auditPanel.locator(".transfer-room-audit-list article")).toHaveCount(5);
  await expect(auditPanel.locator(".transfer-room-audit-pagination")).toContainText("11-15 of 15");

  await page.locator('[data-transfer-room-tab="targets"]').click();
  await page.locator('[data-transfer-open-target-profile="qa-target-snapshot-1"]').click();

  dialog = page.locator(".transfer-room-target-profile-dialog").first();
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText("Maya Snapshot");
  await expect(dialog).toContainText("Snapshot United");
  await expect(dialog.locator(".transfer-room-deal-summary")).toContainText("Deal Summary");
  await expect(dialog.locator(".transfer-room-deal-summary")).toContainText("Total exposure");
  await expect(dialog.locator(".transfer-room-deal-summary")).toContainText("Confirm agent availability");
  await expect(dialog.locator('[data-transfer-target-field="stage"]')).toHaveValue("negotiation");
  await expect(dialog.locator('[data-transfer-target-field="agent"]')).toHaveValue("Snapshot Sports");
  await expect(dialog.locator('[data-transfer-target-field="contractStatus"]')).toHaveValue("Under contract through 2027");
  await expect(dialog.locator('[data-transfer-target-field="valuationConfidence"]')).toHaveValue("high");
  await expect(dialog).toContainText("Progressive passer who fits the Courage midfield succession plan.");
  await expect(dialog).toContainText("Progressive passes per 90");
  await expect(dialog).toContainText("Snapshot kept in Transfer Room");
  await expect(dialog).toContainText("Approvals");
  await dialog.locator('[data-transfer-approval-role="sportingDirector"][data-transfer-approval-action="approved"]').click();
  await dialog.locator('[data-transfer-approval-role="headOfScouting"][data-transfer-approval-action="approved"]').click();
  await dialog.locator('[data-transfer-approval-role="headCoach"][data-transfer-approval-action="approved"]').click();
  await expect(dialog).toContainText("3/3 approvals");
  await dialog.locator('[data-transfer-target-field="stage"]').selectOption("approved");
  await expect(dialog.locator('[data-transfer-target-field="stage"]')).toHaveValue("approved");
  await expect(page.locator(".transfer-room-notice")).toContainText("Maya Snapshot moved to approved");
  await expect(dialog).toContainText("Stage gate");
  await expect(dialog).toContainText("Target activity");
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const state = JSON.parse(window.localStorage.getItem(key) || "{}");
        const target = state.targetPlans?.["qa-target-snapshot-1"] || {};
        return {
          stage: target.stage,
          approvals: Object.values(target.approvals || {}).filter((approval) => approval.status === "approved").length,
          hasApprovalAudit: (state.auditEvents || []).some((event) => event.type === "target-approval-updated"),
        };
      }, transferRoomKey)
    )
    .toEqual({ stage: "approved", approvals: 3, hasApprovalAudit: true });

  await page.locator('[data-transfer-close-target-profile]').click();
  await expect(page.locator('[data-transfer-target-lane="approved-signed"]')).toContainText("Maya Snapshot");
  await page.locator('[data-transfer-room-tab="scenarios"]').click();
  await expect(page.locator(".transfer-room-scenarios")).toContainText("Scenario versions");
  await expect(page.locator(".transfer-room-scenario-compare")).toContainText("Current plan");
  await expect(page.locator(".transfer-room-scenario-compare")).toContainText("Cap space");
  await page.locator('[data-transfer-scenario-field="name"]').fill("Summer approval plan");
  await page.locator('[data-transfer-scenario-field="notes"]').fill("Approved target scenario");
  await page.locator("[data-transfer-save-scenario]").click();
  await expect(page.locator(".transfer-room-scenario-version-grid")).toContainText("Summer approval plan");
  await expect(page.locator(".transfer-room-scenario-compare")).toContainText("Summer approval plan");
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const state = JSON.parse(window.localStorage.getItem(key) || "{}");
        return {
          count: (state.scenarios || []).length,
          activeName: (state.scenarios || []).find((scenario) => scenario.id === state.activeScenarioId)?.name || "",
        };
      }, transferRoomKey)
    )
    .toEqual({ count: 1, activeName: "Summer approval plan" });

  await expect(page.locator("body")).toHaveAttribute("data-active-workspace", "transfer-room");
  await expect(page.locator('[data-workspace-view="scouting"].is-active')).toHaveCount(0);
  await expect.poll(() => page.evaluate((key) => window.localStorage.getItem(key), scoutingDatabaseKey)).toBeNull();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [tab, heading] of [
    ["overview", "Window priorities"], ["squad", "Squad plan"], ["targets", "Target board"],
    ["scenarios", "Scenario versions"], ["rules", "Rule check"],
  ]) {
    await page.locator(`[data-transfer-room-tab="${tab}"]`).click();
    const room = page.locator(".transfer-room-shell");
    await expect(room.getByRole("heading", { name: heading, exact: true })).toBeVisible();
    expect(await room.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await expect(page.locator(".transfer-room-rule-check")).toContainText("Incomplete wage data");
  await page.locator('[data-transfer-room-tab="targets"]').click();
  await page.locator('[data-transfer-open-target-profile="qa-target-snapshot-1"]').click();
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 1280, height: 720 });

  await openWorkspace(page, "admin");
  await page.getByRole("button", { name: "Permissions", exact: true }).click();
  await page.locator('[data-admin-permission-panel="transfer-room"] > summary').click();
  const transferRoomAccessForm = page.getByRole("form", { name: "Transfer Room access", exact: true });
  await expect(transferRoomAccessForm).toBeVisible();
  await expect(transferRoomAccessForm).toContainText("QA Scout");
  const scoutAccess = transferRoomAccessForm.locator('[data-admin-transfer-room-access-user="qa-scout"]');
  await expect(scoutAccess).not.toBeChecked();
  await scoutAccess.check();
  await transferRoomAccessForm.locator('button[type="submit"]').click();
  await expect(page.locator("#adminWorkspace")).toContainText("Transfer Room access saved.");
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const state = JSON.parse(window.localStorage.getItem(key) || "{}");
        return state.accessByTeam?.["team-ncc-first"]?.userIds || [];
      }, transferRoomKey)
    )
    .toContain("qa-scout");
});

test("Transfer Room reads Shadow XI boards and keeps dismissed targets removed", async ({ page }) => {
  await seedShadowBoardTransferTarget(page);
  const boot = await bootApp(page);
  expect(boot.pageErrors).toEqual([]);
  await setQaCurrentRole(page, "admin");
  await openWorkspace(page, "transfer-room");

  await expect(page.locator(".transfer-room-target-card")).toContainText("Board Snapshot");
  await expect(page.locator(".transfer-room-target-card")).toContainText("Snapshot partial");
  await expect(page.locator(".transfer-room-target-card")).toContainText("Not in cap plan");

  await page.locator('[data-transfer-open-target-profile="qa-shadow-board-target"]').click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator('[data-transfer-remove-target="qa-shadow-board-target"]').click();
  await expect(page.locator(".transfer-room-target-card")).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const state = JSON.parse(window.localStorage.getItem(key) || "{}");
        return {
          dismissed: Boolean(state.dismissedTargetIds?.["qa-shadow-board-target"]),
          hasTarget: Boolean(state.targetPlans?.["qa-shadow-board-target"]),
          hasSnapshot: Boolean(state.targetSnapshots?.["qa-shadow-board-target"]),
        };
      }, transferRoomKey)
    )
    .toEqual({ dismissed: true, hasTarget: false, hasSnapshot: false });

  await page.locator('[data-transfer-room-tab="overview"]').click();
  await page.locator('[data-transfer-room-tab="targets"]').click();
  await expect(page.locator(".transfer-room-target-card")).toHaveCount(0);
  await expect(page.locator(".transfer-room-targets")).toContainText("No scouting targets");
});
