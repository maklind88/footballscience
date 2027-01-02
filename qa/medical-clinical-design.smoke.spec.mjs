import { midnattColor } from "./helpers/midnatt-colors.mjs";
import { expect, test } from "@playwright/test";
import { enableSelectablePlatformTheme } from "./helpers/selectable-platform-theme.mjs";
import { installMedicalVideoFixture } from "./helpers/medical-video-fixture.mjs";
import { mountRehabList, openRehabSchedule, verifyExercisePicker, verifyRehabMedia } from "./helpers/medical-rehab-media.mjs";
import { verifyRehabCopy, verifyRehabSelection } from "./helpers/medical-rehab-copy.mjs";

test.beforeEach(async ({ page }) => {
  await enableSelectablePlatformTheme(page);
});

const percentages = [0, 10, 25, 50, 75, 100];

test("Medical quick recommendations have accessible labels without hover explanations", async ({ page }) => {
  await openMedical(page);
  const buttons = page.locator(".medical-quick-rec-button");
  expect(await buttons.count()).toBeGreaterThan(6);
  await expect(page.locator(".medical-quick-rec-button[title]")).toHaveCount(0);
  for (const button of await buttons.all()) {
    await expect(button).toHaveAttribute("aria-label", /recommendation/);
  }
  const recommendation = page.getByRole("button", { name: "Design Player 2 25% training recommendation", exact: true });
  await recommendation.hover();
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await recommendation.click();
  await expect(recommendation).toHaveClass(/is-active/);
  await expect(page.locator(".medical-quick-rec-button[title]")).toHaveCount(0);
});

for (const width of [1418, 390, 320]) {
  test(`Medical active program count shares the tools without a separate heading at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await openMedical(page, { photoPath: "/assets/pwa/icon-192.png" });
    const rosterPhoto = page.locator('.medical-roster-row img[alt="Design Player 1"]');
    await expect.poll(() => rosterPhoto.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    const rosterSrc = await rosterPhoto.getAttribute("src");
    await page.locator('[data-medical-ops-tab="programs"]').click();
    const list = page.getByRole("article", { name: "Player programs", exact: true });
    await expect(list.locator(":scope > header")).toHaveCount(0);
    const count = list.locator(".rehab-list-tools > small");
    await expect(count).toHaveText("1 active program");
    const photo = page.locator(".medical-program-active-list .medical-program-avatar img");
    await expect(photo).toHaveAttribute("alt", "Design Player 1");
    await expect(photo).toHaveAttribute("src", rosterSrc);
    await expect.poll(() => photo.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);
    await expect(photo).toHaveCSS("object-fit", "cover");
    const starter = page.locator(".medical-program-squad-starters .medical-program-player-identity").filter({ hasText: "Design Player 2" });
    await expect(starter.locator(".medical-program-avatar")).toHaveText("D2");
    for (const dark of [false, true]) {
      await setMedicalTheme(page, dark);
      const libraryBox = await list.getByRole("button", { name: "RTP Library" }).boundingBox();
      const countBox = await count.boundingBox();
      if (width > 1000) {
        expect(countBox.x + countBox.width).toBeLessThan(libraryBox.x);
        expect(countBox.y).toBeGreaterThanOrEqual(libraryBox.y);
        expect(countBox.y + countBox.height).toBeLessThanOrEqual(libraryBox.y + libraryBox.height);
      } else {
        const create = await list.getByRole("button", { name: "Create program" }).boundingBox();
        expect(countBox.x + countBox.width).toBeLessThanOrEqual(create.x);
        expect(countBox.y).toBeGreaterThanOrEqual(create.y);
        expect(countBox.y + countBox.height).toBeLessThanOrEqual(create.y + create.height);
      }
      expect(countBox.x + countBox.width).toBeLessThanOrEqual(width);
      await expectPageFits(page);
    }
    await page.screenshot({ path: testInfo.outputPath(`program-heading-${width}.png`) });
  });
}
const percentageColors = [
  "rgb(166, 63, 53)", "rgb(242, 180, 176)", "rgb(240, 162, 75)",
  "rgb(246, 220, 117)", "rgb(194, 221, 165)", "rgb(31, 91, 69)",
];

const cssColor = (red, green, blue) => `${"rgb"}(${red}, ${green}, ${blue})`;
const panelColor = (dark) => dark ? midnattColor("panel") : cssColor(255, 255, 255);

async function setMedicalTheme(page, dark) {
  const mode = dark ? "dark" : "light";
  await page.emulateMedia({ colorScheme: mode });
  await expect(page.locator("body")).toHaveAttribute("data-theme-mode", mode);
}

async function expectShadowFreeControls(container) {
  const shadows = await container.locator('button:visible, [role="button"]:visible, input:visible, select:visible, textarea:visible, summary:visible')
    .evaluateAll((nodes) => nodes.map((node) => {
      const { boxShadow, filter } = getComputedStyle(node);
      return { control: node.className || node.tagName, boxShadow, filter };
    }).filter(({ boxShadow, filter }) => boxShadow !== "none" || filter.includes("drop-shadow")));
  expect(shadows).toEqual([]);
}

async function openProgramLibrary(page) {
  const panel = page.locator('[data-medical-rehab-program-panel="qa-design-case"]');
  await panel.getByRole("button", { name: "Add exercise", exact: true }).click();
  await panel.getByRole("button", { name: "Choose from library" }).click();
  await expect(panel.getByRole("group", { name: "Exercise source" })).toBeHidden();
}

async function openMedical(page, { photoPath = "", emptyProgram = false, incomplete = false, longHistory = false, severalPrograms = false, widePitch = false, noPlans = false } = {}) {
  await page.emulateMedia({ colorScheme: "light" });
  await page.clock.setFixedTime(new Date("2026-09-08T16:00:00Z"));
  await page.addInitScript(({ photoPath, emptyProgram, incomplete, longHistory, severalPrograms, widePitch, noPlans }) => {
    if (localStorage.getItem("qa-medical-design-seeded")) return;
    localStorage.setItem("qa-medical-design-seeded", "true");
    const values = [0, 10, 25, 50, 75, 100];
    const players = values.map((participation, index) => ({
      id: `qa-design-${participation}`, name: `Design Player ${index + 1}`, number: index + 1,
      photoUrl: index === 0 && photoPath ? `${location.origin}${photoPath}` : "",
      position: "Defender", rosterType: "squad", countsInSquad: true,
      rosterOrder: index + 1, status: "available",
    }));
    localStorage.setItem("football-player-profiles-v1", JSON.stringify({
      schemaVersion: 3, rosterVersion: "qa-medical-design", selectedPlayerId: players[0].id,
      players, removedPlayerIds: [],
    }));
    localStorage.setItem("football-medical-team-v1", JSON.stringify({
      rosterVersion: "qa-medical-design", selectedDate: "2026-09-08", selectedPlayerId: players[0].id,
      players,
      records: values.map((participation, index) => ({
        id: `qa-design-rec-${participation}`, playerId: players[index].id, date: "2026-09-08",
        participation, actualParticipation: "not-logged", comment: "Review response after the session.",
        createdAt: "2026-09-08T08:00:00Z",
      })),
      injuryPlans: noPlans ? [] : [{
        id: "qa-design-case", playerId: players[0].id, injuryType: "Knee injury", bodyArea: "Knee",
        startDate: "2026-09-01", endDate: "2026-12-01", duration: 3, durationUnit: "months",
        status: "unavailable", participation: 0, reviewDate: "2026-09-07",
        rtpPhase: "medical-restriction", phase: "Rehabilitation",
        comment: "Individual rehabilitation. Review before progression.",
        clearance: { doctor: false, physio: true, performance: false },
        gates: { strength: "pending", gpsLoad: "pending", painResponse: "monitor", wellness: "pass", psychologicalReadiness: "pending" },
        createdAt: "2026-09-01T08:00:00Z",
        rtpLibraryProfileId: "acl-reconstruction-rtp", rtpLibraryProfileName: "ACL Reconstruction RTP",
        rtpProgramGateCriteria: ["Review strength response"],
        rtpProgramNextSteps: ["Review planned loading"],
        rtpProgramExercises: ["Controlled strength exercise"],
        rtpProgramHoldRules: ["Review unexpected pain response"],
        medicalBoard: {
          pitchMode: "full-wide",
          fieldDrawing: widePitch ? {
            version: 1, tacticalPitchMode: "full-wide", tacticalActiveFrameId: "wide",
            tacticalFrames: [{ id: "wide", elements: [{ id: "p", type: "red-player", playerNumber: "9", x: 80, y: 60 }] }],
          } : undefined,
          elements: [{ id: "qa-zone", type: "zone", x: 20, y: 20, x2: 45, y2: 50, color: "#dc2626", label: "Work zone", createdAt: "2026-09-01T08:00:00.000Z" }],
          exercises: emptyProgram ? [] : [{ id: "qa-exercise", title: "Controlled strength exercise", phase: "Rehab", dose: "3 x 8", focusArea: "knee", detail: "Clinical review before progression.", createdAt: "2026-09-01T08:00:00.000Z" }],
        },
      }],
    }));
    if (severalPrograms) {
      const medical = JSON.parse(localStorage.getItem("football-medical-team-v1"));
      const [plan] = medical.injuryPlans;
      plan.medicalBoard.exercises[0].dose = "";
      medical.injuryPlans.push({
        ...plan, id: "qa-second", playerId: players[1].id, injuryType: "Ankle injury", bodyArea: "Left ankle",
        reviewDate: "2026-09-08", rtpProgramTracker: { gateCriteria: ["passed"], nextSteps: ["hold"] },
        medicalBoard: { exercises: [{ ...plan.medicalBoard.exercises[0], dose: "2 x 5" }] },
      }, {
        ...plan, id: "qa-third", playerId: players[2].id, injuryType: "Shoulder injury",
        bodyArea: "Right shoulder", reviewDate: "", medicalBoard: { exercises: [] },
      });
      localStorage.setItem("football-medical-team-v1", JSON.stringify(medical));
    }
    if (longHistory) {
      const medical = JSON.parse(localStorage.getItem("football-medical-team-v1"));
      const records = medical.records.slice(0, 5);
      for (const day of [7, 6, 5, 4, 3]) {
        medical.records.push(...records.map(row => ({ ...row, id: row.id + "-" + day, date: "2026-09-0" + day })));
      }
      localStorage.setItem("football-medical-team-v1", JSON.stringify(medical));
    }
    if (incomplete) {
      const medical = JSON.parse(localStorage.getItem("football-medical-team-v1"));
      const plan = medical.injuryPlans[0];
      plan.reviewDate = "";
      plan.rtpProgramGateCriteria = [];
      plan.rtpProgramNextSteps = [];
      plan.rtpProgramHoldRules = [];
      plan.medicalBoard.exercises[0].dose = "";
      plan.medicalBoard.exercises.push({
        id: "qa-video", title: "Single-leg squat / step-down control", phase: "Rehab", focusArea: "knee", dose: "2 x 5",
      });
      if (severalPrograms) plan.medicalBoard.exercises.reverse();
      localStorage.setItem("football-medical-team-v1", JSON.stringify(medical));
    }
    localStorage.setItem("football-schedule-v1", JSON.stringify({
      selectedYear: 2026, selectedMonthIndex: 8, selectedDate: "2026-09-08", viewMode: "month",
      importVersion: "qa-medical-design",
      events: [{ id: "qa-design-training", date: "2026-09-08", type: "training", title: "Training" }],
    }));
  }, { photoPath, emptyProgram, incomplete, longHistory, severalPrograms, widePitch, noPlans });
  await page.goto("/?workspace=medical-team");
  await page.waitForFunction(() => window.__footballScienceAppReady && document.querySelector("#loginScreen")?.hidden);
  await page.evaluate(() => {
    document.querySelector("#dashboardModalRoot button[data-dashboard-modal-close]")?.click();
    window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: "medical-team" } }));
  });
  await expect(page.locator(".medical-position-group-head").first()).toBeVisible();
}

async function openPlayerRehab(page, id) {
  await page.locator(`.medical-roster-row[data-medical-select-player="${id}"] .medical-roster-player-cell`).click();
  const dialog = page.locator(".medical-player-dialog");
  await dialog.getByRole("tab", { name: "Rehab", exact: true }).click();
  return dialog.getByRole("tabpanel", { name: "Rehab" });
}

for (const width of [1180, 820, 390, 320]) {
  test(`Medical player Rehab shows assigned doses and opens the right plan without writes at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    await openMedical(page, { incomplete: true });
    const panel = await openPlayerRehab(page, "qa-design-0");
    const records = () => page.evaluate(() => {
      const { injuryPlans, records } = JSON.parse(localStorage.getItem("football-medical-team-v1"));
      return { injuryPlans, records };
    });
    const before = await records();
    const assigned = panel.locator(".medical-player-exercises > li");
    await expect(assigned).toHaveCount(2);
    await expect(assigned.first()).toContainText("Dose missing");
    await expect(assigned.last()).toContainText("2 x 5");
    await expect(panel.getByText("Controlled strength exercise", { exact: true })).toHaveCount(1);
    await expect(panel).not.toContainText(/Not set yet|No tracker items| \| /);
    await expect(panel.getByRole("button", { name: "Set review criteria" })).toBeVisible();
    await expect(panel.locator("iframe")).toHaveCount(0);
    for (const dark of [false, true]) {
      await setMedicalTheme(page, dark);
      expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
      await expectShadowFreeControls(panel);
      await page.screenshot({ path: testInfo.outputPath(`player-rehab-${width}-${dark}.png`) });
    }
    await panel.getByRole("button", { name: "Set review date" }).click();
    const form = page.locator("#medicalInjuryPlanForm");
    await expect(form.locator("[name=reviewDate]")).toBeFocused();
    await page.getByRole("tab", { name: "Rehab", exact: true }).click();
    await panel.getByRole("button", { name: "Open rehab program" }).click();
    await expect(page.locator('[data-medical-rehab-program-panel="qa-design-case"]')).toBeVisible();
    expect(await records()).toEqual(before);
  });
}

