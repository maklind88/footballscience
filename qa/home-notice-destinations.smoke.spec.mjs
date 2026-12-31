import { expect, test } from "@playwright/test";
import { noticeRows } from "../src/modules/home/home-notice-rows.mjs";

test("Only one authorized player may be opened directly, regardless of local roster completeness", () => {
  const notice = { kind: "reflections", date: "2026-12-01", revision: "e".repeat(64), count: 1, playerIds: ["one"] };
  const player = { id: "one", name: "Player One", number: "8", photoUrl: "javascript:bad" };
  const rows = (item, profiles = true, people = [player]) => noticeRows({ role: "coach", notices: [item] }, {
    getWorkspaces: () => [{ id: "home" }, { id: "idp" }, ...(profiles ? [{ id: "player-profiles" }] : [])],
    getPlayers: () => people,
  })[0];
  expect(rows(notice).playerId).toBe("one");
  expect(rows(notice).senders).toEqual([{ name: "Player One", photoUrl: "" }]);
  expect(rows(notice, false).senders).toBeUndefined();
  for (const people of [[], [player, player], [{ ...player, archived: true }], [{ ...player, countsInSquad: false }]]) {
    expect(rows(notice, true, people).title).toBe("1 player shared feedback");
  }
  expect(rows({ ...notice, count: 2, playerIds: ["one", "two"] }).senders).toBeUndefined();
  expect(rows(notice, false).playerId).toBeUndefined();
  expect(rows({ ...notice, count: 2, playerIds: ["one", "two"] }).playerId).toBeUndefined();
  expect(rows({ ...notice, count: 2 }).playerId).toBeUndefined();
  expect(rows({ ...notice, playerIds: [] }).playerId).toBeUndefined();
});

test("An IDP proposal only names an exact, active player from the coach's authorized Squad", () => {
  const item = { kind: "idp-training", date: "2026-12-01", revision: "e".repeat(64), playerId: "one" };
  const player = { id: "one", name: "Player One" };
  const rows = ({ role = "coach", hidden, archived = [], players = [player] } = {}) =>
    noticeRows({ role, today: item.date, notices: [item, item] }, {
      getWorkspaces: () => ["home", "idp", "schedule", "player-profiles"].filter(key => key !== hidden).map(id => ({ id })),
      getPlayers: () => players, getArchivedPlayers: () => archived,
    });
  expect(rows({ role: "admin" })).toMatchObject([{
    playerId: "one", title: "IDP exercise ready · Player One", detail: "Today · Review on Player Board", sticky: true,
  }]);
  for (const hidden of ["home", "idp", "schedule", "player-profiles"]) expect(rows({ hidden })).toEqual([]);
  expect(rows({ role: "performance" })).toEqual([]);
  expect(rows({ archived: [player] })).toEqual([]);
  for (const players of [[], [player, player], [{ ...player, id: "other" }]]) {
    expect(rows({ players })[0].title).toBe("IDP exercise ready");
  }
});

test("Grant's Home action opens Needs reply and clears any prior squad search", async ({ page }) => {
  const [row] = noticeRows({ role: "performance", notices: [{ kind: "leadership", count: 1, date:"2026-12-31", revision:"e".repeat(64) }] },
    { getWorkspaces: () => [{id:"home"},{id:"idp"}], getPlayers: () => [] });
  expect(row.title).toBe("1 player needs a reply");
  await page.route("**/__leadership_link__", route => route.fulfill({ contentType: "text/html",
    body: '<main data-workspace-view="idp"><button type="button" data-idp-overview-mode="leadership">Leadership</button></main>' }));
  await page.goto("/__leadership_link__");
  await page.evaluate(async notice => {
    const { openNoticeDestination } = await import("/src/modules/home/home-notice-destinations.mjs");
    const main = document.querySelector("main");
    main.querySelector("button").onclick = () => setTimeout(() => {
      main.innerHTML = '<input data-idp-search value="previous"><button type="button" data-idp-leadership-action="needs">Needs reply</button>';
      main.querySelector("button").onclick = event => event.target.setAttribute("aria-pressed","true");
    },0);
    openNoticeDestination(notice, { doc:document, getActive:()=>"idp", getTeam:()=>({id:"team"}),
      getUser:()=>({id:"head",role:"performance"}) });
  },row);
  await expect(page.getByRole("button",{ name:"Needs reply" })).toHaveAttribute("aria-pressed","true");
  await expect(page.locator("input")).toHaveValue("");
});

test("Home opens the feedback dialog only for an exact player and cancels stale requests", async ({ page }) => {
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
      '<article data-idp-profile-player="other"><button type="button" data-idp-staff-player-feedback id="wrong"></button></article>';
    open("reflections");
    open("reflections", { playerId: "one" });
    await tick();
    root.innerHTML = '<article data-idp-profile-player="one"><button type="button" data-idp-staff-player-feedback id="feedback"></button></article>';
    await tick();

    root.innerHTML = '<input data-idp-search><div data-idp-player="one" data-idp-assigned="false">' +
      '<button type="button" class="idp-overview-player-button" id="reassigned"></button></div>';
    open("idp-training", { playerId: "one" });
    await tick();
    user.teamId = "another-team";
    root.innerHTML = root.innerHTML.replace('assigned="false"', 'assigned="true"');
    await tick();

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
  expect(events).toEqual(["inbox", "inbox", "cases", "mine", "mine", "profile", "feedback", "checkins", "week", "review", "distance"]);
});
