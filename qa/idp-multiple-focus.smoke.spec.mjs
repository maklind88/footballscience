import { expect, test } from "@playwright/test";

for (const width of [1450, 390]) {
  test(`multiple focus and independent exercise flow at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    const profile = { playerId: "p1", playerName: "Ryan Williams", position: "Defender", ownerId: "coach-1" };
    const mainFocusTitle = "Cross from the wide corridor after moving the defender and attack the space behind the back line";
    const focuses = [{ id: "main-focus", rowVersion: 1, focusLevel: "main", title: mainFocusTitle, category: "Technical", status: "Active" }];
    const goals = [];
    const evidence = [];
    const interventions = [];
    const writes = [];
    let rejectDelete = false;
    let rejectGoalUpdate = true;
    let rejectObservation = true;
    let rejectAssignment = true;
    let rejectReview = true;
    await page.route("**/__idp-focus-test", (route) => route.fulfill({ contentType: "text/html", body: '<html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/session-planner-overrides.css"><link rel="stylesheet" href="/src/modules/session-planner/session-planner-tacticalboard.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body style="margin:0"><main id="idpWorkspace"></main></body></html>' }));
    await page.route("**/api/idp**", async (route) => {
      const request = route.request();
      if (request.method() !== "POST") {
        const action = new URL(request.url()).searchParams.get("action");
        return route.fulfill({ json: action === "dashboard" ? { players: [{ profile }] } : { profile, focuses, goals, evidence, interventions } });
      }
      const body = request.postDataJSON();
      writes.push(body);
      if (body.action === "assign-owner") {
        if (rejectAssignment) {
          rejectAssignment = false;
          return route.fulfill({ status: 503, json: { reason: "Coach assignment temporarily unavailable." } });
        }
        const { focusId, ownerId } = body.ownership;
        profile.ownerId = ownerId;
        focuses.find((focus) => focus.id === focusId).ownerId = ownerId;
        return route.fulfill({ json: { profile, ownerId } });
      }
      if (body.action === "create-focus") {
        const focus = { ...body.focus, id: "secondary-focus", rowVersion: 1 };
        focuses.unshift(focus);
        return route.fulfill({ json: { focus } });
      }
      if (body.action === "create-goal") {
        const goal = { ...body.goal, id: `goal-${goals.length + 1}`, rowVersion: 1 };
        goals.push(goal);
        return route.fulfill({ json: { goal } });
      }
      if (body.action === "add-evidence") {
        if (rejectObservation) {
          rejectObservation = false;
          return route.fulfill({ status: 503, json: { reason: "Observation save temporarily unavailable." } });
        }
        const item = { ...body.evidence, id: "evidence-1" };
        evidence.push(item);
        return route.fulfill({ json: { evidence: item } });
      }
      if (body.action === "update-evidence") {
        expect(body.evidence.id).toBe(evidence[0].id);
        Object.assign(evidence[0], body.evidence);
        return route.fulfill({ json: { evidence: evidence[0] } });
      }
      if (body.action === "complete-review") {
        if (rejectReview) {
          rejectReview = false;
          return route.fulfill({ status: 503, json: { reason: "Review temporarily unavailable." } });
        }
        focuses.find((focus) => focus.id === body.review.focusId).status = "Reviewed";
        return route.fulfill({ json: { review: { ...body.review, id: "review-1" } } });
      }
      if (body.action === "update-goal") {
        const index = goals.findIndex((goal) => goal.id === body.goal.id);
        expect(index).toBeGreaterThanOrEqual(0);
        expect(Number(body.goal.rowVersion)).toBe(goals[index].rowVersion);
        expect(body.goal.targetValue).toBe("0");
        if (rejectGoalUpdate) {
          rejectGoalUpdate = false;
          return route.fulfill({ status: 503, json: { reason: "Goal save temporarily unavailable." } });
        }
        const goal = { ...goals[index], ...body.goal, targetValue: Number(body.goal.targetValue), rowVersion: goals[index].rowVersion + 1 };
        goals[index] = goal;
        return route.fulfill({ json: { goal } });
      }
      if (body.action === "create-intervention") {
        const intervention = { ...body.intervention, id: `exercise-${interventions.length + 1}`, rowVersion: 1 };
        interventions.unshift(intervention);
        return route.fulfill({ json: { intervention } });
      }
      if (body.action === "update-intervention") {
        const index = interventions.findIndex((item) => item.id === body.intervention.id);
        expect(index).toBeGreaterThanOrEqual(0);
        expect(body.intervention.rowVersion).toBe(interventions[index].rowVersion);
        const intervention = { ...interventions[index], ...body.intervention, rowVersion: body.intervention.rowVersion + 1 };
        interventions[index] = intervention;
        return route.fulfill({ json: { intervention } });
      }
      if (body.action === "archive-intervention") {
        const index = interventions.findIndex((item) => item.id === body.intervention.id);
        expect(index).toBeGreaterThanOrEqual(0);
        expect(body.intervention.playerId).toBe("p1");
        expect(body.intervention.rowVersion).toBe(interventions[index].rowVersion);
        if (rejectDelete) return route.fulfill({ status: 409, json: { reason: "Exercise changed. Reload before deleting." } });
        const [intervention] = interventions.splice(index, 1);
        return route.fulfill({ json: { intervention: { ...intervention, deletedAt: new Date().toISOString() } } });
      }
      throw new Error(`Unexpected write ${body.action}`);
    });
    await page.goto("/__idp-focus-test");
    await page.evaluate(async () => {
      const module = await import("/src/modules/idp/index.mjs");
      const root = document.getElementById("idpWorkspace");
      root.addEventListener("click", module.handleClick);
      root.addEventListener("input", module.handleInput);
      root.addEventListener("change", module.handleChange);
      root.addEventListener("submit", module.handleSubmit);
      module.render({
        ui: { idpWorkspace: root },
        win: window,
        canEdit: () => true,
        users: [
          { id: "coach-1", name: "Alex Smith", role: "coach" },
          { id: "coach-2", name: "Jamie Jones", role: "coach" },
          { id: "analyst-1", name: "Video Analyst", role: "analyst" },
        ],
      });
    });
    await page.locator('[data-idp-player="p1"]').click();
    const supportingSlot = page.locator('[data-idp-focus-slot="secondary"]');
    await supportingSlot.getByRole("button", { name: "Add focus (Supporting focus)", exact: true }).click();
    const focusForm = page.locator("[data-idp-create-focus]");
    await expect(focusForm.locator('[name="focusLevel"]')).toHaveValue("secondary");
    await focusForm.locator('[name="title"]').fill("Scanning before receiving");
    await focusForm.getByRole("button", { name: "Save focus", exact: true }).click();
    await expect(supportingSlot.locator('[data-idp-select-focus="secondary-focus"]')).toHaveAttribute("aria-pressed", "true");
    await expect(supportingSlot.locator(".idp-development-slot-empty")).toHaveCount(0);
    expect(focuses.find((focus) => focus.id === "main-focus").title).toBe(mainFocusTitle);
    await page.locator('[data-idp-select-focus="main-focus"]').click();
    await page.locator('[data-idp-edit-focus="main-focus"]').click();
    await expect(focusForm.locator('[name="focusId"]')).toHaveValue("main-focus");
    await expect(focusForm.locator('[name="title"]')).toHaveValue(mainFocusTitle);
    await page.locator("[data-idp-close-action]").first().click();
    await testInfo.attach(`focus-${width}.png`, { body: await page.locator(".idp-current-focus-card").screenshot(), contentType: "image/png" });

    if (width === 390) await page.setViewportSize({ width, height: 440 });
    const actions = page.getByLabel("Open quick actions");
    const assignCoach = page.getByRole("menuitem", { name: "Assign Coach", exact: true });
    await actions.click();
    await assignCoach.click();
    const assignment = page.getByRole("dialog", { name: "Assign IDP Coach", exact: true });
    const coach = assignment.getByRole("combobox", { name: "IDP Coach", exact: true });
    const saveAssignment = assignment.getByRole("button", { name: "Save assignment", exact: true });
    const assignmentBox = await assignment.boundingBox();
    expect(assignmentBox.x + assignmentBox.width / 2).toBeCloseTo(width / 2);
    await expect(saveAssignment).toBeInViewport({ ratio: 1 });
    await expect(coach).toHaveValue("coach-1");
    await expect(coach.locator("option")).toHaveText(["Unassigned", "Alex Smith", "Jamie Jones"]);
    await page.keyboard.press("Escape");
    await expect(actions).toBeFocused();
    await actions.click();
    await assignCoach.click();
    await coach.selectOption("coach-2");
    await saveAssignment.click();
    await expect(assignment.getByRole("alert")).toHaveText("Coach assignment temporarily unavailable.");
    await expect(coach).toHaveValue("coach-2");
    await saveAssignment.click();
    await expect(assignment).toHaveCount(0);
    const profileHeader = page.locator(".idp-header.is-player-context");
    await expect(profileHeader).toContainText("Jamie Jones");
    await actions.click();
    await assignCoach.click();
    await expect(coach).toHaveValue("coach-2");
    await coach.selectOption({ label: "Unassigned" });
    await saveAssignment.click();
    await expect(assignment).toHaveCount(0);
    await expect(profileHeader).toContainText("Unassigned");
    expect(writes.filter((write) => write.action === "assign-owner").map((write) => write.ownership)).toEqual([
      { playerId: "p1", focusId: "main-focus", ownerId: "coach-2" },
      { playerId: "p1", focusId: "main-focus", ownerId: "coach-2" },
      { playerId: "p1", focusId: "main-focus", ownerId: "" },
    ]);

    const addObservation = page.getByRole("menuitem", { name: "Add Observation", exact: true });
    await actions.click();
    await addObservation.click();
    const observationDialog = page.getByRole("dialog", { name: "Add observation", exact: true });
    await expect(observationDialog.getByRole("textbox", { name: "Note", exact: true })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(observationDialog).toHaveCount(0);
    await expect(actions).toBeFocused();
    await actions.click();
    await addObservation.click();
    const observationNote = observationDialog.getByRole("textbox", { name: "Note", exact: true });
    const observationFocus = observationDialog.getByRole("combobox", { name: "Change focus" });
    const focusContext = observationDialog.locator(".idp-form-focus-title");
    const level = observationDialog.locator(".idp-observation-level");
    const saveObservation = observationDialog.getByRole("button", { name: "Add observation", exact: true });
    const dialogBox = await observationDialog.boundingBox();
    expect(dialogBox.x + dialogBox.width / 2).toBeCloseTo(width / 2);
    await expect(saveObservation).toBeInViewport({ ratio: 1 });
    expect((await focusContext.boundingBox()).y).toBeLessThan((await observationNote.boundingBox()).y);
    await expect(focusContext).toHaveText(mainFocusTitle);
    await expect(level).toHaveText("Main focus");
    if (width === 390) {
      expect(await focusContext.evaluate((element) => {
        const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
        return element.offsetHeight > lineHeight && element.scrollWidth <= element.clientWidth + 1;
      })).toBe(true);
    }
    await expect(observationFocus).toBeInViewport();
    await expect(observationFocus).toHaveValue("main-focus");
    await expect(observationDialog.getByText("Staff only")).toBeVisible();
    const type = observationDialog.getByRole("combobox", { name: "Observation type" });
    await expect(type.locator("option")).toHaveCount(9);
    await expect(type).toHaveValue("Coach Note");
    await observationDialog.getByRole("button", { name: "Match", exact: true }).click();
    await expect(type).toHaveValue("Match Observation");
    await type.selectOption("Player Reflection");
    await expect(observationDialog.locator(".idp-observation-more span")).toHaveText("Player Reflection");
    await expect(observationDialog.locator('[aria-pressed="true"]')).toHaveCount(0);
    await observationDialog.getByRole("button", { name: "Training", exact: true }).click();
    await expect(type).toHaveValue("Training Observation");
    await observationNote.fill("Opened up before receiving.");
    await observationFocus.selectOption("secondary-focus");
    await expect(focusContext).toHaveText("Scanning before receiving");
    await expect(level).toHaveText("Supporting focus");
    await expect(observationNote).toHaveValue("Opened up before receiving.");
    await saveObservation.click();
    const saveError = observationDialog.getByRole("alert");
    await expect(saveError).toHaveText("Observation save temporarily unavailable.");
    await expect(saveError).toBeFocused();
    await expect(observationNote).toHaveValue("Opened up before receiving.");
    await expect(focusContext).toHaveText("Scanning before receiving");
    await expect(level).toHaveText("Supporting focus");
    await saveObservation.click();
    await expect(observationDialog).toHaveCount(0);
    expect(evidence).toHaveLength(1);
    expect(evidence[0]).toMatchObject({ focusId: "secondary-focus", evidenceType: "Training Observation", note: "Opened up before receiving." });

    await expect(page.locator(".idp-stream-item .idp-stream-heading strong")).toHaveText("Scanning before receiving");
    await page.getByLabel("More observation actions", { exact: true }).click();
    await page.getByRole("button", { name: "Edit observation", exact: true }).click();
    const editObservation = page.getByRole("dialog", { name: "Edit observation", exact: true });
    await expect(editObservation.locator(".idp-form-focus-title")).toHaveText("Scanning before receiving");
    await expect(editObservation.locator(".idp-observation-level")).toHaveText("Supporting focus");
    await expect(editObservation.getByText("Staff only")).toHaveCount(0);
    await expect(editObservation.getByRole("button", { name: "Training" })).toHaveAttribute("aria-pressed", "true");
    await expect(editObservation.locator('[name="focusId"]')).toHaveCount(0);
    const editedNote = editObservation.getByRole("textbox", { name: "Note", exact: true });
    await expect(editedNote).toHaveValue("Opened up before receiving.");
    await expect(editObservation.locator('[name="evidenceType"]')).toHaveValue("Training Observation");
    await editedNote.fill("Opened up and played forward.");
    await editObservation.getByRole("button", { name: "Save observation", exact: true }).click();
    await expect(page.locator(".idp-signal-stream-panel")).toContainText("Opened up and played forward.");
    expect(evidence[0]).toMatchObject({ id: "evidence-1", focusId: "secondary-focus" });

    const completeReview = page.getByRole("menuitem", { name: "Complete Review", exact: true });
    await actions.click();
    await completeReview.click();
    const reviewDialog = page.getByRole("dialog", { name: "Complete review", exact: true });
    await expect(reviewDialog.getByRole("heading")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(reviewDialog).toHaveCount(0);
    await expect(actions).toBeFocused();
    expect(writes.filter((write) => write.action === "complete-review")).toHaveLength(0);
    await actions.click();
    await completeReview.click();
    const reviewBox = await reviewDialog.boundingBox();
    expect(reviewBox.x + reviewBox.width / 2).toBeCloseTo(width / 2);
    const progress = reviewDialog.getByRole("textbox", { name: "Progress", exact: true });
    const observationSummary = reviewDialog.getByRole("textbox", { name: "Observation summary", exact: true });
    const nextAction = reviewDialog.getByRole("textbox", { name: "Next action", exact: true });
    const saveReview = reviewDialog.getByRole("button", { name: "Complete review", exact: true });
    const progressBox = await progress.boundingBox();
    const summaryBox = await observationSummary.boundingBox();
    if (width === 390) expect(summaryBox.y).toBeGreaterThan(progressBox.y);
    else expect(summaryBox.x).toBeGreaterThan(progressBox.x);
    await expect(saveReview).toBeInViewport({ ratio: 1 });
    const reviewFocusTitle = reviewDialog.locator(".idp-form-focus-title");
    await expect(reviewFocusTitle).toHaveText(`${mainFocusTitle} · Main focus`);
    const reviewContext = reviewDialog.locator(".idp-review-context:visible");
    await expect(reviewContext).toContainText("0 observations");
    const changeReviewFocus = reviewDialog.locator("summary").filter({ hasText: "Change" });
    await changeReviewFocus.click();
    const reviewFocus = reviewDialog.locator('[name="focusId"]');
    await reviewFocus.selectOption("secondary-focus");
    await changeReviewFocus.click();
    await expect(reviewFocus).toBeHidden();
    await expect(reviewFocusTitle).toHaveText("Scanning before receiving · Supporting focus");
    await expect(reviewContext).toContainText("1 observation");
    await expect(reviewContext).toContainText("Opened up and played forward.");
    const date = reviewDialog.getByLabel("Follow-up date");
    await date.fill("2099-01-12");
    await reviewDialog.getByText("Complete", { exact: true }).click();
    await expect(date).toBeHidden();
    await expect(reviewDialog.getByRole("button", { name: "Complete focus", exact: true })).toBeVisible();
    await expect(reviewDialog.locator("[data-review-impact]")).toContainText("Player App");
    await reviewDialog.getByText("Adjust", { exact: true }).click();
    await expect(date).toHaveValue("2099-01-12");
    await expect(nextAction).toHaveAttribute("required");
    const review = {
      playerId: "p1",
      focusId: "secondary-focus",
      rowVersion: 1,
      decision: "adjust",
      followUpOn: "2099-01-12",
      progressSummary: "Scans before receiving under pressure.",
      evidenceSummary: "Opened up and played forward in training.",
      coachNote: null,
      nextAction: "Check the far shoulder before receiving.",
    };
    await progress.fill(review.progressSummary);
    await observationSummary.fill(review.evidenceSummary);
    await nextAction.fill(review.nextAction);
    await saveReview.click();
    await expect(reviewDialog.getByRole("alert")).toHaveText("Review temporarily unavailable.");
    review.reviewId = writes.find((write) => write.action === "complete-review").review.reviewId;
    expect(review.reviewId).toMatch(/^[a-f0-9-]{36}$/);
    await expect(reviewFocusTitle).toHaveText("Scanning before receiving · Supporting focus");
    await expect(progress).toHaveValue(review.progressSummary);
    await expect(observationSummary).toHaveValue(review.evidenceSummary);
    await expect(nextAction).toHaveValue(review.nextAction);
    await saveReview.click();
    await expect(reviewDialog).toHaveCount(0);
    expect(writes.filter((write) => write.action === "complete-review").map((write) => write.review)).toEqual([review, review]);
    expect(focuses.find((focus) => focus.id === "secondary-focus").status).toBe("Reviewed");
    if (width === 390) await page.setViewportSize({ width, height: 850 });

    await page.getByRole("button", { name: "Goals", exact: true }).click();
    await page.getByRole("button", { name: "Add goal (Supporting goal)", exact: true }).click();
    const goalForm = page.locator("[data-idp-save-goal]");
    await expect(goalForm.getByLabel("Goal type")).toHaveValue("supporting");
    await expect(goalForm.locator('[name="focusId"]')).toHaveValue("main-focus");
    await goalForm.locator('[name="focusId"]').selectOption("secondary-focus");
    await goalForm.locator('[name="title"]').fill("Scan before three receptions");
    const category = goalForm.locator('[name="category"]');
    await expect(category).toBeVisible();
    await category.selectOption("Psychological");
    await goalForm.getByLabel("Goal type").selectOption("leadership");
    await expect(category).toBeHidden();
    await goalForm.getByLabel("Goal type").selectOption("supporting");
    await expect(category).toBeVisible();
    await expect(category).toHaveValue("Psychological");
    await expect(goalForm.locator('[name="title"]')).toHaveValue("Scan before three receptions");
    const goalOptions = goalForm.locator(".idp-goal-more");
    const moreGoalOptions = goalOptions.locator("summary");
    const baseline = goalOptions.getByRole("spinbutton", { name: "Baseline", exact: true });
    await moreGoalOptions.click();
    await baseline.fill("1.234");
    await moreGoalOptions.click();
    await expect(baseline).toBeHidden();
    await goalForm.locator('button[type="submit"]').click();
    await expect(baseline).toBeVisible();
    expect(writes.filter((write) => write.action === "create-goal")).toHaveLength(0);
    await baseline.fill("1.25");
    await goalOptions.getByRole("textbox", { name: "Unit", exact: true }).fill("receptions");
    await moreGoalOptions.click();
    await goalForm.locator('button[type="submit"]').click();
    const supportingGoals = page.getByRole("region", { name: "Supporting goal", exact: true });
    await expect(supportingGoals.locator(".idp-goal-focus-label")).toContainText("Scanning before receiving");
    await expect(supportingGoals.locator(".idp-development-slot-empty")).toHaveCount(0);
    expect(goals[0]).toMatchObject({
      focusId: "secondary-focus", goalRole: "supporting", category: "Psychological", baselineValue: "1.25", unit: "receptions",
    });

    await expect(supportingGoals.locator(".idp-goal-card")).toContainText("Scan before three receptions");

    await page.getByRole("button", { name: "Add goal (Leadership goal)", exact: true }).click();
    await expect(goalForm.getByLabel("Goal type")).toHaveValue("leadership");
    await expect(category).toBeHidden();
    await expect(goalForm.locator('[name="focusId"]')).toHaveValue("");
    await expect(goalForm.locator('[name="focusId"] option[value="main-focus"]')).toHaveCount(1);
    await goalForm.locator('[name="title"]').fill("Call the trigger for the press");
    await goalForm.locator('button[type="submit"]').click();
    const leadershipGoals = page.getByRole("region", { name: "Leadership goal", exact: true });
    await expect(leadershipGoals.locator(".idp-goal-card.is-leadership")).toContainText("Call the trigger for the press");
    await expect(supportingGoals.locator(".idp-goal-card")).toContainText("Scan before three receptions");
    expect(goals[1]).toMatchObject({ focusId: "", goalRole: "leadership", category: "Leadership" });

    const editGoalTrigger = supportingGoals.getByRole("button", { name: "Edit", exact: true });
    await editGoalTrigger.click();
    const editGoal = page.getByRole("dialog", { name: "Edit development goal" });
    await expect(editGoal.getByLabel("Focus (optional)")).toHaveValue("secondary-focus");
    const goalDescription = editGoal.getByRole("textbox", { name: "Why it matters", exact: true });
    await expect(goalDescription).toBeVisible();
    await goalDescription.fill("See the forward pass earlier.");
    await moreGoalOptions.click();
    await expect(baseline).toHaveValue("1.25");
    await moreGoalOptions.click();
    await editGoal.getByLabel("Target", { exact: true }).fill("0");
    await editGoal.getByRole("button", { name: "Save goal", exact: true }).click();
    await expect(editGoal.getByRole("alert")).toBeVisible();
    await expect(editGoal.locator('[name="description"]')).toHaveValue("See the forward pass earlier.");
    await editGoal.getByRole("button", { name: "Save goal", exact: true }).click();
    await expect(editGoal).toHaveCount(0);
    await expect(supportingGoals.locator(".idp-goal-card")).toContainText("See the forward pass earlier.");
    await expect(editGoalTrigger).toBeFocused();
    expect(goals[0]).toMatchObject({ focusId: "secondary-focus", rowVersion: 2, targetValue: 0, baselineValue: "1.25", unit: "receptions" });
    await editGoalTrigger.click();
    await expect(editGoal.getByLabel("Target", { exact: true })).toHaveValue("0");
    await editGoal.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(editGoalTrigger).toBeFocused();

    await page.locator('.idp-profile-menu [data-idp-profile-view="player-board"]').click();
    await page.locator("[data-idp-board-new]").click();
    await page.getByRole("button", { name: "Start from scratch", exact: true }).click();
    await expect(page.locator(".idp-player-board-editor-save")).toBeEnabled();
    const editorName = page.locator(".idp-player-board-editor-name input");
    await expect(editorName).toBeVisible();
    await editorName.fill("Turn & accelerate");
    await expect(page.locator(".session-tacticalboard-modal h2")).toHaveText("Ryan Williams");
    if (width < 860) {
      await expect(page.getByRole("tab", { name: "Players", exact: true })).toHaveAttribute("aria-selected", "true");
      await expect(page.locator('[data-session-tactical-tool="cone"]')).toBeHidden();
      await page.getByRole("tab", { name: "Equipment", exact: true }).click();
    } else {
      await expect(page.locator('[data-session-tactical-tool="cone"]')).toBeVisible();
      await expect(page.locator('[data-session-tactical-tool="line"]')).toBeVisible();
    }
    await page.locator('[data-session-tactical-tool="cone"]').click();
    await expect(page.locator('[data-session-tactical-tool="cone"]')).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('[data-session-tactical-width]')).toBeHidden();
    const canvas = page.locator("[data-session-tactical-canvas]");
    await canvas.dblclick({ position: { x: 80, y: 100 } });
    await expect(page.locator(".session-tacticalboard-modal .session-tactical-cone")).toHaveCount(1);
    await page.locator('[data-session-undo-board]').click();
    await expect(page.locator(".session-tacticalboard-modal .session-tactical-cone")).toHaveCount(0);
    await page.locator('[data-session-redo-board]').click();
    await expect(page.locator(".session-tacticalboard-modal .session-tactical-cone")).toHaveCount(1);
    if (width < 860) await page.getByRole("tab", { name: "Draw", exact: true }).click();
    await page.locator('[data-session-tactical-tool="line"]').click();
    const toolSettings = page.locator(".idp-board-settings-menu > summary");
    await toolSettings.click();
    await expect(page.locator('[data-session-tactical-width]')).toBeVisible();
    await toolSettings.click();
    await page.locator('[data-idp-board-select-tool]').click();
    await canvas.dblclick({ position: { x: 120, y: 150 } });
    await expect(page.locator(".session-tacticalboard-modal .session-tactical-cone")).toHaveCount(1);
    if (width < 860) await page.getByRole("tab", { name: "Equipment", exact: true }).click();
    await expect(editorName).toHaveValue("Turn & accelerate");
    const nameBox = await editorName.boundingBox();
    expect(nameBox.x).toBeGreaterThanOrEqual(0);
    expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(width);
    await testInfo.attach(`exercise-editor-${width}.png`, { body: await page.locator(".session-library-modal-head").screenshot({ path: testInfo.outputPath(`exercise-editor-${width}.png`) }), contentType: "image/png" });
    await page.locator(".session-tacticalboard-toolbox").scrollIntoViewIfNeeded();
    await page.screenshot({ path: testInfo.outputPath(`toolbox-${width}.png`) });
    await page.locator(".idp-player-board-editor-save").click();
    await expect(page.locator('.idp-player-board-bank-list [data-idp-board-select="exercise-1"]')).toBeVisible();
    expect(interventions[0].focusId).toBe("");
    expect(interventions[0].title).toBe("Turn & accelerate");
    await expect(page.locator('[data-idp-board-select="exercise-1"]')).toContainText("Turn & accelerate");
    expect(interventions[0].boardState.tacticalElements).toHaveLength(1);
    const drawing = structuredClone(interventions[0].boardState);
    await page.locator('[data-idp-board-edit-details="exercise-1"]').click();
    await page.locator("[data-idp-board-title]").fill("Receive and turn");
    await page.locator("[data-idp-board-focus]").selectOption("secondary-focus");
    await page.locator(".idp-exercise-link-details [data-idp-board-save]").click();
    await expect(page.locator('[data-idp-board-select="exercise-1"]')).toContainText("Receive and turn");
    expect(interventions).toHaveLength(1);
    expect(interventions[0].focusId).toBe("secondary-focus");
    expect(interventions[0].boardState).toEqual(drawing);
    await expect(page.locator(".idp-exercise-entry .idp-exercise-link-details")).toHaveCount(0);
    await page.locator("[data-idp-board-open]").click();
    await expect(editorName).toHaveValue("Receive and turn");
    await editorName.fill("Receive and turn again");
    await expect(page.locator(".session-tacticalboard-modal .session-tactical-cone")).toHaveCount(1);
    await page.locator(".idp-player-board-editor-save").click();
    await expect(page.locator('[data-idp-board-select="exercise-1"]')).toContainText("Receive and turn again");
    expect(interventions).toHaveLength(1);
    expect(interventions[0].focusId).toBe("secondary-focus");
    expect(interventions[0].boardState).toEqual(drawing);
    await page.locator('[data-idp-board-edit-details="exercise-1"]').click();
    await page.locator("[data-idp-board-focus]").selectOption("");
    await page.locator(".idp-exercise-link-details [data-idp-board-save]").click();
    await expect.poll(() => interventions[0].focusId).toBe("");
    expect(interventions[0].boardState).toEqual(drawing);
    await page.locator("[data-idp-board-new]").click();
    await page.getByRole("button", { name: "Start from scratch", exact: true }).click();
    await page.locator(".idp-player-board-editor-save").click();
    await expect(page.locator('[data-idp-board-select="exercise-2"]')).toBeVisible();
    await page.locator('[data-idp-board-edit-details="exercise-1"]').click();
    await expect(page.locator("[data-idp-board-title]")).toHaveValue("Receive and turn again");
    await page.locator("[data-idp-board-title]").fill("Receive, scan and turn");
    await page.locator(".idp-exercise-link-details [data-idp-board-save]").click();
    await expect(page.locator('[data-idp-board-select="exercise-1"]')).toContainText("Receive, scan and turn");
    expect(interventions.find((item) => item.id === "exercise-1").boardState).toEqual(drawing);
    const identity = { id: "exercise-1", playerId: "p1" };
    expect(writes.filter(({ action }) => action === "update-intervention").map(({ intervention }) => intervention)).toEqual([
      { ...identity, rowVersion: 1, title: "Receive and turn", focusId: "secondary-focus" },
      { ...identity, rowVersion: 2, title: "Receive and turn again" },
      { ...identity, rowVersion: 3, focusId: "" },
      { ...identity, rowVersion: 4, title: "Receive, scan and turn" },
    ]);
    await expect(page.locator(".idp-player-board-sidebar > .idp-exercise-link-details")).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Individual exercise bank" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Current IDP focus" })).toHaveCount(0);
    await testInfo.attach(`exercise-bank-${width}.png`, { body: await page.screenshot(), contentType: "image/png" });

    await page.locator('[data-idp-board-select="exercise-2"]').click();
    await page.locator('.idp-exercise-entry [data-idp-board-delete="exercise-1"]').click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    expect(writes.filter((write) => write.action === "archive-intervention")).toHaveLength(0);
    rejectDelete = true;
    await page.locator('.idp-exercise-entry [data-idp-board-delete="exercise-1"]').click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete exercise", exact: true }).click();
    await expect(page.getByText("Exercise changed. Reload before deleting.", { exact: true })).toBeVisible();
    await expect(page.locator('[data-idp-board-select="exercise-1"]')).toBeVisible();
    expect(interventions).toHaveLength(2);
    rejectDelete = false;
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
    await page.locator('.idp-exercise-entry [data-idp-board-delete="exercise-1"]').click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete exercise", exact: true }).click();
    await expect(page.locator('[data-idp-board-select="exercise-1"]')).toHaveCount(0);
    await expect(page.locator('[data-idp-board-select="exercise-2"]')).toBeVisible();
    expect(interventions.map((item) => item.id)).toEqual(["exercise-2"]);
    expect(focuses.find((focus) => focus.id === "main-focus").title).toBe(mainFocusTitle);
    expect(writes.every((write) => [
      "assign-owner", "create-focus", "add-evidence", "update-evidence", "complete-review", "create-goal", "update-goal",
      "create-intervention", "update-intervention", "archive-intervention",
    ].includes(write.action))).toBe(true);
  });
}