for (const width of [1180, 320]) {
  test(`Medical player Rehab plays and closes inline video without writes at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 763 });
    await installMedicalVideoFixture(page);
    await openMedical(page, { incomplete: true });
    const panel = await openPlayerRehab(page, "qa-design-0");
    const stored = await page.evaluate(() => localStorage.getItem("football-medical-team-v1"));
    const row = panel.locator(".medical-player-exercises > li").last();
    const media = row.locator("[data-medical-exercise-play]");
    await media.press("Enter");
    await expect(row.locator("iframe")).toHaveAttribute("src", /embed\/Pivfr1P-_qc/);
    expect(await panel.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await panel.getByRole("button", { name: "Play video" }).click();
    await panel.getByRole("button", { name: "Close demonstration" }).click();
    await expect(panel.locator("iframe")).toHaveCount(0);
    await expect(media).toHaveAttribute("aria-expanded", "false");
    expect(await page.evaluate(() => window.medicalVideoFixtures[0].calls)).toEqual(["play", "destroy"]);
    expect(await page.evaluate(() => localStorage.getItem("football-medical-team-v1"))).toBe(stored);
  });
}

test("Medical player Rehab prioritises holds and separates starters from assignments", async ({ page }, testInfo) => {
  await openMedical(page, { severalPrograms: true });
  const panel = await openPlayerRehab(page, "qa-design-10");
  await expect(panel.locator(".player-rehab-hold")).toContainText("Review planned loading");
  await expect(panel.locator(".player-rehab-hold")).toBeInViewport();
  await expect(panel.locator(".player-rehab-date")).toContainText("Today");
  await expect(panel.getByRole("progressbar")).toHaveAttribute("value", "1");
  await page.screenshot({ path: testInfo.outputPath("player-rehab-hold.png") });
  await panel.getByRole("button", { name: "Review progress" }).click();
  await expect(page.locator("#medicalClearanceForm [name=planId]")).toHaveValue("qa-second");
  await page.locator(".medical-player-dialog .medical-modal-close").click();
  const empty = await openPlayerRehab(page, "qa-design-25");
  await expect(empty).toContainText("Schedule unavailable");
  await expect(empty).not.toContainText("No exercises scheduled");
  await expect(empty.locator("details")).toContainText("Controlled strength exercise");
  await expect(empty.locator(".player-rehab-row")).toHaveCount(0);
  await page.locator(".medical-player-dialog .medical-modal-close").click();
  const noPlan = await openPlayerRehab(page, "qa-design-50");
  await expect(noPlan.getByRole("button", { name: "Create medical plan" })).toBeVisible();
  await expect(noPlan).not.toContainText("Controlled strength exercise");
});

test("Medical Cases shows attention immediately when there are no active plans", async ({ page }) => {
  await openMedical(page, { noPlans: true });
  await page.getByRole("button", { name: "Cases, 5 players need attention" }).click();
  const list = page.locator(".medical-rtp-case-layout");
  await expect(list).toContainText("Needs attention (5)");
  await expect(list.locator(".medical-case-item:visible")).toHaveCount(5);
  await expect(list.locator("[data-medical-edit-injury-plan], [data-medical-open-program-detail]")).toHaveCount(0);
  await list.getByRole("searchbox").fill("Design Player 1");
  await expect(list.getByRole("status")).toHaveText("1 of 5 players");
  await expect(list.locator(".medical-case-item:visible")).toContainText("0% without active plan");
});

for (const width of [1470, 1180, 820, 390, 320]) {
  test(`Medical Cases filters, plan and clearance stay in sync at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await openMedical(page, { severalPrograms: true });
    await page.locator('[data-medical-ops-tab="cases"]').click();
    const list = page.locator(".medical-rtp-case-layout");
    const rows = list.locator(".medical-case-item:visible");
    const search = list.getByRole("searchbox");
    const filter = list.getByRole("combobox", { name: "Case status" });
    await expect(page.locator(".medical-case-heading")).toHaveCount(0);
    await expect(list.getByRole("group", { name: "Case status" })).toHaveCount(0);
    await expect(filter).toBeVisible();
    await expect(filter.locator("option:checked")).toHaveText("All cases (3)");
    const assertFilterPosition = async () => {
      const picker = await filter.boundingBox();
      const input = await search.boundingBox();
      const edge = await list.locator(".rehab-list-tools").evaluate(el =>
        el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight));
      expect(Math.abs(picker.x + picker.width - edge)).toBeLessThan(1);
      if (width >= 820) {
        expect(picker.x).toBeGreaterThan(input.x + input.width);
        expect(Math.abs(picker.y - input.y)).toBeLessThan(1);
      } else {
        expect(picker.y).toBeGreaterThan(input.y + input.height);
      }
    };
    await assertFilterPosition();
    await expect(list.locator(".rehab-list-tools")).not.toContainText("As of");
    await expect(list.locator(".rehab-list-tools > small")).toHaveCount(0);
    const read = () => page.evaluate(() => {
      const { injuryPlans, records } = JSON.parse(localStorage.getItem("football-medical-team-v1"));
      return { injuryPlans, records };
    });
    const before = await read();
    await expect(rows).toHaveCount(3);
    const order = await rows.evaluateAll(nodes => nodes.map(node => node.ariaLabel));
    await expect(page.locator('[data-medical-ops-tab="cases"]')).toHaveAttribute("data-attention-count", "4");
    await filter.selectOption({ label: "Needs attention (4)" });
    await expect(rows).toHaveCount(4);
    await expect(rows.filter({ hasText: "Knee injury" })).toHaveCount(1);
    await expect(rows.filter({ hasText: "Shoulder injury" })).toHaveCount(0);
    await expect(rows.filter({ hasText: "Design Player 4" })).toContainText("50% without active plan");
    await expectPageFits(page);
    await page.screenshot({ path: testInfo.outputPath(`attention-${width}.png`), fullPage: true });
    await search.fill("#4");
    await expect(rows).toHaveCount(1);
    await assertFilterPosition();
    await rows.getByRole("button", { name: "Open profile for Design Player 4" }).click();
    await expect(page.locator(".medical-modal-card")).toContainText("Design Player 4");
    await page.locator(".medical-modal-card .medical-modal-close").click();
    await expect(rows).toHaveCount(1);
    await list.getByRole("button", { name: "Clear filters" }).click();
    expect(await read()).toEqual(before);
    expect(await rows.evaluateAll(nodes => nodes.map(node => node.ariaLabel))).toEqual(order);
    const shoulder = rows.filter({ hasText: "Shoulder injury" });
    const schedule = shoulder.getByRole("button", { name: /Set review date for Design Player 3/ });
    await expect(schedule).toBeVisible();
    await expect(shoulder.locator(".medical-case-step")).toHaveAttribute("data-medical-rtp-focus", "start");
    const meters = shoulder.locator("summary .case-meter");
    await expect(meters).toHaveCount(2);
    await expect(meters.first().locator("i")).toHaveCount(3);
    await expect(meters.last().locator("i")).toHaveCount(5);
    await expect(meters.first().locator(".is-pass")).toHaveCount(1);
    await expect(meters.last().locator(".is-pass")).toHaveCount(1);
    if (width >= 820) {
      const clearance = await shoulder.locator("summary").boundingBox();
      const actions = await shoulder.locator(".medical-case-actions").boundingBox();
      expect(clearance.x + clearance.width).toBeLessThanOrEqual(actions.x);
      expect(Math.abs(clearance.y + clearance.height / 2 - actions.y - actions.height / 2)).toBeLessThan(2);
    }
    for (const dark of [false, true]) {
      await setMedicalTheme(page, dark);
      await expectPageFits(page);
      expect(await list.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: testInfo.outputPath(`cases-${width}-${dark}.png`), fullPage: true });
    }
    await schedule.click();
    const editor = page.locator("#medicalInjuryPlanForm");
    await expect(editor.locator('[name="injuryType"]')).toHaveValue("Shoulder injury");
    await expect(editor.locator('[name="reviewDate"]')).toBeFocused();
    await expect(editor.locator('[name="reviewDate"]')).toBeInViewport();
    await page.locator(".medical-modal-card .medical-modal-close").click();
    expect(await read()).toEqual(before);
    for (const [key, injury, label] of [["overdue", "Knee", "Overdue"], ["unscheduled", "Shoulder", "No review date"],
      ["today", "Ankle", "Due today"], ["hold", "Ankle", "On hold"]]) {
      await filter.selectOption(key);
      await expect(filter.locator("option:checked")).toHaveText(label + " (1)");
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(injury);
    }
    if (width >= 1180) {
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(filter).toHaveValue("hold");
      await filter.selectOption("today");
      await page.setViewportSize({ width, height: 844 });
      await expect(filter).toHaveValue("today");
    }
    await search.fill("#1");
    await expect(list.getByRole("status")).toHaveText("No matching cases");
    await list.getByRole("button", { name: "Clear filters" }).click();
    await expect(search).toBeFocused();
    await expect(filter.locator("option:checked")).toHaveText("All cases (3)");
    expect(await rows.evaluateAll(nodes => nodes.map(node => node.ariaLabel))).toEqual(order);
    await search.fill("ankle");
    await rows.locator("summary").click();
    await expect(rows.locator(".medical-case-checks")).toBeVisible();
    const checks = await rows.locator(".medical-case-checks").boundingBox();
    expect(checks.width).toBeGreaterThan((await rows.boundingBox()).width * .9);
    await page.screenshot({ path: testInfo.outputPath(`case-open-${width}.png`), fullPage: true });
    await expectPageFits(page);
    await rows.locator(".medical-case-actions [data-medical-edit-injury-plan]").click();
    const dialog = page.locator(".medical-modal-card");
    const form = dialog.locator("#medicalInjuryPlanForm");
    await expect(dialog.locator("#medicalPlanEditor > h2")).toHaveCount(0);
    await expect(form).toHaveAccessibleName("Edit Medical Plan");
    await expect(form.locator(".medical-plan-case-section h3").first()).toContainText("Editing plan");
    await expect(form.locator('[name="injuryType"]')).toHaveValue("Ankle injury");
    await expect(dialog.locator("#medicalClearanceForm [name=planId]")).toHaveValue("qa-second");
    await expect(dialog.locator(".medical-clearance-context")).toContainText("Ankle injury");
    for (const dark of [false, true]) {
      await setMedicalTheme(page, dark);
      await expect(form.getByRole("button", { name: "Next: Availability" })).toBeInViewport();
      await page.screenshot({ path: testInfo.outputPath(`edit-plan-${width}-${dark}.png`) });
    }
    await expectDialogFits(page, dialog);
    await form.locator("[data-medical-duration-preset]").first().click();
    await expect(form.locator('[name="duration"]')).toHaveValue("2");
    await form.locator('[name="duration"]').fill("7");
    await expect(form.locator(".medical-duration-presets .is-selected")).toHaveCount(0);
    const sections = dialog.getByRole("navigation", { name: "Medical plan sections" });
    const jump = async label => {
      if (width <= 650) await sections.getByRole("combobox").selectOption({ label });
      else await sections.getByRole("button", { name: label, exact: true }).click();
      await expect(sections.locator('[aria-current="location"]')).toHaveText(label);
    };
    await jump("Availability");
    await expect(form.locator('[name="reviewDate"]')).toBeInViewport();
    await jump("Notes & sharing");
    await expect(form.locator('[name="comment"]')).toBeInViewport();
    await form.locator('[name="comment"]').fill("Private test draft");
    await form.locator('[data-plan-next]').click();
    await expect(form.getByRole("button", { name: "Update plan" })).toBeInViewport();
    await expect(form.locator("#medicalPlanReview")).toContainText("Private notes added");
    await expect(form.locator("#medicalPlanReview")).not.toContainText("Private test draft");
    await page.screenshot({ path: testInfo.outputPath(`review-plan-${width}.png`) });
    await jump("Clearance");
    await expect(dialog.locator(".medical-clearance-context")).toBeInViewport();
    await expect(dialog.getByRole("button", { name: "Save clearance" })).toBeInViewport();
    await expect(form.getByRole("button", { name: "Update plan" })).not.toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath(`clearance-${width}.png`) });
    await dialog.getByRole("button", { name: "Back to plan" }).click();
    await expect(form.locator('[name="injuryType"]')).toBeInViewport();
    await jump("Saved plans");
    await expect(dialog.locator(".medical-plan-list-card")).toBeInViewport();
    await dialog.getByRole("button", { name: "Back to plan" }).click();
    await jump("RTP program");
    const program = dialog.locator("#medicalPlanRtp");
    await expect(program.getByRole("heading", { name: "Return to play" })).toBeInViewport();
    await expect(program.locator(".rtp-completion")).toHaveText("1/3 passed");
    await expect(program.locator("[data-rtp-decision]")).toContainText("Hold: Review planned loading");
    await page.screenshot({ path: testInfo.outputPath(`rtp-review-${width}.png`) });
    await program.locator('[name="rtpProgramTrackerNext0"]').selectOption("passed");
    await expect(program.locator(".rtp-completion")).toHaveText("2/3 passed");
    await expect(program.locator("[data-rtp-decision]")).not.toContainText("Hold:");
    await program.getByText("Edit progression criteria").click();
    await expect(program.locator('[name="rtpProgramGateCriteria"]')).toHaveValue("Review strength response");
    await jump("Review plan");
    await jump("RTP program");
    await expect(program.locator('[name="rtpProgramTrackerNext0"]')).toHaveValue("passed");
    await expect(form.locator('[name="duration"]')).toHaveValue("7");
    await expect(form.locator('[name="comment"]')).toHaveValue("Private test draft");
    await dialog.locator(".medical-modal-close").click();
    await expect(search).toHaveValue("ankle");
    await rows.locator(".medical-case-step").click();
    await expect(form.locator("[data-medical-rtp-focus-target]")).toContainText("Blocked by hold rule");
    await expect(form.locator("[data-medical-rtp-focus-target]")).toBeFocused();
    expect(await read()).toEqual(before);
  });
}

for (const width of [1406, 820, 390]) {
  test(`Medical exercise demonstration upload and video at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 753 });
    await installMedicalVideoFixture(page);
    await openMedical(page);
    await verifyRehabMedia(page, testInfo);
  });
}

for (const width of [1406, 1180, 820, 390]) {
  test(`Medical planned rehab week, templates and daily pitch at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await openMedical(page);
    await page.getByRole("button", { name: "Rehab", exact: true }).click();
    await page.evaluate(async () => {
      const { createRehabMount } = await import("/src/modules/medical/rehab-mount.mjs");
      const workspace = document.querySelector("#medicalTeamWorkspace");
      const { players, injuryPlans } = JSON.parse(localStorage.getItem("football-medical-team-v1"));
      const plan = injuryPlans[0], player = players[0], today = "2026-09-08";
      const days = [];
      window.rehabWrites = 0;
      const mount = createRehabMount({
        getAccessToken: () => "test", getWorkspaceTeamId: () => "test",
        getCurrentUser: () => ({ id: "10000000-0000-4000-8000-000000000001", role: "medical" }),
        fetchImpl: async (url, options) => {
          if (window.failWeekLoad && options.method === "GET") {
            window.failWeekLoad = false;
            return Response.json({ ok: false }, { status: 503 });
          }
          if (options.body) {
            window.rehabWrites++;
            const input = JSON.parse(options.body);
            if (input.planId !== plan.id || input.playerId !== player.id) throw Error("Wrong assignment");
            days.push({ day: input.day, revision: 1, exercises: input.exercise ? [input.exercise] : [], rest: input.action === "rest" });
          }
          return Response.json({ ok: true, days, connected: true, today, count: 1 });
        },
      });
      mount(workspace, { activeCases: [{ player, plan }], clinicalDate: today }, "programs", true);
    });
    await page.locator('[data-medical-program-list-panel] [data-medical-open-program-detail="qa-design-case"]').first().click();
    const detail = page.locator("[data-medical-rehab-program-panel]:visible");
    await expect(detail.locator(".rx-day")).toHaveCount(7);
    const choose = detail.getByLabel("Go to date");
    const selected = detail.locator('.rx-day[aria-pressed="true"]');
    const nav = detail.locator(".rx-navigation");
    await expect(choose).toHaveValue("2026-09-08");
    await expect(detail.locator("[data-medical-board-edit-button]")).toBeVisible();
    await page.evaluate(() => { window.failWeekLoad = true; });
    await nav.getByRole("button", { name: "Previous week" }).click();
    await expect(choose).toHaveValue("2026-09-08");
    await detail.getByRole("button", { name: "Retry" }).click();
    await expect(selected).toHaveAttribute("data-rx", "day:2026-09-01");
    await nav.getByRole("button", { name: "Previous week" }).click();
    await expect(selected).toHaveAttribute("data-rx", "day:2026-08-25");
    await expect(detail.locator(".rx-date")).toContainText("Outside plan");
    await detail.getByRole("button", { name: "Back to plan" }).click();
    await expect(choose).toHaveValue("2026-09-01");
    await choose.evaluate(input => { input.showPicker = undefined; });
    await nav.locator("[data-rx=jump]").click();
    await expect(choose).toBeFocused();
    await choose.fill("2026-12-27");
    await expect(selected).toHaveAttribute("data-rx", "day:2026-12-27");
    await nav.getByRole("button", { name: "Next week" }).click();
    await expect(selected).toHaveAttribute("data-rx", "day:2027-01-03");
    await expect(nav).toContainText("28 Dec");
    await expect(nav).toContainText("3 Jan 2027");
    expect(await nav.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("outside-week.png") });
    await expect(detail.locator("[data-rx=copy]")).toBeDisabled();
    await expect(detail.locator("[data-medical-open-board-plan], [data-rx=add], [data-rx=rest]")).toHaveCount(0);
    await detail.locator('[data-rx="day:2026-12-30"]').click();
    await expect(choose).toHaveValue("2026-12-30");
    await expect(detail.locator('.rx-day[aria-current="date"]')).toHaveCount(0);
    await detail.locator("[data-rx=follow]").click();
    await expect(detail.locator(".rx-date")).toContainText("Week · Outside plan");
    await detail.getByRole("button", { name: "Back to plan" }).click();
    await expect(choose).toHaveValue("2026-12-01");
    await detail.locator("[data-rx=follow]").click();
    await nav.getByRole("button", { name: "Today" }).click();
    await expect(choose).toHaveValue("2026-09-08");
    await expect(detail.locator("[data-rx=copy]")).toBeEnabled();
    expect(await page.evaluate(() => window.rehabWrites)).toBe(0);
    await detail.locator("[data-rx=add]").click();
    await detail.locator("[data-rx=custom]").click();
    const dialog = detail.locator(".rx-dialog");
    await dialog.locator("[name=name]").fill("QA exercise");
    await dialog.locator("[name=dose]").fill("QA dose");
    await dialog.getByRole("button", { name: "Add to plan" }).click();
    await expect(detail.locator(".rx-date")).toContainText("QA exercise");
    await detail.locator('[data-rx="day:2026-09-09"]').click();
    await expect(detail.locator('.rx-day[aria-current="date"]')).toHaveAttribute("data-rx", "day:2026-09-08");
    await expect(selected).toHaveAttribute("data-rx", "day:2026-09-09");
    await detail.locator("[data-rx=rest]").click();
    await expect(detail.locator("[data-rx=unset]")).toBeVisible();
    await expect(detail.locator("[data-medical-open-board-plan]")).toHaveCount(0);
    await detail.locator("[data-rx=today]").click();
    await expect(detail.locator("button[data-medical-open-board-plan]")).toBeVisible();
    await expect(detail.locator(".rx-header")).toBeVisible();
    expect(await detail.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThan(3);
    const week = detail.locator(".rx-week");
    expect(await week.evaluate(el => {
      const cells = Array.from(el.children);
      return cells.every(day => day.offsetTop === cells[0].offsetTop && day.scrollWidth <= day.clientWidth + 1);
    })).toBe(true);
    if (width >= 1180) {
      const controls = await nav.boundingBox();
      const days = await week.boundingBox();
      expect(controls.x + controls.width).toBeLessThanOrEqual(days.x);
      expect(Math.abs(controls.y + controls.height / 2 - days.y - days.height / 2)).toBeLessThan(2);
    }
    await page.screenshot({ path: testInfo.outputPath("week.png") });
    const openBoard = detail.locator("button[data-medical-open-board-plan]");
    const board = page.locator(".medical-board-editor-modal");
    const exercises = board.locator("[data-medical-toggle-board-exercises]");
    const closeBoard = board.getByRole("button", { name: "Close RTP Player Board" });
    await openBoard.click();
    await expect(board.locator("[data-session-tactical-canvas]")).toBeVisible();
    await expect(exercises).toHaveJSProperty("hidden", true);
    await closeBoard.click();
    await detail.locator("[data-rx=templates]").click();
    await expect(detail.locator("[data-medical-exercise-add]")).toBeVisible();
    await openBoard.click();
    await expect(exercises).toBeVisible();
    await closeBoard.click();
    await detail.locator("[data-rx=schedule]").click();
    await detail.locator('[data-rx="edit:0"]').click();
    await expect(dialog.locator("[name=dose]")).toHaveValue("QA dose");
  });
}

for (const width of [1470, 820, 390, 320]) {
  test(`Medical Rehab reorders and copies selected exercises at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await openMedical(page);
    if (width === 820) await setMedicalTheme(page, true);
    await verifyRehabSelection(page, testInfo, width);
  });

  test(`Medical Rehab pastes a day and a single exercise across weeks at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await openMedical(page);
    if (width === 820) await setMedicalTheme(page, true);
    await verifyRehabCopy(page, testInfo);
  });
}

test("Medical Inbox gives a delegated admin only the selected player's rehab review button", async ({ page }) => {
  await openMedical(page);
  await page.getByRole("button", { name: "Inbox", exact: true }).click();
  await page.evaluate(async () => {
    const { createRehabMount } = await import("/src/modules/medical/rehab-mount.mjs");
    const workspace = document.querySelector("#medicalTeamWorkspace");
    const today = "2026-09-08";
    let reviewed = false;
    const mount = createRehabMount({
      getPlayer: id => ({ name: id }), getWorkspaceTeamId: () => "team", getAccessToken: () => "test",
      getCurrentUser: () => ({ id: "10000000-0000-4000-8000-000000000001", role: "admin" }),
      fetchImpl: async (_, options) => {
        if (options.body) {
          const input = JSON.parse(options.body);
          if (input.action !== "review" || input.playerId !== "allowed" || input.exerciseId !== "allowed-item") throw Error();
          reviewed = true;
        }
        const days = ["allowed", "other"].map(playerId => ({
          day: today, playerId, planId: "plan", revision: 1, canReview: playerId === "allowed",
          exercises: [{ id: playerId + "-item", name: "QA", response: { state: "issue",
            reviewedAt: playerId === "allowed" && reviewed ? today : null } }],
        }));
        return Response.json({ ok: true, days, today, canReview: false });
      },
    });
    mount(workspace, { activeCases: [], clinicalDate: today }, "signals", true);
  });
  const rows = page.locator("article.medical-inbox-rehab");
  const other = rows.filter({ hasText: "other" });
  const allowed = rows.filter({ hasText: "allowed" });
  await other.locator(".medical-inbox-entry").click();
  await expect(other).toContainText("New");
  await expect(other.getByRole("button", { name: "Mark reviewed" })).toHaveCount(0);
  await allowed.locator(".medical-inbox-entry").click();
  await allowed.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(allowed).toContainText("Reviewed");
  await expect(other).toContainText("New");
});

test("Medical Rehab keeps the week, focus and copy selection across unchanged central reads", async ({ page }) => {
  await openMedical(page);
  const { panel, api } = await openRehabSchedule(page, [
    { day: "2026-09-08", exercises: [{ id: "first", name: "Step up", dose: "QA dose" }] },
  ]);
  await panel.getByRole("button", { name: "Copy Step up", exact: true }).click();
  await panel.locator('[data-rx="day:2026-09-11"]').click();
  await panel.getByRole("button", { name: "Weekly follow-up" }).click();
  const dayView = panel.getByRole("button", { name: "Day view" });
  await dayView.focus();
  await page.evaluate(() => {
    window.dispatchEvent(new StorageEvent("storage", { key: "football-player-profiles-v1" }));
    for (let i = 0; i < 3; i++) {
      window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", {
        detail: { readKeys: ["football-medical-team-v1"] },
      }));
    }
  });
  await expect(dayView).toBeFocused();
  await dayView.click();
  await expect(panel.locator("[data-rx=paste]")).toBeEnabled();
  await expect(panel.locator('[data-rx="day:2026-09-11"]')).toHaveAttribute("aria-pressed", "true");
  // FS Player writes independently of the Medical snapshot.
  await page.evaluate(() => {
    const read = window.testSchedule;
    window.testSchedule = async (...args) => {
      const result = await read(...args);
      result.data.days.push({ day: "2026-09-11", revision: 1, exercises: [
        { id: "new", name: "Fresh exercise", dose: "QA", response: { state: "done" } },
      ] });
      return result;
    };
    window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", {
      detail: { readKeys: ["football-medical-team-v1"] },
    }));
  });
  await expect(panel.locator(".rx-date")).toContainText("Fresh exercise");
  await expect(panel.locator(".rx-date")).toContainText("Done");
  await expect(panel.locator('[data-rx="day:2026-09-11"]')).toHaveAttribute("aria-pressed", "true");
  expect(api.writes).toHaveLength(0);
});

