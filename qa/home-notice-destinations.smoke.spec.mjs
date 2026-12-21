import { expect, test } from "@playwright/test";

test("Home opens only read-only role destinations and cancels stale requests", async ({ page }) => {
  await page.route("**/__notice_destinations__", route => route.fulfill({ contentType: "text/html", body: "<main></main>" }));
  await page.goto("/__notice_destinations__");
  const events = await page.evaluate(async () => {
    const { openNoticeDestination } = await import("/src/modules/home/home-notice-destinations.mjs");
    const root = document.querySelector("main");
    const events = [];
    root.onclick = event => events.push(event.target.id);
    const user = { id: "coach", teamId: "team" };
    const api = {
      doc: document, getUser: () => user, getTeam: u => ({ id: u.teamId }),
      getActive: () => root.dataset.workspaceView,
    };
    const open = (kind, row = {}) => openNoticeDestination({ kind, workspace: api.getActive(), ...row }, api);
    const tick = () => new Promise(resolve => setTimeout(resolve, 0));
    root.dataset.workspaceView = "medical-team";
    const tabs = '<button type="button" id="inbox" data-medical-ops-tab="signals"></button>' +
      '<button type="button" id="cases" data-medical-ops-tab="cases"></button>';
    open("body-medical");
    root.innerHTML = tabs;
    await tick();
    open("medical-followup");
    open("rtp-review");
    root.innerHTML = "";
    open("body-medical");
    user.teamId = "other";
    root.innerHTML = tabs;
    await tick();

    root.dataset.workspaceView = "idp";
    root.innerHTML = '<input data-idp-search><button type="button" id="mine" data-idp-filter-option="owner" data-idp-filter-value="coach"></button>' +
      '<div data-idp-player="one"><button class="idp-overview-player-button" id="profile" type="button"></button></div>' +
      '<article class="idp-player-reflections"><button type="button" data-idp-staff-player-feedback id="receipt"></button></article>';
    open("reflections");
    open("reflections", { playerId: "one" });

    root.dataset.workspaceView = "performance-room";
    root.innerHTML = '<button type="button" id="checkins" data-pr-action="view" data-pr-value="checkins"></button>' +
      '<button type="button" id="week" data-pr-action="view" data-pr-value="load-plan"></button>' +
      '<button type="button" id="review" data-pr-action="plan-team-view" data-pr-value="review"></button>' +
      '<button type="button" id="distance" data-pr-action="plan-review-metric" data-pr-value="distance"></button>' +
      '<button type="button" id="edit" data-pr-action="plan-review-edit"></button>';
    open("body-performance");
    open("session-load");
    open("body-medical");
    return events;
  });
  expect(events).toEqual(["inbox", "inbox", "cases", "mine", "mine", "profile", "checkins", "week", "review", "distance"]);
});
