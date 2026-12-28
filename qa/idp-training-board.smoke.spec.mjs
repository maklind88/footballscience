import { expect, test } from "@playwright/test";
import { idpTrainingExercises } from "../src/modules/idp/idp-training-exercises.mjs";

for (const width of [1450,390]) {
  test("Scheduled coaching decision in Squad and Player Board · " + width, async ({page}, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    const profile = { playerId: "p1", playerName: "Test Centre Back", position: "CB", ownerId: "coach-a", status: "active" };
    const focus = { id: "f1", title: "Ball Carrying", status: "Active", category: "Technical" };
    const interventions = [{ id: "saved", playerId: "p1", focusId: "f1", title: "Existing exercise", status: "active", rowVersion: 1 }];
    const cards = idpTrainingExercises({ focus, position: "CB" });
    const row = { status: "pending", playerId: "p1", activityId: "am", date: "2027-01-12", stage: "train",
      focusId: "f1", level: "main", focus: focus.title, skill: "Drive & Release", availability: "check",
      version: "0", card: cards[0], canManage: true, theme: "Build Up",
      alternatives: cards.map(c => ({ ...c, focusId: "f1", focus: focus.title })),
    };
    const writes = [];
    await page.route("**/__idp-scheduled", route => route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html><head><link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/src/modules/idp/idp.css"></head><body style="margin:0"><main id="idpWorkspace"></main></body></html>',
    }));
    await page.route("**/api/idp?*", route => {
      const request = route.request();
      const params = new URL(request.url()).searchParams;
      const action = params.get("action");
      if (request.method() === "POST") {
        const body = request.postDataJSON();
        writes.push({ action, player: params.get("playerId"), ...body });
        row.version = String(writes.length);
        row.status = body.decision;
        row.card = cards.find(c => c.id === body.exerciseId);
        if (row.status === "completed") row.review = { minutes: body.actualMinutes || row.card.minutes, ...body };
        return route.fulfill({ json: { ok: true } });
      }
      if (action === "training") return route.fulfill({ json: { ok: true, rows: params.get("playerId") ? [row] :
        [{ playerId: "p1", date: row.date, status: row.status, available: true }] } });
      return route.fulfill({ json: action === "dashboard" ? { players: [{ profile, focus }] } : { profile, focuses: [focus], interventions } });
    });
    await page.goto("/__idp-scheduled");
    await page.evaluate(async () => {
      const module = await import("/src/modules/idp/index.mjs");
      const root = document.getElementById("idpWorkspace");
      root.addEventListener("click", module.handleClick);
      root.addEventListener("input", module.handleInput);
      module.render({ ui: { idpWorkspace: root }, win: window, canEdit: () => true,
        currentUser: { id: "coach-a", role: "coach" } });
    });
    const link = page.locator('[data-idp-assigned="true"] [data-idp-training-link]');
    await expect(link).toContainText("New IDP exercise");
    await link.click();
    const panel = page.locator(".idp-training-card");
    const pitch = page.locator(".idp-training-pitch svg");
    const button = name => page.locator('[data-idp-training="' + name + '"]');
    await expect(panel).toContainText("Receive, Drive & Release");
    await expect(panel).toContainText("Main focus · Ball Carrying");
    await expect(pitch).toBeVisible();
    await expect(page.locator("[data-idp-board-select]")).toHaveCount(1);
    await page.screenshot({ path: testInfo.outputPath("board.png"), fullPage: true });
    for (const el of [panel,pitch]) {
      const rect = await el.boundingBox();
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.width).toBeLessThanOrEqual(width + 1);
    }
    await page.locator("[data-idp-board-select]").click();
    await expect(pitch).toHaveCount(0);
    await button("diagram").click();
    await expect(pitch).toBeVisible();
    expect(writes).toEqual([]);
    await panel.getByText("Change",{exact:true}).click();
    await panel.locator('[name="exercise"]').selectOption("1");
    await button("changed").click();
    await expect(panel).toContainText("Less pressure");
    await button("approved").click();
    await page.locator("[data-platform-confirm-ok]").click();
    await button("completed").click();
    await panel.locator(".idp-training-review summary").click();
    await panel.locator('[name="rating"]').selectOption({label:"Improving"});
    await panel.locator('[name="measurement"]').fill("7/10 clean");
    await button("review").click();
    await expect(panel).toContainText("Improving");
    expect(writes.map(w => w.decision)).toEqual(["changed","approved","completed","completed"]);
    expect(writes.every(w => w.action === "training" && w.player === "p1" && w.activityId === "am")).toBe(true);
    expect(writes[1].confirmed).toBe(true);
    expect(writes[3].measurement).toBe("7/10 clean");
    expect(errors).toEqual([]);
  });
}