test("Medical list controls keep focus and pending searches when another tab refreshes the same roster", async ({ page }) => {
  await openMedical(page, { severalPrograms: true });
  async function check(selector, value) {
    const field = page.locator(selector);
    if (value) await field.fill(value);
    await field.focus();
    const original = await field.elementHandle();
    await page.evaluate(() => window.dispatchEvent(new StorageEvent("storage", { key: "football-player-profiles-v1" })));
    expect(await original.evaluate(node => node.isConnected), selector).toBe(true);
    await expect(field).toBeFocused();
    if (value) await expect(field).toHaveValue(value);
  }
  await check("[data-medical-roster-search]", "Design");
  await page.locator('[data-medical-ops-tab="cases"]').click();
  await check(".medical-rtp-case-layout input[type=search]", "Ankle");
  await page.locator('[data-medical-ops-tab="programs"]').click();
  await check(".medical-program-active-list input[type=search]", "Ankle");
  await page.locator('[data-medical-subtab="rtp-library"]').click();
  await check("[data-medical-rtp-library-search]", "ACL");
  await page.locator('[data-medical-ops-tab="season"]').click();
  await check('[data-medical-ops-tab="season"]');
  await page.locator('[data-medical-ops-tab="history"]').click();
  await check(".medical-report-date");
  await check("[data-medical-history-search]", "Design Player");
});

test("Medical Rehab keeps the open player and plan through central refreshes until Back or removal", async ({ page }) => {
  await openMedical(page, { severalPrograms: true });
  await page.getByRole("button", { name: "Rehab", exact: true }).click();
  const list = page.locator("[data-medical-program-list-panel]");
  const open = list.locator('[data-medical-open-program-detail="qa-second"]');
  const search = list.getByRole("searchbox");
  await search.fill("Ankle");
  const detail = page.locator("[data-medical-rehab-program-panel]:visible");
  const refresh = change => page.evaluate(change => {
    const key = "football-medical-team-v1";
    const data = JSON.parse(localStorage.getItem(key));
    const plan = data.injuryPlans.find(item => item.id === "qa-second");
    if (change === "dose") plan.medicalBoard.exercises[0].dose = "4 x 7";
    if (change === "remove") data.injuryPlans = data.injuryPlans.filter(item => item !== plan);
    if (change) localStorage.setItem(key, JSON.stringify(data));
    window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", { detail: { readKeys: [key] } }));
  }, change);
  await open.click();
  await expect(detail).toHaveAttribute("data-medical-rehab-program-panel", "qa-second");
  await expect(detail).toContainText("2 x 5");
  await refresh("dose");
  await expect(list).toBeHidden();
  await expect(detail).toHaveAttribute("data-medical-rehab-program-panel", "qa-second");
  await expect(detail).toContainText("4 x 7");
  await refresh();
  await expect(detail).toHaveAttribute("data-medical-rehab-program-panel", "qa-second");
  await page.getByRole("button", { name: "Player programs", exact: true }).click();
  await refresh();
  await expect(list).toBeVisible();
  await expect(search).toHaveValue("Ankle");
  await list.getByRole("button", { name: "Clear filters" }).click();
  await open.click();
  await refresh("remove");
  await expect(list).toBeVisible();
  await expect(open).toHaveCount(0);
  await expect(detail).toHaveCount(0);
});

for (const width of [1418, 820, 390, 320]) {
  test(`Medical Rehab filters keep the correct program and don't write at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await openMedical(page, { severalPrograms: true });
    const read = () => page.evaluate(() => localStorage.getItem("football-medical-team-v1"));
    await page.getByRole("button", { name: "Rehab", exact: true }).click();
    const before = await read();
    const list = page.locator("[data-medical-program-list-panel]");
    const rows = list.locator("[data-medical-select-board-plan]:visible");
    const search = list.getByRole("searchbox", { name: "Search player or injury" });
    const filter = list.getByRole("combobox", { name: "Program status" });
    await expect(filter.locator("option:checked")).toHaveText("3 active programs");
    if (width > 1000) {
      const create = await list.getByRole("button", { name: "Create program" }).boundingBox();
      expect(Math.abs((await search.boundingBox()).y - create.y)).toBeLessThanOrEqual(3);
    }
    await expect(rows).toHaveCount(3);
    for (const row of await rows.all()) {
      const identity = await row.locator(".medical-program-player-identity").boundingBox();
      const open = await row.locator("[data-medical-open-program-detail]").boundingBox();
      expect(identity.x + identity.width).toBeLessThanOrEqual(open.x);
    }
    expect(await list.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath("programs.png"), fullPage: true });
    for (const [key, planId] of [
      ["overdue", "qa-design-case"], ["unscheduled", "qa-third"], ["today", "qa-second"],
      ["empty", "qa-third"], ["dose", "qa-design-case"], ["hold", "qa-second"],
    ]) {
      await filter.selectOption(key);
      await expect(rows).toHaveCount(1);
      await expect(rows).toHaveAttribute("data-medical-select-board-plan", planId);
    }
    await search.fill("knee");
    await expect(rows).toHaveCount(0);
    await expect(list.getByText("No matching programs")).toBeVisible();
    await list.getByRole("button", { name: "Clear filters" }).click();
    await expect(search).toBeFocused();
    await expect(rows).toHaveCount(3);
    await search.fill("Ankle");
    await expect(rows).toHaveCount(1);
    await rows.getByRole("button", { name: /Open program/ }).click();
    const detail = page.locator("[data-medical-rehab-program-panel]:visible");
    await expect(detail).toHaveAttribute("data-medical-rehab-program-panel", "qa-second");
    await expect(detail.locator(".rehab-progress")).toContainText("1/3 steps passed");
    await expect(detail.locator(".rehab-checks .is-hold")).toBeVisible();
    await expectPageFits(page);
    await page.screenshot({ path: testInfo.outputPath("program-hold.png"), fullPage: true });
    await page.getByRole("button", { name: "Player programs", exact: true }).click();
    await expect(search).toHaveValue("Ankle");
    await expect(rows).toHaveCount(1);
    expect(await read()).toBe(before);
  });
}

for (const width of [1418, 320]) {
  test(`Medical Rehab shortcuts keep player and injury context at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 763 });
    await openMedical(page, { emptyProgram: true });
    await page.locator('[data-medical-ops-tab="programs"]').click();
    const list = page.locator(".medical-program-list-panel");
    await expect(page.locator(".medical-submenu")).toHaveCount(0);
    await expect(list.getByText("Overdue", { exact: true })).toBeVisible();
    await expect(list.getByText("0/3 steps passed", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`rehab-list-${width}.png`) });
    await list.getByRole("button", { name: "Add exercises for Design Player 1" }).click();
    await expect(page.getByLabel("Player / injury")).toHaveValue("qa-design-case");
    await page.getByRole("button", { name: "Close Exercise Bank" }).click();
    const create = list.getByRole("button", { name: "Create program" });
    await create.click();
    const picker = page.getByRole("dialog", { name: "Choose a player" });
    await expect(picker.locator('[data-medical-create-program="qa-design-0"]')).toHaveCount(0);
    const search = picker.getByRole("searchbox");
    await expect(search).toBeFocused();
    await expect(picker.getByRole("heading")).toHaveCount(0);
    await expectSameRow(search, picker.getByRole("button", { name: "Close player list" }));
    await search.fill("not-a-player");
    await expect(picker.getByText("No players found")).toBeVisible();
    await search.fill("#2");
    await expect(picker.locator('[data-medical-create-program="qa-design-10"]')).toBeVisible();
    await search.fill("defender");
    await expect(picker.locator('[data-medical-create-program="qa-design-10"]')).toBeVisible();
    await search.fill("design player 2");
    await expect(picker.locator("[data-medical-create-program]:visible")).toHaveCount(1);
    await page.keyboard.press("Escape");
    if (await picker.isVisible()) await page.keyboard.press("Escape");
    await expect(create).toBeFocused();
    await create.click();
    await expect(search).toHaveValue("");
    await page.screenshot({ path: testInfo.outputPath(`rehab-picker-${width}.png`) });
    await search.fill("Design Player 2");
    await picker.locator('[data-medical-create-program="qa-design-10"]').click();
    await expect(page.locator(".medical-modal-header")).toContainText("Design Player 2");
    await expect(page.locator("#medicalInjuryPlanForm")).toBeVisible();
  });
}

for (const width of [1470, 820, 390, 320]) {
  test(`Medical Missing dose opens the undosed template, not today's schedule, at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    await openMedical(page, { incomplete: true, severalPrograms: true });
    const api = await mountRehabList(page, [{ day: "2026-09-08", exercises: [{ id: "scheduled", name: "Daily exercise", dose: "QA" }] }]);
    const list = page.locator("[data-medical-program-list-panel]");
    const shortcut = list.getByRole("button", { name: "Missing dose for Design Player 1: Controlled strength exercise" });
    const panel = page.locator('[data-medical-rehab-program-panel="qa-design-case"]');
    const dose = panel.locator('[data-rehab-exercise-id="qa-exercise"] input[name=dose]');
    const back = page.getByRole("button", { name: "Player programs", exact: true });
    const read = () => page.evaluate(() => localStorage.getItem("football-medical-team-v1"));
    const before = await read();
    await expect(list).toContainText("Today");
    await expect(list.locator("button.is-missing")).toHaveCount(1);
    await shortcut.click();
    await expect(dose).toBeFocused();
    await expect(dose).toBeInViewport();
    await expect(panel.locator(".rx-date")).toBeHidden();
    await expect(panel.locator(".medical-rehab-program-dose")).toHaveText("2 x 5");
    await panel.getByRole("button", { name: "Cancel", exact: true }).click();
    await panel.getByRole("button", { name: "Back to week" }).click();
    await expect(panel.locator(".rx-date")).toContainText("Daily exercise");
    await back.click();
    await shortcut.press("Enter");
    await expect(dose).toBeFocused();
    await expect(dose).toBeInViewport();
    await expectPageFits(page);
    await page.screenshot({ path: testInfo.outputPath("shortcut.png") });
    expect(await read()).toBe(before);
    await dose.fill("4 x 5");
    await panel.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(panel.locator(".medical-rehab-program-dose")).toHaveText(["2 x 5", "4 x 5"]);
    await expect(panel.getByRole("button", { name: "Back to week" })).toBeVisible();
    await back.click();
    await expect(list).toBeVisible();
    await expect(shortcut).toHaveCount(0);
    await list.locator('[data-medical-open-program-detail="qa-design-case"]').click();
    await expect(panel.locator(".rx-date")).toContainText("Daily exercise");
    expect(api.writes).toHaveLength(0);
  });

  test(`Medical incomplete program keeps review setup in Edit plan and opens the right dose without writing at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    await openMedical(page, { incomplete: true });
    await page.locator('[data-medical-ops-tab="programs"]').click();
    await page.locator('[data-medical-open-program-detail="qa-design-case"]').click();
    const panel = page.locator('[data-medical-rehab-program-panel="qa-design-case"]');
    const read = () => page.evaluate(() => localStorage.getItem("football-medical-team-v1"));
    const before = await read();
    await expect(panel.locator(".rehab-session > header h3 small")).toHaveText("2");
    await expect(panel.locator(".rehab-program-content > :first-child")).toHaveClass("rehab-session");
    await expect(panel.locator(".medical-rehab-program-dose")).toHaveText("2 x 5");
    const session = await panel.locator(".rehab-session").boundingBox();
    const board = await panel.locator(".medical-field-preview").boundingBox();
    if (width === 1470) {
      expect(board.width).toBeGreaterThan(500);
      expect(board.y).toBeCloseTo(session.y, 0);
      expect(board.x).toBeGreaterThan(session.x + session.width);
    } else {
      expect(board.y).toBeGreaterThan(session.y + session.height);
    }
    for (const dark of [false, true]) {
      await setMedicalTheme(page, dark);
      await expectPageFits(page);
      await page.screenshot({ path: testInfo.outputPath(`incomplete-${width}-${dark ? "dark" : "light"}.png`) });
    }
    await expect(panel.locator(".rehab-review")).toHaveCount(0);
    await expect(panel).not.toContainText(/Next review|Next step|Set review criteria|Set review date/);
    const editPlan = page.getByRole("button", { name: "Edit plan", exact: true });
    const dialog = page.locator(".medical-player-dialog");
    await editPlan.click();
    await choosePlanSection(dialog, "RTP program");
    const rtp = page.locator("#medicalPlanRtp");
    await expect(rtp).not.toContainText(/No tracker|No RTP tracker|0 items|Add gate criteria above/);
    const criteria = rtp.locator('[name="rtpProgramGateCriteria"]');
    await expect(criteria).toBeInViewport();
    await expect(rtp.locator(".rtp-review")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`rtp-setup-${width}.png`) });
    await criteria.fill("Test criteria");
    const guide = rtp.getByRole("button", { name: "Choose a rehab guide" });
    await guide.click();
    await expect(rtp.locator("[data-medical-plan-rtp-guide]")).toBeVisible();
    await expect(rtp.locator("[data-medical-rtp-guide-preview]")).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath(`rtp-guide-${width}.png`) });
    expect(await rtp.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await guide.click();
    await expect(criteria).toHaveValue("Test criteria");
    await criteria.fill("");
    await page.locator(".medical-modal-close").click();
    await panel.getByRole("button", { name: "Set dose for Controlled strength exercise" }).click();
    const form = panel.locator("[data-medical-board-exercise-form]");
    await expect(form.locator('[name="title"]')).toHaveValue("Controlled strength exercise");
    await expect(form.locator('[name="dose"]')).toBeFocused();
    await expect(form.getByRole("button", { name: "Save changes" })).toBeVisible();
    const rows = panel.locator(".rehab-exercise");
    await expect(rows.first().locator("form")).toBeVisible();
    await expect(panel.locator(".rehab-custom")).toBeHidden();
    await expectPageFits(page);
    await page.screenshot({ path: testInfo.outputPath(`inline-dose-${width}.png`) });
    await form.locator('[name="dose"]').fill("   ");
    await form.getByRole("button", { name: "Save changes" }).click();
    await expect(rows.first().locator('[name="dose"]:invalid')).toBeFocused();
    await form.locator('[name="dose"]').fill("");
    const editVideo = rows.last().getByRole("button", { name: "Edit Single-leg squat / step-down control" });
    await editVideo.click();
    await expect(rows.first().locator("form")).toHaveCount(0);
    await expect(rows.last().locator('input[name="title"]')).toBeFocused();
    await form.locator('[name="dose"]').fill("3 x 5");
    await page.evaluate(async () => {
      const { renderMedicalTeamWorkspace } = await import("/src/modules/medical/medical-runtime-accessors.mjs");
      renderMedicalTeamWorkspace();
    });
    await expect(rows.last().locator('input[name="dose"]')).toHaveValue("3 x 5");
    await rows.first().getByRole("button", { name: "Edit Controlled strength exercise" }).click();
    await page.getByRole("button", { name: "Keep draft", exact: true }).click();
    await expect(rows.last().locator('input[name="dose"]')).toHaveValue("3 x 5");
    await setMedicalTheme(page, false);
    await page.screenshot({ path: testInfo.outputPath(`inline-edit-${width}.png`), animations: "disabled" });
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(editVideo).toBeFocused();
    await expect(rows.last().locator(".medical-rehab-program-dose")).toHaveText("2 x 5");
    const add = panel.getByRole("button", { name: "Add exercise", exact: true });
    const choices = panel.getByRole("group", { name: "Exercise source" });
    await add.click();
    await expect(choices.getByRole("button")).toHaveCount(2);
    await expect(choices).toBeInViewport({ ratio: 1 });
    await page.screenshot({ path: testInfo.outputPath(`exercise-menu-${width}.png`), animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(choices).toBeHidden();
    await add.click();
    await choices.getByRole("button", { name: "Create exercise" }).click();
    await expect(choices).toBeHidden();
    await expect(form.locator('[name="title"]')).toBeFocused();
    await expect(form.locator('[name="title"]')).toHaveValue("");
    await expect(form.getByRole("button", { name: "Add to program" })).toBeVisible();
    await form.getByRole("button", { name: "Cancel" }).click();
    await expect(add).toBeFocused();
    await expect(form).toBeHidden();
    await editPlan.click();
    await choosePlanSection(dialog, "Availability");
    await expect(dialog.locator('#medicalInjuryPlanForm [name="reviewDate"]')).toBeEditable();
    expect(await read()).toBe(before);
  });
}

for (const width of [1470, 1180, 820, 390, 320]) {
  test(`Medical player program and field share one pitch at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    await openMedical(page);
    await page.locator('[data-medical-ops-tab="programs"]').click();
    await page.locator('[data-medical-open-program-detail="qa-design-case"]').click();
    const program = page.locator("[data-medical-board-card]");
    const readPlan = () => page.evaluate(() => JSON.parse(localStorage.getItem("football-medical-team-v1")).injuryPlans[0]);
    const before = await readPlan();
    await expect(program.locator("h2")).toContainText("Design Player 1");
    await expect(program.locator(".rehab-training")).toContainText("0% recommended");
    await expect(program.locator(".rehab-review-heading")).toHaveCount(0);
    await expect(program.locator(".rehab-program-content > :first-child .is-overdue")).toHaveText("Overdue");
    const rule = program.locator(".rehab-checks li").filter({ hasText: "Review unexpected pain response" });
    await expect(rule).toBeVisible();
    await expect(rule).toContainText("Not started");
    await expect(program.locator("[data-medical-rtp-exercise-open]")).toHaveCount(1);
    await expect(program.locator("[data-medical-rtp-focus=review]")).toHaveCount(1);
    const preview = program.locator(".session-pitch-diagram-mode-full");
    await expect(preview).toBeVisible();
    const eye = program.getByRole("button", { name: "Preview field board for Design Player 1" });
    const pencil = program.getByRole("button", { name: "Edit field board for Design Player 1" });
    const viewer = program.getByRole("dialog", { name: "Field board preview for Design Player 1" });
    const eyeRect = await eye.boundingBox();
    const pencilRect = await pencil.boundingBox();
    const board = program.getByRole("region", { name: "Field board for Design Player 1" });
    await expect(board.getByRole("heading", { name: "Field Board" })).toHaveCount(0);
    const panel = await board.boundingBox();
    const pitch = await preview.boundingBox();
    const topGoal = await preview.locator(".session-pitch-goal-photo").evaluateAll(nodes =>
      Math.min(...nodes.map(node => node.getBoundingClientRect().top)));
    if (width === 1180) expect(pitch.height).toBeGreaterThan(450);
    if (width >= 1180) {
      expect(pitch.width).toBeGreaterThan(panel.width * .78);
      expect(pitch.x + pitch.width / 2).toBeCloseTo(panel.x + panel.width / 2, 0);
    }
    if (width === 1470) expect(pitch.width).toBeGreaterThan(415);
    expect(pencilRect.x + pencilRect.width).toBeCloseTo(pitch.x + pitch.width, 0);
    expect(eyeRect.x).toBeGreaterThanOrEqual(pitch.x);
    expect(eyeRect.y + eyeRect.height).toBeLessThanOrEqual(pitch.y + 1);
    expect(eyeRect.y + eyeRect.height).toBeGreaterThan(topGoal);
    expect(eyeRect.x + eyeRect.width).toBeLessThanOrEqual(pencilRect.x);
    expect(eyeRect.y).toBeCloseTo(pencilRect.y, 0);
    await expect(pencil).toHaveText("");
    await expect(eye).toHaveText("");
    await eye.click();
    await expect(viewer.locator(".session-pitch-diagram-mode-full")).toBeVisible();
    const enlarged = await preview.boundingBox();
    expect(enlarged.width / enlarged.height).toBeCloseTo(65 / 105, 2);
    expect(enlarged.y + enlarged.height).toBeLessThan(763);
    const goals = await preview.locator(".session-pitch-goal-photo").evaluateAll(nodes =>
      nodes.map(node => node.getBoundingClientRect().y).sort((a, b) => a - b));
    expect(goals).toHaveLength(2);
    expect(goals[1] - goals[0]).toBeGreaterThan(enlarged.height * .9);
    await expect(viewer.getByRole("button")).toHaveCount(1);
    await expect(page.locator(".medical-board-editor-modal")).toBeHidden();
    await page.screenshot({ path: testInfo.outputPath(`preview-${width}.png`) });
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
    await expect(eye).toBeFocused();
    await expect(program.locator(".medical-field-picture .session-pitch-diagram-mode-full")).toBeVisible();
    expect(await readPlan()).toEqual(before);
    await expectPageFits(page);
    const picture = program.locator(".medical-field-picture");
    await picture.scrollIntoViewIfNeeded();
    await expect(picture).toBeInViewport({ ratio: .99 });
    expect(await picture.evaluate(node => {
      const box = node.getBoundingClientRect();
      const x = box.left + box.width / 2;
      return [box.top + 2, box.bottom - 2].every(y => node.contains(document.elementFromPoint(x, y)));
    })).toBe(true);
    await page.screenshot({ path: testInfo.outputPath("program.png"), fullPage: true });
    const rect = await preview.boundingBox();
    await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
    const modal = page.locator(".medical-board-editor-modal");
    const canvas = modal.locator("[data-session-tactical-canvas]");
    await expect(canvas).toBeVisible();
    await expect(canvas.locator(".session-pitch-goal-photo image")).toHaveCount(2);
    await expect(canvas.locator(".session-pitch-diagram")).toHaveClass(await preview.getAttribute("class"));
    for (const field of [preview, canvas]) {
      const box = await field.boundingBox();
      expect(box.width / box.height).toBeCloseTo(65 / 105, 2);
    }
    expect(await readPlan()).toEqual(before);
    await page.screenshot({ path: testInfo.outputPath("board.png") });
    if (width < 860) {
      await modal.getByRole("tab", { name: "Equipment" }).click();
    } else {
      for (const name of ["Players", "Equipment", "Draw"]) {
        await expect(modal.getByRole("group", { name, exact: true })).toBeVisible();
      }
    }
    await modal.locator('[data-session-tactical-tool="cone"]').click();
    const box = await canvas.boundingBox();
    await canvas.dblclick({ position: { x: box.width * .65, y: box.height * .3 } });
    const marker = canvas.locator(".session-tactical-cone");
    await expect(marker).toBeVisible();
    await modal.getByRole("button", { name: "Undo", exact: true }).click();
    await expect(marker).toHaveCount(0);
    await modal.getByRole("button", { name: "Redo", exact: true }).click();
    await expect(marker).toBeVisible();
    await modal.locator("[data-session-add-tactical-frame]").click();
    await expect(modal.locator("output")).toHaveText("Frame 2 / 2");
    await modal.locator('[data-session-tactical-playback="play"]').click();
    await expect(modal).toHaveClass(/is-previewing-animation/);
    await modal.locator('[data-session-tactical-playback="stop"]').click();
    await expect(modal).not.toHaveClass(/is-previewing-animation/);
    expect(await readPlan()).toEqual(before);
    await modal.locator("[data-medical-save-board]").click();
    await expect(program.locator(".session-tactical-cone")).toBeVisible();
    const after = await readPlan();
    expect(after.medicalBoard.elements[0]).toEqual(before.medicalBoard.elements[0]);
    const drawing = after.medicalBoard.fieldDrawing;
    expect(drawing.tacticalFrames).toHaveLength(2);
    expect(drawing.tacticalPitchMode).toBe("full");
    expect(drawing.tacticalFrames[0].elements[0]).toMatchObject({ type: "dashed-zone", x: 20, y: 80, x2: 50, y2: 55 });
    const cone = drawing.tacticalFrames[1].elements.at(-1);
    expect(cone.type).toBe("cone");
    expect(Math.abs(cone.x - 65)).toBeLessThan(1);
    expect(Math.abs(cone.y - 30)).toBeLessThan(1);
    expect(after.medicalBoard.exercises).toEqual(before.medicalBoard.exercises);
    expect(after.participation).toBe(before.participation);
    await eye.click();
    await expect(viewer.locator(".session-tactical-cone")).toBeVisible();
    await expect(viewer.locator(".session-pitch-diagram-mode-full")).toBeVisible();
    const pitchBox = await viewer.locator(".session-pitch-diagram-mode-full").boundingBox();
    const coneBox = await viewer.locator(".session-tactical-cone").boundingBox();
    expect((coneBox.x + coneBox.width / 2 - pitchBox.x) / pitchBox.width).toBeCloseTo(.65, 1);
    expect((coneBox.y + coneBox.height / 2 - pitchBox.y) / pitchBox.height).toBeCloseTo(.3, 1);
    await viewer.getByRole("button", { name: "Close field board preview" }).click();
    await expect(program.locator(".medical-field-picture .session-tactical-cone")).toBeVisible();
    if (width === 1470) {
      for (const size of [{ width: 1470, height: 620 }, { width: 1920, height: 1200 }]) {
        await page.setViewportSize(size);
        const field = await board.boundingBox();
        const grass = await preview.boundingBox();
        const controls = await pencil.boundingBox();
        const goalTops = await preview.locator(".session-pitch-goal-photo").evaluateAll(nodes =>
          nodes.map(node => node.getBoundingClientRect().top));
        expect(Math.min(...goalTops)).toBeGreaterThanOrEqual(field.y);
        expect(grass.y + 1).toBeGreaterThanOrEqual(controls.y + controls.height);
        expect(controls.x + controls.width).toBeCloseTo(grass.x + grass.width, 0);
        expect(grass.width / grass.height).toBeCloseTo(65 / 105, 2);
        expect(grass.width).toBeGreaterThan(field.width * .75);
      }
      await page.setViewportSize({ width, height: 763 });
    }
    await pencil.click();
    await expect(marker).toBeVisible();
    await expect(modal.locator("output")).toHaveText("Frame 2 / 2");
    await modal.locator("[data-medical-close-board-editor]").click();
    await expect(modal).toBeHidden();
    expect(await readPlan()).toEqual(after);
    await setMedicalTheme(page, true);
    await expectPageFits(page);
    await page.screenshot({ path: testInfo.outputPath("program-dark.png"), fullPage: true });
    await program.locator("[data-medical-programs-back]").click();
    await expect(page.locator(".medical-program-list-panel")).toBeVisible();
  });
}

test("Medical field tools stay accessible on resize and a saved wide drawing opens upright without writes", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1180, height: 763 });
  await openMedical(page, { widePitch: true });
  const readBoard = () => page.evaluate(() => JSON.parse(localStorage.getItem("football-medical-team-v1")).injuryPlans[0].medicalBoard);
  const before = await readBoard();
  await page.locator('[data-medical-ops-tab="programs"]').click();
  await page.locator('[data-medical-open-program-detail="qa-design-case"]').click();
  await page.locator("[data-medical-board-edit-button]").click();
  const modal = page.locator(".medical-board-editor-modal");
  const canvas = modal.locator("[data-session-tactical-canvas]");
  await expect(modal.locator("[data-session-tactical-pitch-mode]")).toHaveValue("full");
  const box = await canvas.boundingBox();
  expect(box.width / box.height).toBeCloseTo(65 / 105, 2);
  const player = await canvas.locator(".session-tactical-red-player").boundingBox();
  expect((player.x + player.width / 2 - box.x) / box.width).toBeCloseTo(.6, 1);
  expect((player.y + player.height / 2 - box.y) / box.height).toBeCloseTo(.2, 1);
  const arrow = modal.locator('[data-session-tactical-tool="arrow"]');
  const stroke = modal.locator("[data-session-tactical-width]");
  await expect(modal.locator("[data-session-tactical-tool]:visible")).toHaveCount(23);
  await expect(modal.locator('[data-session-tactical-playback="play"]')).toBeHidden();
  await arrow.click();
  await expect(stroke).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("desktop-tools.png") });
  for (const [width, height] of [[390, 763], [320, 763], [820, 763], [763, 390]]) {
    await page.setViewportSize({ width, height });
    await expect(modal.getByRole("tab", { name: "Draw" })).toHaveAttribute("aria-selected", "true");
    await expect(arrow).toHaveAttribute("aria-pressed", "true");
    await expect(modal.locator("[data-session-tactical-tool]:visible")).toHaveCount(12);
    expect((await canvas.boundingBox()).height).toBeGreaterThan(190);
    for (const button of await modal.locator("[data-session-tactical-tool]:visible").all()) {
      await expect(button).toBeInViewport({ ratio: .99 });
    }
    const settings = modal.locator(".idp-board-settings-menu > summary");
    await settings.click();
    await expect(stroke).toBeInViewport();
    await stroke.click({ trial: true });
    await settings.press("Escape");
    await expect(stroke).toBeHidden();
    await expect(canvas).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("tools-" + width + ".png") });
  }
  await page.setViewportSize({ width: 1180, height: 763 });
  await expect(stroke).toBeVisible();
  await expect(arrow).toHaveAttribute("aria-pressed", "true");
  await setMedicalTheme(page, true);
  await page.screenshot({ path: testInfo.outputPath("desktop-tools-dark.png") });
  await modal.locator("[data-medical-close-board-editor]").click();
  await expect(modal).toBeHidden();
  expect(await readBoard()).toEqual(before);
});

test("a delayed first board load respects a newer dialog and can reopen", async ({ page }) => {
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  const editor = /\/medical-field-editor(?:\.fs-[a-f0-9]+)?\.mjs/;
  await page.route(editor, async route => { await pending; await route.continue(); });
  await openMedical(page);
  await page.locator('[data-medical-ops-tab="programs"]').click();
  await page.locator('[data-medical-open-program-detail="qa-design-case"]').click();
  const open = page.locator('[data-medical-board-edit-button="qa-design-case"]');
  const requested = page.waitForRequest(editor);
  await open.click();
  const request = await requested;
  const bank = page.locator(".medical-rtp-exercise-overlay-panel");
  try {
    await openProgramLibrary(page);
    await expect(bank).toBeVisible();
  } finally {
    release();
  }
  await page.evaluate(url => import(url).then(() => true), request.url());
  await expect(bank).toBeVisible();
  await expect(page.locator("body")).not.toHaveClass(/medical-board-editor-open/);
  await bank.locator("[data-medical-rtp-exercise-close]").click();
  await open.click();
  await expect(page.locator(".medical-board-editor-modal [data-session-tactical-canvas]")).toBeVisible();
});

test("Medical field editor uses IDP gestures without writing to IDP or changing a recommendation", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1180, height: 763 });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("request", req => {
    if (req.url().includes("/api/idp") && req.method() !== "GET") errors.push("Unexpected IDP write");
  });
  await openMedical(page);
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem("football-medical-team-v1")));
  const before = await read();
  await page.locator('[data-medical-ops-tab="programs"]').click();
  await page.locator('[data-medical-open-program-detail="qa-design-case"]').click();
  const open = page.locator('[data-medical-board-edit-button="qa-design-case"]');
  await open.click();
  const modal = page.locator(".medical-board-editor-modal");
  const canvas = modal.locator("[data-session-tactical-canvas]");
  const pitch = modal.locator("[data-session-tactical-pitch-mode]");
  for (const mode of ["goalkeeper", "attacking-half", "defending-half", "full", "full-wide"]) {
    await pitch.selectOption(mode);
    await expect(canvas.locator(".session-pitch-diagram")).toHaveClass(new RegExp("mode-" + mode));
  }
  const box = await canvas.boundingBox();
  const point = (x, y) => ({ x: box.width * x, y: box.height * y });
  const tool = name => modal.locator('[data-session-tactical-tool="' + name + '"]');
  await tool("blue-player").click();
  await canvas.dblclick({ position: point(.7, .25) });
  const player = canvas.locator(".session-tactical-blue-player");
  await player.click();
  const number = modal.locator("[data-idp-board-player-number]");
  await expect(number).toBeVisible();
  await number.fill("14");
  await number.press("Tab");
  await expect(player).toContainText("14");
  const start = await player.boundingBox();
  await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
  await page.mouse.down();
  await page.mouse.move(start.x + 65, start.y + 65, { steps: 6 });
  await page.mouse.up();
  expect((await player.boundingBox()).x).toBeGreaterThan(start.x + 10);
  await page.evaluate(async () => {
    const { renderMedicalTeamWorkspace } = await import("/src/modules/medical/medical-runtime-accessors.mjs");
    renderMedicalTeamWorkspace();
  });
  await expect(player).toContainText("14");
  await expect(modal).toBeVisible();
  await expect(modal.getByRole("group", { name: "Draw", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("drawing-tools.png") });
  for (const name of ["arrow", "run", "pass", "curve", "line", "dashed-line", "freehand", "zone", "dashed-zone", "ellipse"]) {
    await tool(name).click();
    await page.mouse.move(box.x + box.width * .17, box.y + box.height * .82);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * .6, box.y + box.height * .88, { steps: 8 });
    await page.mouse.up();
    await expect(canvas.locator('[data-session-tactical-element-id]').first()).toBeVisible();
    await expect(modal.locator("[data-idp-board-rendered-object-count]")).toHaveAttribute("data-idp-board-rendered-object-count", "3");
    await modal.locator("[data-session-delete-tactical-selected]").click();
  }
  await modal.locator("[data-session-add-tactical-frame]").click();
  await modal.locator("[data-session-tactical-frame-select]").selectOption({ index: 0 });
  await expect(modal.locator("output")).toHaveText("Frame 1 / 2");
  await modal.locator("[data-session-reset-tactical-animation]").click();
  await page.locator("[data-platform-confirm-ok]").click();
  await expect(modal.locator("output")).toHaveText("Frame 1 / 1");
  await modal.locator("[data-medical-close-board-editor]").click();
  await page.locator("[data-platform-confirm-ok]").click();
  await expect(modal).toBeHidden();
  await open.click();
  await expect(player).toHaveCount(0);
  expect((await read()).injuryPlans).toEqual(before.injuryPlans);
  expect((await read()).records).toEqual(before.records);
  expect(errors).toEqual([]);
});

async function expectDialogFits(page, dialog) {
  await expect(dialog).toBeVisible();
  const bounds = await dialog.boundingBox();
  const viewport = page.viewportSize();
  expect(bounds.x).toBeGreaterThanOrEqual(-1);
  expect(bounds.y).toBeGreaterThanOrEqual(-1);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(viewport.width + 1);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height + 1);
  expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  expect(await dialog.evaluate(node => {
    const rect = node.getBoundingClientRect();
    return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.bottom - 8));
  })).toBe(true);
  // Exercise both ends of the tab loop, not only initial focus.
  await expect.poll(() => dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  const focusable = dialog.locator('button:visible, input:visible, select:visible, textarea:visible, a[href]:visible, summary:visible').filter({ visible: true });
  const enabled = await focusable.evaluateAll(nodes => nodes.filter(node => !node.disabled && node.tabIndex >= 0).length);
  for (let index = 0; index <= enabled; index += 1) {
    await page.keyboard.press("Tab");
    expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
  }
  await page.keyboard.press("Shift+Tab");
  expect(await dialog.evaluate(node => node.contains(document.activeElement))).toBe(true);
}

test("Squad archive hides a Medical case, rehab and history until restoration without editing clinical data", async ({ page }) => {
  await openMedical(page, { severalPrograms: true });
  // Reports now reads the authorized active squad from the check-in service.
  // Supply its two read endpoints and derive membership from the synthetic Squad.
  const teamId = "00000000-0000-4000-8000-000000000301";
  const actor = await page.evaluate(() => {
    const store = window.platformAuthStore;
    const id = "00000000-0000-4000-8000-000000000302";
    const staff = { ...store.getCurrentUser(), id };
    window.platformAuthStore = { ...store, getAccessToken: async () => "qa.checkins" };
    store.writeUsers([staff, ...store.getUsers().filter(user => user.id !== id)]);
    store.setCurrentUser(id);
    window.dispatchEvent(new CustomEvent("platform:open-workspace", { detail: { workspaceId: "medical-team" } }));
    return { id, role: staff.role, status: staff.status };
  });
  expect(actor).toMatchObject({ role: "admin", status: "active" });
  await page.route("**/api/platform-identity", route => route.fulfill({ json: {
    ok: true, actor: { ...actor, profile: { primaryTeamId: teamId } },
    scope: { teams: [{ id: teamId, slug: "north-carolina-courage", status: "active" }] },
  } }));
  await page.route("**/api/medical?view=wellness-body-checkins*", async route => {
    expect(route.request().method()).toBe("GET");
    expect(new URL(route.request().url()).searchParams.get("teamId")).toBe(teamId);
    const queue = await page.evaluate(() => JSON.parse(localStorage.getItem("football-player-profiles-v1")).players
      .map(({ id, name }) => ({ playerId: id, playerName: name, since: "2026-08-10", days: [] })));
    await route.fulfill({ json: { ok: true, teamId, today: "2026-09-08", from: "2026-08-10", queue } });
  });
  const read = () => page.evaluate(() => localStorage.getItem("football-medical-team-v1"));
  const clinical = await read();
  const updateSquad = archive => page.evaluate(archive => {
    const key = "football-player-profiles-v1";
    const state = JSON.parse(localStorage.getItem(key));
    if (archive) {
      const player = state.players.shift();
      state.archivedPlayers = [{ ...player, archivedAt: "2026-09-08T16:00:00Z", archiveVersion: 1 }];
      state.selectedPlayerId = state.players[0].id;
    } else {
      const [player] = state.archivedPlayers.splice(0);
      state.players.unshift({ ...player, archivedAt: "", archiveVersion: 2 });
    }
    localStorage.setItem(key, JSON.stringify(state));
    window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", { detail: { readKeys: [key] } }));
  }, archive);
  const roster = page.locator('[data-medical-roster-row="qa-design-0"]');
  await expect(roster).toBeVisible();
  await updateSquad(true);
  await expect(roster).toHaveCount(0);
  const shell = page.locator(".medical-shell");
  for (const tab of ["cases", "programs", "season", "history"]) {
    await page.locator('[data-medical-ops-tab="' + tab + '"]').click();
    await expect(shell).not.toContainText("Design Player 1");
    await expect(shell).toContainText("Design Player 2");
  }
  expect(await read()).toBe(clinical);
  await updateSquad(false);
  await expect(page.locator('.medical-history-entry[data-medical-select-player="qa-design-0"]').first()).toBeVisible();
  await page.locator('[data-medical-ops-tab="season"]').click();
  await expect(page.locator('[data-medical-wellness-team="checkins"]')).toContainText("Design Player 1");
  await page.locator('[data-medical-ops-tab="availability"]').click();
  await expect(roster).toBeVisible();
  expect(await read()).toBe(clinical);
});

test("Medical History reveals only dates with visible entries across pages", async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 840 });
  await openMedical(page, { longHistory: true });
  await page.locator('[data-medical-ops-tab="history"]').click();
  const rows = page.locator("[data-medical-history-row]:visible");
  const dates = page.locator(".medical-history-day time:visible");
  await expect(rows).toHaveCount(25);
  await expect(dates).toHaveCount(5);
  const history = page.locator(".medical-report-history");
  const more = history.locator("[data-medical-history-show-more]");
  for (const width of [1418, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await history.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    const button = await more.boundingBox();
    expect(button.x + button.width).toBeLessThanOrEqual(width);
  }
  await more.click();
  await expect(rows).toHaveCount(31);
  await expect(dates).toHaveCount(7);
  await expect(page.locator("[data-medical-history-page-status]")).toHaveText("Showing 31 of 31");
  expect(await history.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
  await expectPageFits(page);
});

test("Medical History summary starts today independently of Availability and retains its date through Recovery", async ({ page }) => {
  await openMedical(page);
  const availabilityDate = page.locator("[data-medical-date-picker]");
  const reportDate = page.getByLabel("Report date", { exact: true });
  const history = page.locator('[data-medical-ops-tab="history"]');
  const availability = page.locator('[data-medical-ops-tab="availability"]');
  await availabilityDate.fill("2026-09-01");
  await history.click();
  await expect(reportDate).toHaveValue("2026-09-08");
  await expect(page.locator(".medical-report-coverage")).toContainText("6 of");
  await reportDate.fill("2026-08-31");
  await expect(page.locator(".medical-report-coverage")).toContainText("0 of");
  await reportDate.fill("2026-09-07");
  await expect(page.locator(".medical-report-coverage")).toContainText("1 of");
  await page.locator('[data-medical-subtab="recovery"]').click();
  await page.getByRole("button", { name: "Back to history" }).click();
  await expect(reportDate).toHaveValue("2026-09-07");
  await reportDate.fill("");
  await expect(reportDate).toHaveValue("2026-09-08");
  await reportDate.fill("2026-09-06");
  await availability.click();
  await expect(availabilityDate).toHaveValue("2026-09-01");
  await page.clock.setFixedTime(new Date("2026-09-09T16:00:00Z"));
  await history.click();
  await expect(reportDate).toHaveValue("2026-09-09");
  await page.locator("[data-medical-remaining]").click();
  await expect(availabilityDate).toHaveValue("2026-09-09");
});

for (const width of [1418, 820, 390, 320]) {
  test(`Medical History places availability, participation and plans below search at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 });
    await openMedical(page, { photoPath: "/assets/pwa/icon-192.png" });
    const clinicalData = () => page.evaluate(() => {
      const { records, injuryPlans } = JSON.parse(localStorage.getItem("football-medical-team-v1"));
      return { records, injuryPlans };
    });
    const before = await clinicalData();
    const playerCount = await page.locator(".medical-position-overview .medical-roster-row").count();
    await page.getByRole("button", { name: "Reports", exact: true }).click();
    const reports = page.locator("[data-medical-reports-workspace]");
    const navigation = page.locator(".medical-navigation-row");
    const tabs = navigation.getByRole("navigation", { name: "Medical operations tabs" });
    await expect(page.getByRole("heading", { name: "Reports", exact: true })).toHaveCount(0);
    await expect(navigation.locator(".medical-submenu")).toHaveCount(0);
    await expect(tabs.getByRole("button")).toHaveText(["Availability", "Inbox", "Cases", "Rehab", "Reports", "History"]);
    await expect(tabs.locator('[aria-pressed="true"]')).toHaveText("Reports");
    await expect(page.locator('[data-medical-wellness-team="checkins"]')).toHaveCount(1);
    await expect(reports).toHaveCount(0);
    await expect(navigation.getByRole("button", { name: "Recovery", exact: true })).toHaveCount(0);
    const history = tabs.getByRole("button", { name: "History", exact: true });
    await expect(history).toBeInViewport({ ratio: 1 });
    expect((await navigation.boundingBox()).height).toBeLessThanOrEqual((await history.boundingBox()).height + 1);
    await history.click();
    await expect(tabs.locator('[aria-pressed="true"]')).toHaveText("History");
    await expect(page.locator('[data-medical-wellness-team="checkins"]')).toHaveCount(0);
    await expect(page.locator("#medicalHistoryFilterForm + [data-medical-reports-workspace] + [data-medical-history-table]")).toBeVisible();
    await expect(reports.locator(".medical-report-avatar img")).toHaveAttribute("alt", "Design Player 1");
    await expect(reports.locator(".medical-report-columns span")).toHaveText(["Recommendation", "Load", "Players"]);
    await expect(reports.locator(".medical-report-section")).toHaveCount(3);
    await expect(reports.locator(".medical-report-coverage")).toContainText(`6 of ${playerCount} players`);
    await expect(reports.locator(".medical-report-daily .medical-metric-card")).toHaveCount(4);
    await expect(reports.locator(".medical-report-participation .medical-metric-card")).toHaveCount(2);
    await expect(reports).toContainText("Not set is not an absence");
    await expect(reports).toContainText("Not a return-to-play clearance");
    await expect(reports.locator(".medical-report-details")).not.toHaveAttribute("open", "");
    for (const dark of [false, true]) {
      await setMedicalTheme(page, dark);
      expect(await reports.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
      await expectPageFits(page);
      const plans = await reports.locator(".medical-report-plans").boundingBox();
      const availability = await reports.locator(".medical-report-availability").boundingBox();
      if (width === 1418) {
        expect(plans.y).toBeCloseTo(availability.y);
        expect(plans.x).toBeGreaterThan(availability.x + availability.width - 1);
        await expect(reports.locator(".medical-report-ring")).toBeVisible();
      } else {
        expect(plans.y).toBeGreaterThan(availability.y + availability.height);
      }
      await expectShadowFreeControls(reports);
      await page.screenshot({ path: testInfo.outputPath(`reports-${width}-${dark ? "dark" : "light"}.png`), fullPage: true });
    }
    await setMedicalTheme(page, false);
    await reports.getByLabel("Report date", { exact: true }).fill("2026-09-07");
    await expect(reports.locator("#medical-report-day-title")).toHaveText("Mon 7 Sept");
    await expect(reports.locator(".medical-report-period").first()).toContainText("September 2026");
    await expect(reports.locator(".medical-report-period").first()).toContainText("Tue 8 Sept");
    await expect(reports.locator(".medical-report-period").last()).toContainText("Mon 7 Sept");
    await page.screenshot({ path: testInfo.outputPath(`reports-${width}-missing.png`), fullPage: true });
    const details = reports.locator(".medical-report-details");
    await details.locator("summary").focus();
    await page.keyboard.press("Enter");
    await expect(details).toHaveAttribute("open", "");
    await expect(details.getByText("Elapsed plan days", { exact: true })).toBeVisible();
    await expectPageFits(page);
    await reports.getByRole("button", { name: "Open Design Player 1 medical profile", exact: true }).click();
    await expect(page.locator(".medical-modal-card")).toBeVisible();
    await page.locator(".medical-modal-close").click();
    await reports.locator("[data-medical-remaining]").click();
    await expect(page.locator("[data-medical-availability-workspace] [data-medical-date-picker]")).toHaveValue("2026-09-07");
    await expect(tabs.locator('[aria-pressed="true"]')).toHaveText("Availability");
    expect(await clinicalData()).toEqual(before);
  });
}

test("Medical player History compares participation, filters notes and keeps archiving deliberate", async ({ page }, testInfo) => {
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 1470, height: 763 });
  await openMedical(page, { longHistory: true });
  await page.evaluate(() => {
    const key = "football-medical-team-v1";
    const data = JSON.parse(localStorage.getItem(key));
    const record = data.records.find(row => row.id === "qa-design-rec-0");
    for (let day = 10; day < 25; day++) data.records.push({
      ...record, id: "history-" + day, date: "2026-08-" + day, status: "controlled", participation: 50, actualParticipation: 0,
      comment: day === 24 ? "Individual session " + "synthetic".repeat(20) : "",
      archivedAt: day === 10 ? "2026-08-11T00:00:00Z" : null,
    });
    localStorage.setItem(key, JSON.stringify(data));
    window.dispatchEvent(new CustomEvent("footballscience:central-state-partial", { detail: { readKeys: [key] } }));
  });
  const records = () => page.evaluate(() => JSON.parse(localStorage.getItem("football-medical-team-v1")).records);
  const before = await records();
  const dialog = page.locator(".medical-player-dialog");
  const history = dialog.getByRole("article", { name: "Medical Log" });
  const open = async id => {
    await page.locator(`[data-medical-roster-row="qa-design-${id}"] .medical-roster-player-cell`).click();
    await dialog.getByRole("tab", { name: "History" }).click();
  };
  await open(0);
  await expect(dialog.locator(".medical-modal-current")).toHaveCount(0);
  const rows = history.locator(".medical-log-item:visible");
  const search = history.getByRole("searchbox");
  const month = history.getByRole("combobox");
  expect(await search.evaluate(input => parseFloat(getComputedStyle(input).paddingLeft))).toBeGreaterThan(30);
  await expect(rows).toHaveCount(20);
  await expect(history.locator(".history-counts")).toContainText("1 archived");
  await expect(rows.first().locator("time")).toHaveText("8 Sept 2026");
  await expect(rows.first().locator(".is-missing")).toContainText("Not logged");
  await expect(history.locator(".medical-log-delete:visible")).toHaveCount(0);
  for (const width of [1470, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    await setMedicalTheme(page, width === 820 || width === 320);
    await expectDialogFits(page, dialog);
    const list = history.locator(".medical-log-list");
    await list.evaluate(node => { node.scrollTop = 0; });
    expect(await list.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`log-${width}.png`), animations: "disabled" });
    const searchTop = (await search.boundingBox()).y;
    await rows.last().locator("summary").click();
    await expect(rows.last().locator(".medical-log-delete")).toBeVisible();
    await expect(search).toBeInViewport();
    await month.selectOption("2026-08");
    await expect(rows).toHaveCount(14);
    await search.fill("INDIVIDUAL session");
    await expect(rows).toHaveCount(1);
    expect(Math.abs((await search.boundingBox()).y - searchTop)).toBeLessThanOrEqual(1);
    await expect(rows.locator(".history-amount").last()).toHaveText("Actual0%");
    await rows.locator("summary").click();
    await expect(rows.locator(".history-detail")).toContainText("Individual session");
    expect(await list.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`log-detail-${width}.png`), animations: "disabled" });
    await rows.locator(".medical-log-delete").click();
    await expect(page.locator(".platform-confirm-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(rows.locator(".medical-log-delete")).toBeFocused();
    await rows.locator("summary").click();
    await search.fill("no matches");
    await history.getByRole("button", { name: "Clear filters" }).click();
    await expect(rows).toHaveCount(20);
    await expect(search).toBeFocused();
    await rows.last().locator("summary").click();
    await list.evaluate(node => { node.scrollTop = 0; });
  }
  await search.fill("individual");
  await dialog.locator(".medical-modal-close").click();
  await open(25);
  await expect(search).toHaveValue("");
  await expect(rows).toHaveCount(6);
  await expect(history).not.toContainText("Individual session");
  expect(await records()).toEqual(before);
});

test("Medical Profile keeps today separate from history and links to the player's own plan", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await openMedical(page, { longHistory: true });
  await page.locator('[data-medical-roster-row="qa-design-0"] .medical-roster-player-cell').click();
  const dialog = page.locator(".medical-player-dialog");
  const profile = dialog.getByRole("tab", { name: "Medical Profile" });
  await profile.click();
  const panel = dialog.getByRole("tabpanel");
  await expect(panel.locator(".medical-profile-summary-grid")).toContainText("8 Sept 2026");
  await expect(panel.locator(".profile-active-plan")).toContainText("Overdue");
  await expect(panel.locator(".profile-log-entry")).toHaveCount(3);
  await expect(panel.locator(".profile-log-entry[open]")).toHaveCount(1);
  for (const width of [1470, 820, 390, 320]) {
    await page.setViewportSize({ width, height: 763 });
    await setMedicalTheme(page, width === 820 || width === 320);
    const marker = await panel.locator(".profile-availability").evaluate(node => ({
      dot: getComputedStyle(node, "::before").backgroundColor,
      background: getComputedStyle(node).backgroundColor,
    }));
    expect(marker.background).toBe("rgba(0, 0, 0, 0)");
    if (width === 1470) expect(marker.dot).toBe("rgb(166, 63, 53)");
    expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath(`profile-${width}.png`), animations: "disabled" });
  }
  const entry = panel.locator(".profile-log-entry").nth(1);
  await entry.locator("summary").click();
  await expect(entry.locator(".medical-log-delete")).toBeVisible();
  await panel.getByRole("button", { name: "Full history" }).click();
  await expect(dialog.getByRole("tab", { name: "History" })).toBeFocused();
  await expect(panel.locator(".medical-log-item")).toHaveCount(6);
  await profile.click();
  await panel.getByRole("button", { name: "View rehab" }).click();
  await expect(panel).toContainText("Controlled strength exercise");
  await profile.click();
  await panel.getByRole("button", { name: "Open plan" }).click();
  await expect(panel.locator("#medicalInjuryPlanForm")).toBeVisible();
  await dialog.locator(".medical-modal-close").click();
  await page.setViewportSize({ width: 1180, height: 763 });
  await setMedicalTheme(page, false);
  await page.locator('[data-medical-roster-row="qa-design-25"] .medical-roster-player-cell').click();
  await profile.click();
  await expect(panel.locator(".profile-active-plan")).toContainText("No active plan");
  await expect(panel).not.toContainText("Sign-offs");
  await page.screenshot({ path: testInfo.outputPath("profile-no-plan.png"), animations: "disabled" });
  await panel.getByRole("button", { name: "Manage plans" }).click();
  await expect(panel.locator("#medicalInjuryPlanForm")).toBeVisible();
});

test("Medical player close button uses one centered icon and a stable touch target", async ({ page }, testInfo) => {
  await openMedical(page);
  for (const width of [1418, 390]) {
    await page.setViewportSize({ width, height: 766 });
    await page.locator('.medical-roster-row[data-medical-select-player="qa-design-0"] .medical-roster-player-cell').click();
    const dialog = page.locator(".medical-modal-card");
    const close = dialog.locator(".medical-modal-close");
    for (const tab of ["availability", "profile", "plan", "rehab", "history"]) {
      await dialog.locator(`[data-medical-modal-tab="${tab}"]`).click();
      await expect(close).toHaveAttribute("aria-label", "Close recommendation");
      const geometry = await close.evaluate(button => {
        const icon = button.querySelector("span");
        const rect = button.getBoundingClientRect(), glyph = icon.getBoundingClientRect();
        return {
          width: rect.width, height: rect.height,
          centered: Math.abs(rect.x + rect.width / 2 - glyph.x - glyph.width / 2) < 1 && Math.abs(rect.y + rect.height / 2 - glyph.y - glyph.height / 2) < 1,
          strokes: [button, icon].flatMap(node => ["::before", "::after"].map(pseudo => getComputedStyle(node, pseudo).content)),
          mask: getComputedStyle(icon).maskImage,
        };
      });
      expect(geometry.width).toBeGreaterThanOrEqual(44);
      expect(geometry.height).toBeGreaterThanOrEqual(44);
      expect(geometry.centered).toBe(true);
      expect(geometry.strokes).toEqual(["none", "none", "none", "none"]);
      expect(geometry.mask).toContain("/icons/x.svg");
    }
    await page.screenshot({ path: testInfo.outputPath(`medical-close-${width}.png`) });
    await page.keyboard.press("Tab");
    await close.focus();
    await expect(close).toHaveCSS("outline-style", "solid");
    await close.press("Enter");
    await expect(dialog).toHaveCount(0);
  }
});

async function expectSameRow(left, right) {
  const a = await left.boundingBox();
  const b = await right.boundingBox();
  expect(a.x + a.width).toBeLessThanOrEqual(b.x + 1);
  expect(Math.min(a.y + a.height, b.y + b.height)).toBeGreaterThan(Math.max(a.y, b.y));
}

for (const width of [1470, 820, 390, 320]) {
  test(`Medical library and tool dialogs remain usable at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height: 700 });
    await openMedical(page);
    await page.locator('[data-medical-ops-tab="programs"]').click();
    await page.locator('[data-medical-subtab="rtp-library"]').click();
    const guideTrigger = page.locator('[data-medical-open-rtp-profile="hamstring-strain"]').first();
    await guideTrigger.click();
    const guide = page.locator("#medical-rtp-profile-dialog");
    await expectDialogFits(page, guide);
    for (const group of await guide.locator("[data-medical-rtp-guide-group]").evaluateAll(nodes => nodes.map(node => node.dataset.medicalRtpGuideGroup))) {
      await guide.locator(`[data-medical-rtp-guide-group="${group}"]`).click();
      const panel = guide.locator(`[data-medical-rtp-guide-group-panel="${group}"]`);
      await expect(panel).toBeVisible();
      await expect(panel.locator(".medical-rtp-guide-group-heading, .medical-rtp-profile-summary h3")).toHaveCount(0);
      expect(await guide.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
      await page.screenshot({ path: testInfo.outputPath(`guide-${group}.png`), animations: "disabled" });
    }
    await setMedicalTheme(page, true);
    await expect(guide).toHaveCSS("background-color", panelColor(true));
    await expect(guide).toHaveCSS("box-shadow", "none");
    await expectShadowFreeControls(guide);
    const selected = guide.locator('[data-medical-rtp-guide-group][aria-pressed="true"]');
    await expect(selected).toHaveCSS("background-color", midnattColor("selected"));
    await page.screenshot({ path: testInfo.outputPath("guide-dark.png"), animations: "disabled" });
    await setMedicalTheme(page, false);
    await page.keyboard.press("Escape");
    await expect(guide).toBeHidden();
    await expect(guideTrigger).toBeFocused();
    await page.locator("[data-medical-open-rtp-guide-draft]").click();
    const template = page.locator("#medical-rtp-guide-draft-dialog");
    await expectDialogFits(page, template);
    await expectSameRow(template.locator("header h3"), template.locator("button[data-medical-close-rtp-guide-draft]"));
    await page.screenshot({ path: testInfo.outputPath("guide-template.png"), animations: "disabled" });
    await template.locator("button[data-medical-close-rtp-guide-draft]").click();

    await page.locator('[data-medical-ops-tab="programs"]').click();
    await page.locator('[data-medical-select-board-plan="qa-design-case"]').click();
    await openProgramLibrary(page);
    const bank = page.locator(".medical-rtp-exercise-overlay-panel");
    await expectDialogFits(page, bank);
    await expect(bank.locator(".medical-rtp-exercise-catalog-card").first()).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("exercise-bank.png"), animations: "disabled" });
    await bank.locator("[data-medical-rtp-exercise-close]").click();
    await page.locator('[data-medical-board-edit-button="qa-design-case"]').click();
    const board = page.locator(".medical-board-editor-modal");
    await expectDialogFits(page, board);
    await expect(board.locator("[data-session-tactical-canvas]")).toBeVisible();
    await expect(board.locator('rect.session-tactical-dashed-zone[data-session-tactical-element-id="qa-zone"]')).toHaveCount(1);
    await expect(board.locator('rect.session-tactical-hit-target[data-session-tactical-element-id="qa-zone"]')).toHaveCount(1);
    await board.getByRole("button", { name: "Player exercises", exact: true }).click();
    await expect(board.getByText("Controlled strength exercise", { exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("field-board.png"), animations: "disabled" });
    await board.locator("[data-medical-close-board-editor]").click();
    await expect(board).toBeHidden();
    await expectPageFits(page);
  });
}

async function expectPageFits(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
}

for (const width of [1418, 1180, 1001, 1000, 821, 820, 390, 320]) {
  test(`Medical exercise bank toolbar and cards stay clear at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await openMedical(page);
    await page.locator('[data-medical-ops-tab="programs"]').click();
    await page.locator(".medical-programs-resource-bar [data-medical-rtp-exercise-open]").click();
    const bank = page.locator(".medical-rtp-exercise-overlay-panel");
    const stored = await page.evaluate(() => localStorage.getItem("football-medical-team-v1"));
    const search = bank.getByRole("searchbox", { name: "Search exercises" });
    const target = bank.getByLabel("Player / injury");
    const gallery = bank.getByRole("radio", { name: "Gallery view" });
    const list = bank.getByRole("radio", { name: "List view" });
    const scroller = bank.locator("[data-medical-rtp-exercise-overlay-body]");
    await expect(gallery).toBeChecked();
    await expect(bank.locator("[data-exercise-format-count]")).toHaveText(["72", "46", "26"]);
    for (const dark of [false, true]) {
      await setMedicalTheme(page, dark);
      await expectDialogFits(page, bank);
      const searchBox = await search.boundingBox();
      const targetBox = await target.boundingBox();
      if (width > 820) expect(Math.abs(searchBox.y - targetBox.y)).toBeLessThanOrEqual(2);
      else expect(targetBox.y).toBeGreaterThanOrEqual(searchBox.y + searchBox.height);
      await expect(bank.locator(".medical-exercise-search-field img")).toBeVisible();
      const poster = bank.locator(".medical-rtp-exercise-catalog-card > .medical-exercise-media").first();
      const bounds = await poster.boundingBox();
      expect(Math.abs(bounds.width / bounds.height - 16 / 9)).toBeLessThan(0.02);
      expect(bounds.width).toBeGreaterThan(180);
      await expect(poster.locator(".medical-exercise-media-caption")).toBeHidden();
      await scroller.evaluate(node => { node.scrollTop = 0; });
      await expect.poll(() => poster.locator("img").evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`exercise-bank-${width}-${dark ? "dark" : "light"}.png`) });
    }
    await target.selectOption("qa-design-case");
    await scroller.evaluate(node => { node.scrollTop = node.scrollHeight; });
    await search.fill("step-down");
    expect(await scroller.evaluate(node => node.scrollTop)).toBe(0);
    await bank.getByLabel("Body area", { exact: true }).selectOption("knee");
    await expect(bank.locator("[data-exercise-format-count]")).toHaveText(["1", "1", "0"]);
    await gallery.press("ArrowRight");
    await expect(list).toBeChecked();
    expect((await bank.locator(".medical-rtp-exercise-catalog-card:visible > .medical-exercise-media").boundingBox()).width).toBeLessThan(150);
    await expect(bank.locator("[data-medical-rtp-exercise-count]")).toHaveText("1");
    await bank.getByRole("button", { name: "View Single-leg squat / step-down control", exact: true }).press("Enter");
    await expectSameRow(bank.getByRole("button", { name: "Back to exercises" }), bank.locator(".medical-exercise-detail-heading h3"));
    await expect(search).toBeHidden();
    await expect(target).toHaveValue("qa-design-case");
    await expect(bank.locator(".medical-exercise-detail-notes [data-medical-exercise-target]")).toBeVisible();
    const choice = await bank.getByRole("button", { name: "Choose for program" }).boundingBox();
    const selectedProgram = await target.boundingBox();
    expect(Math.abs(selectedProgram.width - choice.width)).toBeLessThanOrEqual(1);
    expect(selectedProgram.y + selectedProgram.height).toBeLessThanOrEqual(choice.y);
    await bank.getByRole("button", { name: "Back to exercises", exact: true }).click();
    await expect(search).toHaveValue("step-down");
    await expect(list).toBeChecked();
    await expect(bank.getByRole("button", { name: "View Single-leg squat / step-down control", exact: true })).toBeFocused();
    await search.fill("knee step down");
    await expect(bank.locator("[data-medical-rtp-exercise-count]")).toHaveText("1");
    await search.fill("no-such-exercise-qa");
    await expect(bank.locator("[data-medical-rtp-exercise-empty]")).toBeVisible();
    await bank.getByRole("button", { name: "Clear filters" }).click();
    await expect(search).toBeFocused();
    await expect(search).toHaveValue("");
    await expect(bank.getByLabel("Body area", { exact: true })).toHaveValue("all");
    await expect(target).toHaveValue("qa-design-case");
    await expect(bank.locator("[data-medical-rtp-exercise]:visible")).toHaveCount(72);
    await bank.getByRole("radio", { name: "Clinical plans" }).check();
    await expect(bank.locator("[data-medical-rtp-exercise]:visible")).toHaveCount(26);
    await bank.getByRole("button", { name: "Clear filters" }).click();
    await expect(bank.getByRole("radio", { name: "All", exact: true })).toBeChecked();
    await expect(list).toBeChecked();
    await gallery.check();
    const last = bank.locator("[data-medical-exercise-detail]").last();
    await last.scrollIntoViewIfNeeded();
    const before = await scroller.evaluate(node => node.scrollTop);
    expect(before).toBeGreaterThan(0);
    await last.click();
    await expect(bank.locator("[data-medical-exercise-details]")).toContainText("Individual clinical plan");
    await bank.getByRole("button", { name: "Back to exercises", exact: true }).click();
    await expect(last).toBeFocused();
    expect(Math.abs(await scroller.evaluate(node => node.scrollTop) - before)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => localStorage.getItem("football-medical-team-v1"))).toBe(stored);
  });
}

for (const width of [1418, 820, 390, 320]) {
  test(`Medical History search stays last and works at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await openMedical(page, { photoPath: "/assets/pwa/icon-192.png" });
    const historyTab = page.locator('[data-medical-ops-tab="history"]');
    await historyTab.click();
    const history = page.getByRole("region", { name: "Medical history", exact: true });
    await expect(history.locator(":scope > header")).toHaveCount(0);
    await expect(history.locator(":scope > :first-child")).toHaveId("medicalHistoryFilterForm");
    const groups = history.locator(".medical-history-day:visible");
    await expect(groups).toHaveCount(2);
    await expect(groups.first().locator("time")).toHaveText("Tue 8 Sept 2026");
    await expect(groups.first().locator(".medical-report-avatar img")).toHaveAttribute("alt", "Design Player 1");
    for (const dark of [false, true]) {
      await setMedicalTheme(page, dark);
      await expectShadowFreeControls(history);
      await expectPageFits(page);
      await page.screenshot({ path: testInfo.outputPath(`history-all-${width}-${dark ? "dark" : "light"}.png`) });
    }
    await setMedicalTheme(page, false);
    const form = page.locator("#medicalHistoryFilterForm");
    const input = form.locator("[data-medical-history-search]");
    const search = form.getByRole("button", { name: "Search", exact: true });
    await expect(form.getByRole("button").last()).toHaveClass("medical-ops-history-search-button");
    await expect(form.locator(".medical-player-search-icon")).toHaveCSS("mask-image", /search\.svg/);
    const playerBox = await form.locator("[data-medical-history-player-filter]").boundingBox();
    const buttonBox = await search.boundingBox();
    const formBox = await form.boundingBox();
    if (width > 900) expect(buttonBox.x).toBeGreaterThanOrEqual(playerBox.x + playerBox.width);
    else expect(buttonBox.y).toBeGreaterThan(playerBox.y);
    expect(formBox.x + formBox.width - buttonBox.x - buttonBox.width).toBeLessThan(16);
    await input.fill("Design Player 2");
    await search.click();
    const squad = history.locator("[data-medical-reports-workspace]");
    await expect(squad).toBeHidden();
    const toggle = history.getByText("Squad summary", { exact: true });
    await toggle.click();
    await expect(squad).toBeVisible();
    await squad.getByLabel("Report date").fill("2026-09-07");
    await expect(squad.getByLabel("Report date")).toBeVisible();
    await expect(squad.getByLabel("Report date")).toHaveValue("2026-09-07");
    await toggle.click();
    await expect(page.locator("[data-medical-history-row]:visible")).toHaveCount(1);
    await expect(page.locator("[data-medical-history-row]:visible")).toContainText("Design Player 2");
    await expect(form.getByRole("button", { name: "Clear filters" })).toBeVisible();
    await search.hover();
    // Compare all three positions in one frame, even during a view transition.
    const [recoveryBox, resetBox, filteredSearchBox] = await form.getByRole("button").evaluateAll(buttons =>
      buttons.map(button => button.getBoundingClientRect().toJSON()));
    expect(recoveryBox.x + recoveryBox.width).toBeLessThanOrEqual(resetBox.x);
    expect(resetBox.x + resetBox.width).toBeLessThanOrEqual(filteredSearchBox.x);
    expect(resetBox.y).toBeCloseTo(filteredSearchBox.y, 0);
    expect(await form.getByRole("button").evaluateAll(buttons =>
      buttons.every(button => button.scrollWidth <= button.clientWidth + 1))).toBe(true);
    await expectPageFits(page);
    await page.screenshot({ path: testInfo.outputPath(`history-${width}.png`) });
    await history.getByRole("button", { name: "Recovery", exact: true }).click();
    await expect(historyTab).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-medical-recovery-mode="full"]')).toBeAttached();
    await expect(history).toHaveCount(0);
    await expectPageFits(page);
    await page.getByRole("button", { name: "Back to history", exact: true }).click();
    await expect(input).toHaveValue("Design Player 2");
    await expect(page.locator("[data-medical-history-row]:visible")).toHaveCount(1);
    await input.fill("no matching player");
    await input.press("Enter");
    await expect(page.locator("[data-medical-history-row]:visible")).toHaveCount(0);
    await expect(groups).toHaveCount(0);
    await history.getByRole("button", { name: "Clear filters" }).click();
    await expect(history.locator("[data-medical-reports-workspace]")).toBeVisible();
    await expect(groups).toHaveCount(2);
    await history.locator("[data-medical-history-date-filter]").selectOption("2026-09-01");
    await expect(groups).toHaveCount(1);
    await groups.first().locator("[data-medical-history-row]").click();
    await expect(page.locator(".medical-modal-card")).toContainText("Design Player 1");
  });
}

for (const width of [1418, 390]) {
  test(`Medical Library browses by body area and opens a guide at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await openMedical(page);
    const stored = await page.evaluate(() => localStorage.getItem("football-medical-team-v1"));
    await page.locator('[data-medical-ops-tab="programs"]').click();
    await page.locator('[data-medical-subtab="rtp-library"]').click();
    const library = page.locator("[data-medical-rtp-library]");
    await expect(library.locator(":scope > header")).toHaveCount(0);
    const tools = library.getByRole("form", { name: "Injury guides" });
    await expect(tools.getByRole("button", { name: "Guide template" })).toBeVisible();
    await expect(tools.getByRole("button", { name: "Player programs" })).toBeVisible();
    await expect(library.locator(".medical-player-search-icon")).toHaveCSS("mask-image", /search\.svg/);
    await library.getByLabel("Body area", { exact: true }).selectOption("knee");
    const cards = library.locator("[data-medical-rtp-profile]:visible");
    expect(await cards.count()).toBeGreaterThan(0);
    expect(await cards.evaluateAll(nodes => nodes.every(node => node.dataset.bodyGroup.split("|").includes("knee")))).toBe(true);
    await expect(library.locator(".medical-rtp-common-guides")).toBeHidden();
    await library.locator("[data-medical-rtp-library-search]").fill("ACL");
    await cards.first().getByRole("button").click();
    const dialog = page.locator("#medical-rtp-profile-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('[data-medical-rtp-guide-group="decision"]')).toHaveText("Overview");
    await expect(dialog.getByRole("heading", { name: "Red flags" })).toBeVisible();
    await dialog.getByText("Exercise starters", { exact: true }).click();
    await expect(dialog.locator(".rehab-guide-starters .medical-rtp-exercise-card").first()).toBeVisible();
    await dialog.getByRole("button", { name: "On the pitch", exact: true }).click();
    await expect(dialog.locator('[data-medical-rtp-guide-group-panel="field"]')).toBeVisible();
    await page.keyboard.press("Escape");
    await library.getByRole("button", { name: "Clear filters", exact: true }).click();
    await expect(library.getByLabel("Body area", { exact: true })).toHaveValue("all");
    await expect(library.locator("[data-medical-rtp-library-search]")).toBeFocused();
    await expect(cards).toHaveCount(24);
    await library.locator("[data-medical-rtp-library-more]").click();
    await expect(cards).toHaveCount(48);
    await expectPageFits(page);
    await library.locator(".medical-rtp-library-toolbar").scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`library-${width}.png`) });
    await library.locator("[data-medical-rtp-library-search]").fill("zzzzunmatched");
    await expect(cards).toHaveCount(0);
    await expect(library.locator("[data-medical-rtp-library-empty]")).toBeVisible();
    await library.getByRole("button", { name: "Player programs", exact: true }).click();
    await expect(page.getByRole("article", { name: "Player programs", exact: true })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("football-medical-team-v1"))).toBe(stored);
  });
}

for (const width of [1418, 390]) {
  test(`Medical guided RTP workflow assigns, edits and retains exercises at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 850 });
    await openMedical(page);
    const readPlan = () => page.evaluate(() => JSON.parse(localStorage.getItem("football-medical-team-v1")).injuryPlans.find(plan => plan.id === "qa-design-case"));
    const before = await readPlan();
    await page.locator('[data-medical-ops-tab="programs"]').click();
    await page.locator('[data-medical-open-program-detail="qa-design-case"]').click();
    const panel = page.locator('[data-medical-rehab-program-panel="qa-design-case"]');
    await expect(panel.locator(".medical-program-workflow")).toBeVisible();
    await openProgramLibrary(page);
    const bank = page.locator(".medical-rtp-exercise-overlay-panel");
    await expect(bank.getByLabel("Player / injury")).toHaveValue("qa-design-case");
    await bank.getByRole("radio", { name: "Videos" }).check();
    await expect(bank.locator("[data-medical-rtp-exercise]:visible")).toHaveCount(46);
    await page.screenshot({ path: testInfo.outputPath(`rtp-bank-${width}.png`) });
    await bank.getByRole("searchbox", { name: "Search exercises" }).fill("step-down");
    await expect(bank.locator("[data-medical-rtp-exercise]:visible")).toHaveCount(1);
    await bank.getByRole("button", { name: "View Single-leg squat / step-down control", exact: true }).click();
    await expect(bank.getByRole("heading", { name: "Single-leg squat / step-down control" })).toBeVisible();
    await expect(bank.locator("[data-medical-exercise-details] [data-medical-exercise-play]")).toHaveAttribute("data-medical-exercise-play", "single-leg-step-down-control");
    await page.screenshot({ path: testInfo.outputPath(`rtp-exercise-${width}.png`) });
    await bank.getByRole("button", { name: "Choose for program", exact: true }).click();
    await expect(bank).toBeHidden();
    expect(await readPlan()).toEqual(before);
    const form = panel.locator("[data-medical-board-exercise-form]");
    await expect(form.locator('[name="title"]')).toHaveValue("Single-leg squat / step-down control");
    await expect(form.locator('[name="dose"]')).toHaveValue("");
    await expect(form.locator('[name="dose"]')).toBeFocused();
    await expect(form.locator('[name="focusArea"]')).toHaveValue("general");
    await form.locator('[name="dose"]').fill("2 x 5");
    await form.locator('[name="detail"]').fill("QA only: clinician-reviewed dose");
    await form.getByRole("button", { name: "Add to program", exact: true }).click();
    await expect(panel.locator(".medical-rehab-program-row")).toHaveCount(2);
    await expect(panel.locator(".medical-rehab-program-row").last()).toContainText("Rehab / General");
    await expect(page.locator(".medical-board-editor-overlay:visible")).toHaveCount(0);
    await panel.getByRole("button", { name: "Edit Single-leg squat / step-down control", exact: true }).click();
    await expect(form.locator('[name="dose"]')).toHaveValue("2 x 5");
    await form.locator('[name="dose"]').fill("3 x 5");
    await form.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(panel.locator(".medical-rehab-program-row")).toHaveCount(2);
    await expect(panel.locator(".medical-rehab-program-dose").last()).toHaveText("3 x 5");
    const saved = await readPlan();
    expect(saved.medicalBoard.elements).toMatchObject(before.medicalBoard.elements);
    expect(saved.medicalBoard.exercises[0]).toMatchObject(before.medicalBoard.exercises[0]);
    expect(saved.participation).toBe(before.participation);
    await page.reload();
    await expect(page.locator("#medicalTeamWorkspace")).toBeVisible();
    await page.locator('[data-medical-ops-tab="programs"]').click();
    if (await page.locator('[data-medical-open-program-detail="qa-design-case"]').isVisible()) {
      await page.locator('[data-medical-open-program-detail="qa-design-case"]').click();
    }
    await expect(panel.locator(".medical-rehab-program-dose").last()).toHaveText("3 x 5");
    await page.screenshot({ path: testInfo.outputPath(`rtp-program-${width}.png`) });
    await expectPageFits(page);
    await panel.locator('[data-medical-exercise-watch="single-leg-step-down-control"]').click();
    await expect(bank.getByRole("heading", { name: "Single-leg squat / step-down control" })).toBeVisible();
    await bank.getByRole("button", { name: "Close Exercise Bank", exact: true }).click();
    expect((await readPlan()).medicalBoard.exercises).toEqual(saved.medicalBoard.exercises);
    await panel.locator('.medical-program-workflow [data-medical-rtp-focus="review"]').click();
    await expect(page.locator("#medicalInjuryPlanForm")).toBeVisible();
    await expect(page.getByRole("region", { name: "Progress review" })).toBeVisible();
    await expect(page.locator('#medicalPlanRtp [name="rtpProgramTrackerGate0"]')).toBeVisible();
    expect((await readPlan()).medicalBoard.exercises).toEqual(saved.medicalBoard.exercises);
  });
}

for (const width of [1418, 390, 320]) {
  test(`Medical videos play in place and stop without clinical writes at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await installMedicalVideoFixture(page);
    await openMedical(page);
    await page.locator('[data-medical-ops-tab="programs"]').click();
    await page.locator(".medical-programs-resource-bar [data-medical-rtp-exercise-open]").click();
    const bank = page.locator(".medical-rtp-exercise-overlay-panel");
    const stored = await page.evaluate(() => localStorage.getItem("football-medical-team-v1"));
    await bank.getByRole("radio", { name: "Clinical plans" }).check();
    await expect(bank.locator("[data-medical-rtp-exercise]:visible")).toHaveCount(26);
    await bank.locator('[data-medical-rtp-exercise="surgical-protected-rom"] [data-medical-exercise-detail]').click();
    await expect(bank.locator("[data-medical-exercise-details]")).toContainText("Individual clinical plan");
    await expect(bank.locator("[data-medical-exercise-play]")).toHaveCount(0);
    await bank.getByRole("button", { name: "Back to exercises", exact: true }).click();
    await bank.getByRole("radio", { name: "Videos" }).check();
    await bank.getByRole("searchbox", { name: "Search exercises" }).fill("step-down");
    await bank.locator('[data-medical-exercise-watch="single-leg-step-down-control"]').click();
    await expect(bank.locator("iframe")).toHaveCount(0);
    await bank.locator("[data-medical-exercise-play]").click();
    const player = bank.locator("[data-medical-exercise-video]");
    await expect(player).toHaveAttribute("src", `https://www.youtube-nocookie.com/embed/Pivfr1P-_qc?playsinline=1&autoplay=0&controls=0&enablejsapi=1&rel=0&origin=${encodeURIComponent(new URL(page.url()).origin)}`);
    await expect(player).toHaveAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    await expect(player).toBeFocused();
    const controls = bank.getByRole("group", { name: "Video controls" });
    await expect(controls.getByRole("button")).toHaveCount(3);
    await expect(controls.getByRole("button", { name: "Play video", exact: true })).toBeEnabled();
    expect(await page.evaluate(() => window.medicalVideoFixtures[0].calls)).toEqual([]);
    await controls.getByRole("button", { name: "Play video", exact: true }).press("Enter");
    await expect(controls.getByRole("button", { name: "Pause video", exact: true })).toBeVisible();
    await controls.getByRole("button", { name: "Mute video", exact: true }).click();
    await expect(controls.getByRole("button", { name: "Unmute video", exact: true })).toHaveAttribute("aria-pressed", "true");
    await controls.getByRole("button", { name: "Unmute video", exact: true }).click();
    await controls.getByRole("button", { name: "Pause video", exact: true }).click();
    await controls.getByRole("button", { name: "Play video", exact: true }).click();
    await controls.getByRole("button", { name: "Stop video", exact: true }).click();
    await expect(controls.getByRole("button", { name: "Play video", exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.medicalVideoFixtures[0].calls)).toEqual(["play", "mute", "unmute", "pause", "play", "pause", "seek:0"]);
    await expect(bank.locator("[data-medical-exercise-details] a")).toHaveCount(0);
    await expect(bank.locator(".medical-exercise-match-note")).toBeHidden();
    await bank.getByText("Load and progression reference", { exact: true }).click();
    await expect(bank.locator(".medical-exercise-match-note")).toBeVisible();
    const bounds = await player.boundingBox();
    expect(bounds.width).toBeGreaterThanOrEqual(200);
    expect(bounds.height).toBeGreaterThanOrEqual(200);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
    await expectPageFits(page);
    await page.screenshot({ path: testInfo.outputPath(`rtp-video-${width}.png`) });
    await bank.getByRole("button", { name: "Back to exercises", exact: true }).click();
    await expect(player).toHaveCount(0);
    expect(await page.evaluate(() => window.medicalVideoFixtures[0].calls.at(-1))).toBe("destroy");
    await bank.locator('[data-medical-exercise-watch="single-leg-step-down-control"]').click();
    await bank.locator("[data-medical-exercise-play]").click();
    await bank.getByRole("button", { name: "Close Exercise Bank", exact: true }).click();
    await expect(player).toHaveCount(0);
    await expect(bank).toBeHidden();
    await page.locator(".medical-programs-resource-bar [data-medical-rtp-exercise-open]").click();
    await bank.locator('[data-medical-exercise-watch="single-leg-step-down-control"]').click();
    await bank.locator("[data-medical-exercise-play]").click();
    await bank.getByRole("button", { name: "Close Exercise Bank", exact: true }).focus();
    await page.keyboard.press("Escape");
    await expect(player).toHaveCount(0);
    await expect(bank).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem("football-medical-team-v1"))).toBe(stored);
  });
}

test("Medical video failure stays inside the platform and can be retried without writes", async ({ page }) => {
  await installMedicalVideoFixture(page);
  await openMedical(page);
  const stored = await page.evaluate(() => localStorage.getItem("football-medical-team-v1"));
  await page.locator('[data-medical-ops-tab="programs"]').click();
  await page.locator(".medical-programs-resource-bar [data-medical-rtp-exercise-open]").click();
  const bank = page.locator(".medical-rtp-exercise-overlay-panel");
  await bank.locator('[data-medical-exercise-watch="single-leg-step-down-control"]').click();
  await bank.locator("[data-medical-exercise-play]").click();
  await expect(bank.getByRole("button", { name: "Play video", exact: true })).toBeEnabled();
  await page.evaluate(() => window.medicalVideoFixtures[0].events.onAutoplayBlocked());
  await expect(bank.locator("[data-medical-video-status]")).toContainText("Playback blocked by browser");
  await bank.getByRole("button", { name: "Play video", exact: true }).click();
  await expect(bank.locator("[data-medical-video-status]")).toBeEmpty();
  await page.evaluate(() => window.medicalVideoFixtures[0].events.onError({ data: 150 }));
  await expect(bank.locator("[data-medical-video-status]")).toHaveText("Video unavailable. Try again.");
  await expect(bank.getByRole("button", { name: "Play video", exact: true })).toBeDisabled();
  await expect(bank.locator("[data-medical-exercise-details] a")).toHaveCount(0);
  await bank.getByRole("button", { name: "Retry video", exact: true }).click();
  await expect(bank.getByRole("button", { name: "Play video", exact: true })).toBeEnabled();
  expect(await page.evaluate(() => window.medicalVideoFixtures[0].calls)).toEqual(["play", "destroy"]);
  // A workspace rerender must dispose the player even without the close button.
  await bank.locator("[data-medical-exercise-details]").evaluate(node => node.replaceChildren());
  await expect.poll(() => page.evaluate(() => window.medicalVideoFixtures[1].calls)).toEqual(["destroy"]);
  expect(await page.evaluate(() => localStorage.getItem("football-medical-team-v1"))).toBe(stored);
});

test("Medical video script failure can be retried and closing while loading never revives playback", async ({ page }) => {
  await installMedicalVideoFixture(page);
  const abort = route => route.abort();
  await page.route("https://www.youtube.com/iframe_api", abort);
  await openMedical(page);
  await page.locator('[data-medical-ops-tab="programs"]').click();
  await page.locator(".medical-programs-resource-bar [data-medical-rtp-exercise-open]").click();
  const bank = page.locator(".medical-rtp-exercise-overlay-panel");
  await bank.locator('[data-medical-exercise-watch="single-leg-step-down-control"]').click();
  await bank.locator("[data-medical-exercise-play]").click();
  await expect(bank.locator("[data-medical-video-status]")).toHaveText("Video unavailable. Try again.");
  await page.unroute("https://www.youtube.com/iframe_api", abort);
  let release;
  const delay = new Promise(resolve => { release = resolve; });
  await page.route("https://www.youtube.com/iframe_api", async route => { await delay; await route.fallback(); });
  await bank.getByRole("button", { name: "Retry video", exact: true }).click();
  await expect(bank.locator("[data-medical-video-status]")).toHaveText("Loading video...");
  await bank.getByRole("button", { name: "Close Exercise Bank", exact: true }).click();
  release();
  await expect.poll(() => page.evaluate(() => window.medicalVideoFixtures)).toEqual([]);
  await expect(bank.locator("[data-medical-exercise-video]")).toHaveCount(0);
});

test("Medical exercise source picker adds a custom exercise only to the selected empty program", async ({ page }, testInfo) => {
  await openMedical(page, { severalPrograms: true });
  await page.locator('[data-medical-ops-tab="programs"]').click();
  await page.locator('[data-medical-open-program-detail="qa-third"]').click();
  const panel = page.locator('[data-medical-rehab-program-panel="qa-third"]');
  const add = panel.getByRole("button", { name: "Add exercise", exact: true });
  const choices = panel.getByRole("group", { name: "Exercise source" });
  const readPrograms = () => page.evaluate(() =>
    JSON.parse(localStorage.getItem("football-medical-team-v1")).injuryPlans.map(plan => plan.medicalBoard.exercises));
  const before = await readPrograms();
  await setMedicalTheme(page, true);
  await add.click();
  await expect(choices).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("exercise-choices-dark.png"), animations: "disabled" });
  await choices.getByRole("button", { name: "Choose from library" }).click();
  const bank = page.locator(".medical-rtp-exercise-overlay-panel");
  await expect(bank.getByLabel("Player / injury")).toHaveValue("qa-third");
  await bank.getByRole("button", { name: "Close Exercise Bank" }).click();
  await expect(add).toBeFocused();
  await add.press("Enter");
  await page.keyboard.press("Tab");
  await expect(choices.getByRole("button", { name: "Create exercise" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(choices).toBeHidden();
  await expect(panel.locator(".rehab-empty")).toBeHidden();
  const form = panel.locator(".rehab-custom form");
  await expect(form.locator('[name="focusArea"]')).toHaveValue("shoulder");
  await form.locator('[name="title"]').fill("QA custom movement");
  await form.locator('[name="dose"]').fill("2 x 5");
  expect(await readPrograms()).toEqual(before);
  await form.getByRole("button", { name: "Add to program" }).click();
  await expect(form).toBeHidden();
  await expect(panel.locator(".rehab-exercise")).toHaveCount(1);
  const after = await readPrograms();
  expect(after.slice(0, 2)).toEqual(before.slice(0, 2));
  expect(after[2]).toMatchObject([{ title: "QA custom movement", dose: "2 x 5", focusArea: "shoulder" }]);
});

test("Medical exercise browsing never assigns without an explicit player and preserves unfinished drafts", async ({ page }) => {
  await openMedical(page);
  await page.locator('[data-medical-ops-tab="programs"]').click();
  await page.locator(".medical-programs-resource-bar [data-medical-rtp-exercise-open]").click();
  const bank = page.locator(".medical-rtp-exercise-overlay-panel");
  await bank.locator("[data-medical-exercise-detail]").first().click();
  await bank.getByRole("button", { name: "Choose for program" }).click();
  await expect(bank.locator("[data-medical-exercise-feedback]")).toHaveText("Select a player and injury first.");
  await expect(bank.getByLabel("Player / injury")).toBeFocused();
  await bank.getByLabel("Player / injury").selectOption("qa-design-case");
  await expect(bank.locator("[data-medical-exercise-feedback]")).toBeEmpty();
  await bank.getByRole("button", { name: "Choose for program" }).click();
  const panel = page.locator('[data-medical-rehab-program-panel="qa-design-case"]');
  const form = panel.locator("[data-medical-board-exercise-form]");
  await form.locator('[name="title"]').fill("Unfinished custom exercise");
  await openProgramLibrary(page);
  await bank.locator("[data-medical-exercise-detail]").first().click();
  await bank.getByRole("button", { name: "Choose for program" }).click();
  await page.getByRole("button", { name: "Keep draft", exact: true }).click();
  await bank.getByRole("button", { name: "Close Exercise Bank", exact: true }).click();
  await expect(form.locator('[name="title"]')).toHaveValue("Unfinished custom exercise");
  await form.locator('[name="dose"]').fill("2 x 6");
  await page.evaluate(async () => {
    const { renderMedicalTeamWorkspace } = await import("/src/modules/medical/medical-runtime-accessors.mjs");
    renderMedicalTeamWorkspace();
  });
  await expect(form.locator('[name="title"]')).toHaveValue("Unfinished custom exercise");
  await expect(form.locator('[name="dose"]')).toHaveValue("2 x 6");
  await expect(panel.locator(".medical-rehab-program-row")).toHaveCount(1);
});

for (const width of [1470, 820, 390, 320]) {
  test(`Medical clinical design keeps controls, details and percentage colors at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await openMedical(page);
    const room = page.locator("#medicalTeamWorkspace");
    for (const dark of [false, true]) {
      await setMedicalTheme(page, dark);
      await expect(page.locator(".platform-medical-view.is-active")).toHaveCSS(
        "background-color", dark ? midnattColor("page") : cssColor(245, 245, 247)
      );
      await expect(room.locator(".medical-hero")).toHaveCSS("background-color", dark ? midnattColor("page") : cssColor(245, 245, 247));
      await expect(room.locator(".medical-roster-panel")).toHaveCSS("background-color", panelColor(dark));
      await expect(room.locator(".medical-position-group-head").first()).toHaveCSS(
        "background-color", dark ? midnattColor("surface") : cssColor(238, 241, 244)
      );
      await expect(room.locator(".medical-roster-list-head").first()).toHaveCSS("background-color", panelColor(dark));
      await expect(room.locator('.medical-ops-tabs button.is-active')).toHaveCSS(
        "color", dark ? midnattColor("action") : cssColor(0, 102, 204)
      );
      for (const [index, participation] of percentages.entries()) {
        const selected = page.locator(`[data-medical-quick-recommend="qa-design-${participation}"][data-medical-quick-participation="${participation}"]`);
        await expect(selected).toHaveClass(/is-active/);
        await expect(selected).toHaveCSS("background-color", percentageColors[index]);
      }
      if (dark) {
        const recommendation = room.locator('[data-medical-quick-recommend="qa-design-0"].is-active');
        await recommendation.hover();
        await expect(recommendation).toHaveCSS("background-color", percentageColors[0]);
        await page.keyboard.press("Tab");
        await recommendation.focus();
        await expect(recommendation).toHaveCSS("outline-color", midnattColor("action"));
        await expect(recommendation).toHaveCSS("outline-style", "solid");
        await expectShadowFreeControls(room);
      }
      await expectPageFits(page);
      await page.screenshot({ path: testInfo.outputPath(`availability-${dark ? "dark" : "light"}.png`), animations: "disabled" });
    }
    await setMedicalTheme(page, false);

    await page.locator('.medical-roster-row[data-medical-select-player="qa-design-0"] .medical-roster-player-cell').click();
    const dialog = page.locator(".medical-modal-card");
    await expect(dialog).toBeVisible();
    expect(await dialog.locator(".medical-modal-tabs button").evaluateAll(buttons =>
      buttons.every(button => button.scrollWidth <= button.clientWidth + 1))).toBe(true);
    for (const tab of ["availability", "profile", "plan", "rehab", "history"]) {
      await dialog.locator(`[data-medical-modal-tab="${tab}"]`).click();
      await expect(dialog.locator(`[data-medical-modal-tab="${tab}"]`)).toHaveAttribute("aria-selected", "true");
      const bounds = await dialog.boundingBox();
      expect(bounds.y).toBeGreaterThanOrEqual(-1);
      expect(bounds.y + bounds.height).toBeLessThanOrEqual(901);
      expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
      const body = dialog.locator("#medicalModalPanel");
      await body.evaluate(node => { node.scrollTop = 0; });
      if (tab === "availability") {
        await expect(body.locator(".medical-card-headline")).toHaveCount(0);
        await expect(body.locator(".medical-recommendation-label [data-medical-recommendation-preview]")).toBeVisible();
        await expect(dialog.locator(".medical-modal-current time")).toBeVisible();
        const internal = body.locator('[name="comment"]');
        const shared = body.locator('[name="coachNote"]');
        await expect(body.locator('.medical-coach-sharing [name="shareWithCoach"]')).toBeVisible();
        const rows = selector => body.locator(selector).evaluateAll(buttons =>
          new Set(buttons.map(button => button.offsetTop)).size);
        expect(await rows(".medical-preset-button")).toBe(width > 820 ? 1 : 2);
        expect(await rows(".medical-actual-button")).toBe(width > 820 ? 1 : 2);
        if (width >= 820) await expectSameRow(internal, shared);
        else expect((await shared.boundingBox()).y).toBeGreaterThan((await internal.boundingBox()).y);
      } else if (tab === "history") {
        await expect(body.locator(".medical-log-card .medical-card-headline")).toHaveCount(0);
        await expect(body.getByRole("article", { name: "Medical Log" })).toBeVisible();
      }
      expect(await body.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
      expect(await dialog.evaluate(node => {
        const rect = node.getBoundingClientRect();
        return node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.bottom - 8));
      })).toBe(true);
      await page.screenshot({ path: testInfo.outputPath(`modal-${tab}.png`), animations: "disabled" });
      const submit = dialog.locator(tab === "plan" ? "[data-plan-next]" : 'button[type="submit"]').first();
      if (await submit.count()) {
        // Verify actionability after scrolling settles, without saving test data.
        await submit.click({ trial: true });
      }
    }
    await dialog.locator(".medical-modal-close").click();
    await expect(dialog).toHaveCount(0);

    for (const tab of ["signals", "cases", "programs", "season", "rtp-library", "history"]) {
      if (tab === "rtp-library") {
        await page.locator('[data-medical-ops-tab="programs"]').click();
        await page.locator(`[data-medical-subtab="${tab}"]`).click();
      } else {
        await page.locator(`[data-medical-ops-tab="${tab}"]`).click();
      }
      await expect(page.locator("[data-medical-operations-system]")).toBeVisible();
      await expect(page.locator("[data-medical-operations-system] > header")).toHaveCount(0);
      if (tab === "signals") await expect(room.getByRole("region", { name: "Inbox", exact: true })).toBeVisible();
      await expectPageFits(page);
      if (width < 640 && tab === "signals") {
        // No report access in this fixture. The authenticated inbox test covers player rows.
        const inbox = room.getByRole("region", { name: "Inbox", exact: true });
        await expect(inbox.getByText("Player reports unavailable.", { exact: true })).toBeVisible();
        await expect(inbox.locator(".medical-inbox-entry")).toHaveCount(0);
        expect(await inbox.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
      }
      if (width < 640 && tab === "history") {
        const row = room.locator("[data-medical-history-row]:visible").first();
        const identity = row.locator(".medical-history-identity");
        await expect(identity).toBeVisible();
        await expect(identity).toContainText("Design Player");
        const player = await identity.boundingBox();
        const detail = await row.locator(".medical-history-detail").boundingBox();
        expect(player.y + player.height).toBeLessThanOrEqual(detail.y);
      }
      if (width < 640 && tab === "cases") {
        const identity = room.getByRole("button", { name: "Open Design Player 1: Knee injury", exact: true });
        await expect(identity.getByText("Design Player 1", { exact: true })).toBeVisible();
        const injury = identity.locator(":scope > span").filter({ hasText: "Knee injury" });
        await expect(injury).toBeVisible();
        // The mobile grid has one column. Verify the actual full-width second
        // row, including when the browser places that column automatically.
        const name = await identity.getByText("Design Player 1", { exact: true }).boundingBox();
        const detail = await injury.boundingBox();
        const available = await identity.evaluate(button => {
          const style = getComputedStyle(button);
          return button.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
        });
        expect(detail.y).toBeGreaterThanOrEqual(name.y + name.height);
        expect(Math.abs(detail.width - available)).toBeLessThanOrEqual(1);
      }
      await page.screenshot({ path: testInfo.outputPath(`${tab}.png`), animations: "disabled" });
      await setMedicalTheme(page, true);
      await expectShadowFreeControls(room);
      await expectPageFits(page);
      await page.screenshot({ path: testInfo.outputPath(`${tab}-dark.png`), animations: "disabled" });
      await setMedicalTheme(page, false);
      if (tab === "programs") {
        await room.locator('[data-medical-open-program-detail="qa-design-case"]').click();
        const detail = room.locator('[data-medical-program-view="detail"]');
        await expect(detail).toBeVisible();
        await expect(detail.locator("[data-medical-board-card] h2")).toContainText("Design Player 1");
        await expectPageFits(page);
        await page.screenshot({ path: testInfo.outputPath("program-detail.png"), animations: "disabled" });
        // Returning from Reports restores the last program view. The library lives in the list.
        await detail.locator("[data-medical-programs-back]").click();
        await expect(room.locator("[data-medical-program-list-panel]")).toBeVisible();
      }
    }
    const summary = room.locator("[data-medical-reports-workspace]");
    await expect(summary.locator(".medical-report-daily")).toBeVisible();
    await expect(summary.locator(".medical-report-daily .medical-metric-card:visible")).toHaveCount(4);
    await expect(summary.locator(".medical-report-participation .medical-metric-card:visible")).toHaveCount(2);
  });
}

async function choosePlanSection(dialog, label) {
  const navigation = dialog.getByRole("navigation", { name: "Medical plan sections" });
  const select = navigation.getByRole("combobox");
  if (await select.isVisible()) await select.selectOption({ label });
  else await navigation.getByRole("button", { name: label, exact: true }).click();
}

test("Medical Close case confirms the saved injury, keeps drafts on cancel and archives only that plan", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await openMedical(page, { severalPrograms: true });
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem("football-medical-team-v1")));
  await page.locator('[data-medical-ops-tab="cases"]').click();
  const edit = page.locator('.medical-case-actions [data-medical-edit-injury-plan="qa-second"]');
  await edit.click();
  const dialog = page.locator(".medical-player-dialog");
  const reason = dialog.locator('#medicalInjuryPlanForm [name="injuryType"]');
  const close = dialog.getByRole("button", { name: "Close case", exact: true });
  const confirmation = page.locator(".platform-confirm-dialog");
  const before = await read();
  await expect(close).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("close-case-editor.png") });
  await reason.fill("Unsaved change");
  await close.click();
  await expect(confirmation).toContainText("Design Player 2");
  await expect(confirmation).toContainText("Ankle injury");
  await expect(confirmation).not.toContainText("Unsaved change");
  await expect(confirmation).toContainText("does not grant return-to-play clearance");
  await page.screenshot({ path: testInfo.outputPath("close-case-confirmation.png") });
  await confirmation.getByRole("button", { name: "Keep open" }).click();
  await expect(close).toBeFocused();
  await expect(reason).toHaveValue("Unsaved change");
  expect((await read()).injuryPlans).toEqual(before.injuryPlans);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(close).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("close-case-mobile.png") });
  await choosePlanSection(dialog, "Clearance");
  await expect(close).toHaveAttribute("data-medical-close-case", "qa-second");
  await close.click();
  await page.keyboard.press("Escape");
  await expect(confirmation).toHaveCount(0);
  await expect(close).toBeVisible();
  await choosePlanSection(dialog, "Injury & dates");
  await close.click();
  await confirmation.getByRole("button", { name: "Close case", exact: true }).click();
  await expect(dialog.locator("#medicalSavedPlans [role=status]")).toContainText("Case closed");
  await expect(dialog.locator('#medicalInjuryPlanForm [name="planId"]')).toHaveValue("");
  await expect(edit).toHaveCount(0);
  const after = await read();
  const rest = data => data.injuryPlans.filter(plan => plan.id !== "qa-second");
  const injury = data => data.injuryPlans.find(plan => plan.id === "qa-second");
  // First persistence also fills in optional metadata omitted by the seed.
  expect(rest(after)).toMatchObject(rest(before));
  expect(after.records).toMatchObject(before.records);
  expect(after.injuryPlans.filter(plan => plan.archivedAt).map(plan => plan.id)).toEqual(["qa-second"]);
  expect(after.records.some(record => record.archivedAt)).toBe(false);
  expect(injury(after).archivedAt).toBeTruthy();
  expect(injury(after).injuryType).toBe("Ankle injury");
  expect(injury(after).clearance).toEqual(injury(before).clearance);
  expect(injury(after).gates).toEqual(injury(before).gates);
});

test("Medical plan keeps steps separate, validates hidden fields and previews coach sharing without writes", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await openMedical(page, { noPlans: true });
  const plans = () => page.evaluate(() => JSON.parse(localStorage.getItem("football-medical-team-v1")).injuryPlans);
  const before = await plans();
  await page.locator('[data-medical-roster-row="qa-design-25"] .medical-roster-player-cell').click();
  const dialog = page.locator(".medical-player-dialog");
  await dialog.getByRole("tab", { name: "Medical Plan" }).click();
  const form = dialog.locator("#medicalInjuryPlanForm");
  const reason = form.locator("[name=injuryType]");
  const next = form.locator("[data-plan-next]");
  await expect(dialog.locator("[data-medical-close-case]")).toHaveCount(0);
  await expect(dialog.locator(".medical-modal-current")).toHaveCount(0);
  await expect(form.locator("[name=participation]")).toBeHidden();
  await expect(form.locator("[name=comment]")).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("start.png") });
  await choosePlanSection(dialog, "RTP program");
  const rtp = form.locator("#medicalPlanRtp");
  await expect(rtp.locator(".rtp-steps textarea")).toHaveCount(3);
  await expect(rtp.locator(".rtp-review")).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("rtp-new-light.png") });
  const toggle = rtp.locator("[data-rtp-guide-toggle]");
  await toggle.click();
  const picker = rtp.locator("[data-medical-plan-rtp-guide]");
  const load = rtp.locator("[data-medical-plan-load-rtp-guide]");
  await expect(picker).toHaveValue("");
  await expect(load).toBeDisabled();
  await picker.selectOption("acl-reconstruction-rtp");
  await expect(load).toBeEnabled();
  await expect(rtp.locator("[data-medical-rtp-guide-preview]")).toContainText("ACL Reconstruction");
  await expect(form.locator("[name=rtpLibraryProfileId]")).toHaveValue("");
  await expect(rtp.locator("[name=rtpProgramGateCriteria]")).toHaveValue("");
  await page.screenshot({ path: testInfo.outputPath("rtp-preview-light.png") });
  await toggle.click();
  await choosePlanSection(dialog, "Notes & sharing");
  await form.locator("[name=coachNote]").fill("Test coach note");
  await next.click();
  await expect(reason).toBeFocused();
  await reason.fill("Test injury");
  await reason.press("Enter");
  await expect(reason).toBeVisible();
  await next.click();
  await expect(form.locator("[name=reviewDate]")).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("availability.png") });
  await form.locator("[name=reviewDate]").fill("2026-10-01");
  await next.click();
  const summary = form.locator("#medicalPlanReview");
  await expect(summary).toContainText("1 Oct 2026");
  await expect(summary).not.toContainText("Test coach note");
  await summary.locator('[aria-controls="medicalPlanNotes"]').click();
  await form.locator("[name=shareWithCoach]").check();
  await next.click();
  await expect(summary).toContainText("For coaches: Test coach note");
  await expect(form.getByRole("button", { name: "Create plan" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("review.png") });
  await form.locator("[data-plan-back]").click();
  await expect(form.locator("[name=reviewDate]")).toHaveValue("2026-10-01");
  await form.locator("[data-plan-back]").click();
  await expect(reason).toHaveValue("Test injury");
  expect(await plans()).toEqual(before);
});

for (const width of [1470, 390]) {
  test(`Medical expanded plan and confirmation keep drafts and focus at ${width}px`, async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 700 });
    await openMedical(page);
    await page.locator('.medical-roster-row[data-medical-select-player="qa-design-0"] .medical-roster-player-cell').click();
    const dialog = page.locator(".medical-modal-card");
    await dialog.locator('[data-medical-modal-tab="plan"]').click();
    const form = dialog.locator("#medicalInjuryPlanForm");
    await form.locator('[name="injuryType"]').fill("Unsaved clinical draft");
    await choosePlanSection(dialog, "Notes & sharing");
    await form.locator('[name="comment"]').fill("Keep this text while switching tabs.");
    await choosePlanSection(dialog, "RTP program");
    const program = form.locator(".medical-plan-program-section");
    await expect(program.getByRole("heading", { name: "Progression criteria" })).toBeVisible();
    const criteria = program.locator('[name="rtpProgramGateCriteria"]');
    await expect(criteria).toBeInViewport();
    await expect(criteria).toHaveValue("");
    await criteria.fill("Unsigned test criterion");
    expect(await dialog.evaluate(node => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath("expanded-plan.png"), animations: "disabled" });
    await dialog.locator('[data-medical-modal-tab="profile"]').click();
    const archive = dialog.locator('[data-medical-delete-record="qa-design-rec-0"]');
    await setMedicalTheme(page, true);
    await archive.click();
    const confirmation = page.locator(".platform-confirm-dialog");
    await expect(page.locator(".platform-confirm-layer")).toHaveCSS("position", "fixed");
    await expectDialogFits(page, confirmation);
    await expect(confirmation).toHaveCSS("background-color", panelColor(true));
    await expect(confirmation).toHaveAttribute("data-platform-confirm-tone", "warning");
    await expectShadowFreeControls(confirmation);
    await page.screenshot({ path: testInfo.outputPath("archive-confirmation.png"), animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(confirmation).toBeHidden();
    await expect(archive).toBeFocused();
    await dialog.locator('[data-medical-modal-tab="plan"]').click();
    await expect(form.locator('[name="injuryType"]')).toHaveValue("Unsaved clinical draft");
    await expect(form.locator('[name="comment"]')).toHaveValue("Keep this text while switching tabs.");
    await expect(criteria).toHaveValue("Unsigned test criterion");
    await expect(dialog).toHaveCSS("background-color", panelColor(true));
    await expect(dialog).toHaveCSS("box-shadow", "none");
    await expectShadowFreeControls(dialog);
    await page.screenshot({ path: testInfo.outputPath("plan-dark.png"), animations: "disabled" });
    await expectDialogFits(page, dialog);
    await dialog.locator(".medical-modal-close").click();
    const records = await page.evaluate(() => JSON.parse(localStorage.getItem("football-medical-team-v1")).records);
    expect(records.find(record => record.id === "qa-design-rec-0").archivedAt).toBeFalsy();
  });
}

test("Medical plan stays on the current step with selection intact during background refreshes", async ({ page }) => {
  await page.setViewportSize({ width: 1470, height: 763 });
  await openMedical(page, { noPlans: true });
  await page.locator('[data-medical-roster-row="qa-design-25"] .medical-roster-player-cell').click();
  const dialog = page.locator(".medical-player-dialog");
  await dialog.getByRole("tab", { name: "Medical Plan" }).click();
  const box = await dialog.boundingBox();
  expect(box.width).toBeGreaterThan(1300);
  expect(box.height).toBeGreaterThan(690);
  const form = dialog.locator("#medicalInjuryPlanForm");
  await form.locator("[name=injuryType]").fill("Plan in progress");
  await form.locator("[data-medical-duration-preset]").first().click();
  await expect(form.locator("[data-plan-days]")).toHaveText("14 calendar days");
  await choosePlanSection(dialog, "Notes & sharing");
  const note = form.locator("[name=comment]");
  await note.fill("Keep this draft");
  await note.evaluate(el => el.setSelectionRange(2, 7));
  const original = await note.elementHandle();
  for (const event of ["footballscience:central-state-ready", "storage", "platform:user-change"]) {
    await page.evaluate(type => {
      window.dispatchEvent(type === "storage"
        ? new StorageEvent(type, { key: "football-player-profiles-v1" }) : new Event(type));
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }, event);
    expect(await original.evaluate(el => [el.isConnected, el.selectionStart, el.selectionEnd]), event).toEqual([true, 2, 7]);
    await expect(note).toBeFocused();
    await expect(note).toHaveValue("Keep this draft");
  }
  await dialog.locator(".medical-modal-close").click();
  await expect(dialog).toBeHidden();
});

for (const width of [1470, 820, 390, 320]) {
  test(`Medical rehab picker previews before scheduling for the right day at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    await installMedicalVideoFixture(page);
    await openMedical(page);
    if (width === 820) await setMedicalTheme(page, true);
    await verifyExercisePicker(page, testInfo);
  });
}

for (const width of [1470, 820, 390, 320]) {
  test(`Medical saved plans keep dates, program and edits together at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    await openMedical(page);
    if (width === 820 || width === 320) await setMedicalTheme(page, true);
    const plans = () => page.evaluate(() => JSON.parse(localStorage.getItem("football-medical-team-v1")).injuryPlans);
    const before = await plans();
    await page.locator('[data-medical-roster-row="qa-design-0"] .medical-roster-player-cell').click();
    const dialog = page.locator(".medical-player-dialog");
    await dialog.getByRole("tab", { name: "Medical Plan" }).click();
    await choosePlanSection(dialog, "Saved plans");
    const saved = dialog.locator("#medicalSavedPlans");
    const plan = saved.getByRole("article", { name: "Knee injury" });
    await expect(plan).toContainText("Day 8 of 92");
    await expect(plan.locator("time")).toHaveText(["1 Sept 2026", "1 Dec 2026"]);
    await expect(plan.locator(".saved-overdue")).toContainText("Review overdue");
    await expect(plan.locator(".saved-facts")).toContainText("Pending");
    await expect(plan.getByText("ACL Reconstruction RTP")).toBeHidden();
    await dialog.screenshot({ path: testInfo.outputPath("saved.png") });
    await plan.locator("summary").filter({ hasText: "RTP program" }).click();
    await expect(plan.getByText("ACL Reconstruction RTP")).toBeVisible();
    expect(await dialog.locator(".medical-plan-scroll").evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expectDialogFits(page, dialog);
    const edit = plan.getByRole("button", { name: "Edit availability plan" });
    await edit.click();
    const form = dialog.locator("#medicalInjuryPlanForm");
    await expect(form.locator("[name=planId]")).toHaveValue("qa-design-case");
    const injury = form.locator("[name=injuryType]");
    await expect(injury).toHaveValue("Knee injury");
    await injury.fill("Unsaved change");
    await choosePlanSection(dialog, "Saved plans");
    await plan.getByRole("button", { name: /Edit review date/ }).click();
    await expect(form.locator("[name=reviewDate]")).toBeFocused();
    await choosePlanSection(dialog, "Saved plans");
    await expect(plan).toBeVisible();
    await edit.click();
    await expect(injury).toBeVisible();
    await expect(injury).toHaveValue("Unsaved change");
    expect(await plans()).toEqual(before);
  });
}

for (const width of [1470, 820, 390, 320]) {
  test(`Medical player rehab agenda reads only this plan and opens the selected date at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 763 });
    await openMedical(page, { incomplete: true });
    const panel = await openPlayerRehab(page, "qa-design-0");
    await page.evaluate(async () => {
      const { createRehabMount } = await import("/src/modules/medical/rehab-mount.mjs");
      const { players, injuryPlans } = JSON.parse(localStorage.getItem("football-medical-team-v1"));
      const [plan] = injuryPlans, [player] = players, today = "2026-09-08";
      const row = { planId: plan.id, playerId: player.id, day: today, exercises: [
        { name: "Scheduled movement", dose: "2 x 8", response: { state: "done" } },
        { name: "Second movement", dose: "30 sec", response: { state: "issue" } },
      ] };
      const days = [row, { ...row, playerId: "other", exercises: [{ name: "Wrong player" }] },
        { ...row, planId: "other", exercises: [{ name: "Wrong injury" }] },
        { ...row, day: "2026-09-09", rest: true, exercises: [] }];
      window.agendaCalls = [];
      const mount = createRehabMount({
        getAccessToken: () => "test", getWorkspaceTeamId: () => "test",
        getCurrentUser: () => ({ id: "10000000-0000-4000-8000-000000000001", role: "medical" }),
        fetchImpl: async (url, options) => {
          const params = Object.fromEntries(new URL(url, location.origin).searchParams);
          window.agendaCalls.push({ ...params, method: options.method });
          if (window.failAgenda) {
            window.failAgenda = false;
            return Response.json({ ok: false }, { status: 503 });
          }
          return Response.json({ ok: true, days: days.filter(r => r.day >= params.first && r.day <= params.last),
            connected: true, today });
        },
      });
      window.mountAgenda = tab => mount(document.querySelector("#medicalTeamWorkspace"),
        { activeCases: [{ player, plan }], clinicalDate: today }, tab, true);
      window.mountAgenda("availability");
    });
    const agenda = panel.getByRole("region", { name: "Rehab schedule" });
    const day = name => agenda.getByRole("button", { name });
    await expect(agenda).toContainText("1 of 2 completed");
    await expect(agenda).toContainText("Scheduled movement");
    await expect(agenda).not.toContainText(/Wrong|Controlled strength/);
    await expect(agenda.locator(".agenda-list .issue")).toHaveText("Problem");
    await expect(panel.locator(".medical-player-exercises")).toBeHidden();
    await expect(panel.locator(".player-rehab-date")).toBeVisible();
    await panel.screenshot({ path: testInfo.outputPath("day.png") });
    await day(/Wed 9 Sept/).click();
    await expect(agenda.locator(".agenda-summary")).toContainText("Rest day");
    await expect(agenda.locator(".agenda-list")).toHaveCount(0);
    await day(/Thu 10 Sept/).click();
    await expect(agenda).toContainText("No exercises scheduled");
    await expect(agenda).not.toContainText("Second movement");
    expect(await page.evaluate(() => window.agendaCalls)).toEqual([expect.objectContaining({
      method: "GET", playerId: "qa-design-0", planId: "qa-design-case", first: "2026-09-07", last: "2026-09-13",
    })]);
    await setMedicalTheme(page, true);
    expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await panel.screenshot({ path: testInfo.outputPath("empty.png") });
    await page.evaluate(() => { window.failAgenda = true; });
    await day("Next week").click();
    await expect(agenda.getByRole("alert")).toHaveText("Schedule unavailable");
    await expect(day("Plan this day")).toHaveCount(0);
    await day("Retry").click();
    await expect(day(/Thu 17 Sept/)).toHaveAttribute("aria-pressed", "true");
    await page.evaluate(() => window.mountAgenda("availability"));
    await expect(day(/Thu 17 Sept/)).toHaveAttribute("aria-pressed", "true");
    await day("Plan this day").click();
    await page.evaluate(() => window.mountAgenda("programs"));
    const detail = page.locator('[data-medical-rehab-program-panel="qa-design-case"]');
    await expect(detail).toBeVisible();
    await expect(detail.getByLabel("Go to date")).toHaveValue("2026-09-17");
    expect(await page.evaluate(() => window.agendaCalls.every(call => call.method === "GET"))).toBe(true);
  });
}
