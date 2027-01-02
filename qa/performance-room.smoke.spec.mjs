import { expect, test } from "@playwright/test";

const day = "2026-11-25";
const scheduleKey = "football-schedule-v1";
const periodizationKey = "football-periodization-v2";
const sessionKey = "football-session-planner-v3";
const squadKey = "football-player-profiles-v1";
const medicalKey = "football-medical-team-v1";

async function boot(page, { fromSquad = false, coach = false, backend } = {}) {
  await page.clock.setFixedTime(new Date(`${backend?.today ?? day}T15:00:00Z`));
  const entries = {
    [scheduleKey]: { events: [
      ...(backend?.extraEvents ?? []),
      { id: "qa-first", date: "2026-11-23", title: "First match", type: "match", time: "19:00" },
      { id: "qa-training", date: day, title: "Midweek training", type: "training", time: "10:00" },
      { id: "qa-meeting", date: day, title: "Staff meeting", type: "meeting", time: "08:30" },
      { id: "qa-next", date: "2026-11-28", title: "Second match", type: "match", time: "19:30" },
    ] },
    [periodizationKey]: { days: { [day]: { physicalLoad: "High", daySchedule: "Training" } } },
    [sessionKey]: { selectedDate: day, sessions: {
      [day]: { blocks: [
        { id: "qa-block", title: "Build-up games", minutes: 25, libraryExerciseId:"lib1" },
        { id: "qa-block-2", title: "Transition games", minutes: 35 },
      ] },
      "2026-11-17": { blocks: [{ id: "qa-block-3", title: "Previous week", minutes: 20 }] },
    } },
    [squadKey]: { schemaVersion: 3, rosterVersion: "qa-performance", players: [
      { id: "qa-player-a", name: "Alex Example", number: "8", position: "Midfielder", rosterType: "squad" },
      { id: "qa-player-b", name: "Blair Example", number: "4", position: "Defender", rosterType: "squad" },
      { id: "qa-player-c", name: "Casey Example", number: "6", position: "Midfielder", rosterType: "squad" },
      ...(backend?.extraPlayers ?? []),
    ] },
    [medicalKey]: { rosterVersion: "qa-performance", players: [
      { id: "qa-player-a", name: "Alex Example" }, { id: "qa-player-b", name: "Blair Example" },
      { id: "qa-outside", name: "Outside Roster" },
      ...(backend?.extraPlayers ?? []),
    ], records: [
      ...(backend?.extraPlayers ?? []).map(({ id }) =>
        ({ id: `medical-${id}`, playerId: id, date: day, participation: 0, status: "unavailable" })),
      { id: "qa-a", playerId: "qa-player-a", date: day, participation: 100, status: "full" },
      { id: "qa-b", playerId: "qa-player-b", date: day, participation: 50, status: "modified", comment: "Private clinical note" },
      { id: "qa-c", playerId: "qa-outside", date: day, participation: 0, status: "unavailable" },
    ] },
  };
  if (backend) await attachLoadPlanRoutes(page, entries, backend);
  else await page.addInitScript((entries) => {
    for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, JSON.stringify(value));
  }, entries);
  await page.goto(`/?workspace=${fromSquad ? "player-profiles" : "performance-room"}${coach ? "&performancePlan=coach" : ""}`, { waitUntil: "domcontentloaded" });
  if (fromSquad) return page.locator("#playerProfilesWorkspace");
  const room = page.locator("#performanceWorkspace");
  await expect(room.getByRole("heading", { name: "Performance Room" })).toBeVisible();
  return room;
}

async function attachLoadPlanRoutes(page, entries, backend) {
  const user = {
    id: "performance-fixture-user", email: "qa-performance@footballscience.test",
    user_metadata: { firstName: "QA", lastName: "Performance", username: "qa.performance" },
    app_metadata: { role: "admin", status: "active", teamId: "team-north-carolina-courage" },
  };
  await page.addInitScript(() => { window.__footballScienceQaForceCentralState = true; });
  await page.route("**/npm/@supabase/supabase-js@2/**", (route) => route.fulfill({ contentType: "text/javascript", body: `
    const session = ${JSON.stringify({ access_token: "qa-load-plan-token", user })};
    window.supabase = { createClient: () => ({ auth: {
      getSession: async () => ({ data: { session }, error: null }),
      refreshSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    } }) };` }));
  await page.route("**/api/client-config", (route) => route.fulfill({ json: {
    ok: true, url: "https://qa.supabase.co", anonKey: "qa-public-key", hasServiceRoleKey: true,
  } }));
  await page.route("**/api/admin-users**", (route) => route.fulfill({ json: { ok: true, user, users: [user], canPreviewWorkspaces: true } }));
  await page.route("**/api/presence**", (route) => route.fulfill({ json: { ok: true, entries: [] } }));
  await page.route("**/api/app-state**", (route) => {
    if (route.request().method() !== "GET") return route.fulfill({ json: { ok: true } });
    const keys = (new URL(route.request().url()).searchParams.get("keys") || "").split(",");
    return route.fulfill({ json: {
      ok: true,
      entries: Object.fromEntries(keys.filter((key) => key in entries).map((key) => [key, JSON.stringify(entries[key])])),
      metadata: Object.fromEntries(keys.filter((key) => key in entries).map((key) => [key, { revision: 1 }])),
      absentKeys: keys.filter((key) => !(key in entries)),
    } });
  });
  await page.route("**/api/performance-load-plan**", async (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer qa-load-plan-token");
    const params = new URL(request.url()).searchParams;
    if (["coach-brief","coach-receipt"].includes(params.get("view"))) {
      const row = request.method() === "POST" ? request.postDataJSON() : Object.fromEntries(params);
      const brief = backend.brief?.(row,request.method()) ?? { revision:0, canPublish:backend.canEdit, receipts:0 };
      return route.fulfill({json:{ok:true,activityId:row.activityId,date:row.date,brief}});
    }
    if (params.get("view") === "gps-devices" && backend.devices) {
      return route.fulfill({json:{ok:true,...Object.fromEntries(params), ...backend.devices(request,params)}});
    }
    if (params.get("view") === "source-register") {
      return route.fulfill({json:{ok:true,kind:params.get("kind"),week:params.get("week"),revision:0,changed:0,items:[],
        ...backend.register?.(request,params)}});
    }
    if (params.get("view") === "gps-test-report") {
      return route.fulfill({ json: { ok: true, ...(backend.gpsTestReport?.(request) ?? { eligible: false, report: null }) } });
    }
    if (params.get("view") === "wellness-test") {
      expect(request.method()).toBe("GET");
      expect([...params.keys()].sort()).toEqual(["view", "week"]);
      return route.fulfill(await backend.testWellness(params.get("week")));
    }
    if (params.get("view") === "checkins" && backend.checkins) {
      return route.fulfill({ json: { ok: true, week: params.get("week"), ...backend.checkins(request, params, entries) } });
    }
    if (request.method() === "GET") {
      const week = params.get("week");
      if (params.get("view") === "gps-player-baseline") {
        return route.fulfill({ json: { ok: true, week, playerId: params.get("player"), gpsBaseline: {
          status: "ready", from: "2026-10-26", through: "2026-11-22", minimumSessions: 3,
          byType: backend.priorByType,
          metrics: { distance: { count: 4, average: 5150 }, hsr: { count: 3, average: 420 }, sprint: { count: 2, average: 70 } },
        } } });
      }
      if (params.get("view") === "gps-history") {
        backend.historyReads?.push(week);
        return route.fulfill({ json: { ok: true, week, history: { status: "ready", rows: backend.history?.[week] ?? [] } } });
      }
      if (params.get("view") === "gps-range") {
        const from = params.get("from");
        const through = params.get("through");
        backend.rangeReads?.push([from, through]);
        const gpsRange = backend.readRange ? await backend.readRange(from, through) : backend.gpsRange;
        return route.fulfill({ json: { ok: true, from, through, gpsRange } });
      }
      const planningSources = {
        playerIds: entries[squadKey].players.map(({ id }) => id),
        activityIds: entries[scheduleKey].events.filter(({ type }) => type !== "meeting").map(({ id }) => id),
      };
      return route.fulfill({ json: { ok: true, week, canEdit: backend.canEdit, goalBasis: params.get("goalBasis"), records: backend.records, planningSources, gpsActuals: backend.gpsActuals } });
    }
    const { week, records } = request.postDataJSON();
    backend.savedReason = request.postDataJSON().reason;
    backend.writes.push(records);
    const storedBy = (record) => `${record.kind}|${record.subjectKey}|${record.activityId}`;
    if (records.some((record) => record.revision !==
      (backend.records.find((saved) => storedBy(saved) === storedBy(record))?.revision ?? 0))) {
      return route.fulfill({ status: 409, json: { ok: false, reason: "The plan has changed. Reload saved values before editing again." } });
    }
    const saved = records.map((record) => ({ ...record, revision: record.revision + 1 }));
    backend.records = [...backend.records.filter((record) => !saved.some((edit) => storedBy(edit) === storedBy(record))), ...saved];
    return route.fulfill({ json: { ok: true, week, canEdit: backend.canEdit, records: saved } });
  });
}

test("Overview on an empty week opens upcoming days across the season boundary without inventing sessions", async ({page}, testInfo) => {
  const backend = {
    today: "2026-12-27", writes: [], canEdit: true,
    records: [{ kind: "plan", subjectKey: "player:qa-player-a", activityId: "january", revision: 1,
      targets: { distance: 7424, hsr: 350, sprint: 100 } }],
    extraEvents: [
      { id: "january", title: "Training", type: "training", date: "2027-01-05", time: "10:00" },
      { id: "lift", title: "Gym", type: "training", date: "2027-01-07", time: "14:00" },
      { id: "pitch", title: "Pitch", type: "training", date: "2027-01-07", time: "09:00" },
      { id: "friendly", title: "Friendly", type: "match", date: "2027-01-16", time: "19:30" },
      { id: "meeting", title: "Staff only", type: "meeting", date: "2027-01-04" },
    ],
    checkins(request, params, entries) {
      return { players: entries[squadKey].players, activities: [], wellness: [], rpe: [], linkedPlayerIds: ["qa-player-a"] };
    },
  };
  await page.setViewportSize({ width: 1470, height: 763 });
  const room = await boot(page, { backend });
  const desk = room.locator(".pr-overview");
  const days = desk.getByRole("region", { name: "Upcoming sessions" }).getByRole("button");
  await expect(days).toHaveCount(3);
  await expect(desk.locator(".pr-brief-head")).toHaveCount(0);
  await expect(desk.getByText("No training or match scheduled")).toHaveCount(0);
  await expect(desk.getByRole("button", {name: "Session details"})).toHaveCount(0);
  const plot = desk.locator(":scope > .pr-week-plot:first-child");
  const picker = plot.getByLabel("Selected date");
  await expect(room.locator("[data-pr-date-picker]")).toHaveCount(1);
  await expect(plot.getByRole("group", {name: "Select day"}).getByRole("button")).toHaveCount(7);
  await expect(plot.locator(".pr-day-bars")).toHaveCount(0);
  await expect(plot.locator(".pr-week-range")).toContainText(/21.*27 Dec 2026/);
  await plot.getByRole("button", { name: "Next week" }).click();
  await expect(picker).toHaveValue("2027-01-03");
  await expect(plot.locator(".pr-week-range")).toContainText(/28 Dec 2026.*3 Jan 2027/);
  await page.setViewportSize({ width: 320, height: 844 });
  expect(await room.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1470, height: 763 });
  await plot.getByRole("button", { name: "Previous week" }).click();
  await expect(picker).toHaveValue("2026-12-27");
  await picker.fill("2027-01-10");
  await expect(plot.locator('[data-pr-action="day"][aria-pressed="true"]')).toBeFocused();
  await expect(plot.locator(".pr-week-range")).toBeVisible();
  await expect(plot.locator(".pr-week-range")).toContainText(/4.*10 Jan 2027/);
  await expect(plot.getByRole("button", { name: /5 Jan, Training/ })).toContainText("7.424");
  await expect(plot.locator(".pr-column-plan")).toHaveCount(1);
  await expect(plot.locator(".pr-column-gps")).toHaveCount(0);
  await expect(desk.locator(".pr-brief-head")).toHaveCount(0);
  expect((await plot.boundingBox()).y).toBeLessThan((await days.first().boundingBox()).y);
  await page.screenshot({ path: testInfo.outputPath("overview-jan-10.png") });
  await plot.getByRole("button", { name: "Go to current date" }).click();
  await expect(picker).toHaveValue(backend.today);
  await expect(plot.locator(".pr-column-plan")).toHaveCount(0);
  await expect(desk.getByRole("button", {name: "Open Schedule"})).toHaveCount(0);
  await expect(days.first()).toContainText("5 Jan 2027");
  await expect(days.last()).toContainText("Friendly");
  await expect(desk.locator(".pr-brief-group")).toHaveCount(1);
  await expect(days.nth(1)).toContainText("Pitch · Gym");
  await expect(desk.getByText("No wellness reports for this date")).toBeVisible();
  await expect(desk.getByText(/accounts linked/)).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("overview-off.png") });
  await desk.getByText("Response details").click();
  await expect(desk.getByText("1 of 3 accounts linked")).toBeVisible();
  await desk.getByText("Response details").click();
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await room.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath("overview-off-" + width + ".png") });
  }
  await days.nth(1).click();
  const sessions = desk.getByRole("group", {name: "Sessions on selected day"});
  await expect(sessions.getByRole("button", {name: /Pitch/})).toBeVisible();
  await sessions.getByRole("button", {name: /Gym/}).click();
  await expect(desk.getByRole("heading", {name: "Gym"})).toBeVisible();
  await expect(desk.getByRole("button", {name: "Session details"})).toBeVisible();
  await expect(desk.getByText("No verified GPS measurements")).toHaveCount(0);
  expect(backend.writes).toEqual([]);
});

test("Players keeps week totals, search and availability aligned with the profile", async ({ page }, testInfo) => {
  const backend = {
    canEdit: true, writes: [],
    extraEvents: [{ id: "qa-drills", date: "2026-11-26", type: "training", title: "Drills" }],
    records: [{ kind: "plan", subjectKey: "player:qa-player-a", activityId: "qa-training", revision: 1,
      targets: { distance: 6000, hsr: 500, sprint: 0 } }],
    gpsActuals: { status: "ready", rows: [
      { playerId: "qa-player-a", activityId: "qa-training", metrics: { distance: 5700, hsr: 450, sprint: 0 }, comparable: ["distance", "sprint"] },
      { playerId: "qa-player-a", activityId: "qa-first", metrics: { distance: 10000 } },
      { playerId: "qa-player-a", activityId: "qa-drills", metrics: { distance: 8000 } },
    ] },
  };
  await page.setViewportSize({ width: 1470, height: 763 });
  const room = await boot(page, { backend });
  await room.getByRole("button", { name: "Players", exact: true }).click();
  const list = room.locator(".pr-roster");
  await expect(list).toBeVisible();
  await expect(room.locator(".pr-subnav button")).toHaveText(["Squad", "Testing", "Baselines"]);
  const alex = list.getByRole("button", { name: /Alex Example/ });
  await expect(alex).toContainText("5.7 km");
  await expect(alex).toContainText("6 km");
  await expect(alex).toContainText("1/2 sessions");
  await expect(alex).toContainText("500 m");
  await expect(alex).not.toContainText("450 m");
  await expect(alex.locator(".pr-roster-measured")).toHaveCount(2);
  await expect(alex.locator(".pr-roster-measured").last()).toContainText("0 m");
  await expect(list.getByRole("button", { name: /Casey Example/ })).not.toContainText("0 m");
  await page.screenshot({ path: testInfo.outputPath("players-week.png") });
  for (const width of [960, 390, 320]) {
    await page.setViewportSize({ width, height: 845 });
    expect(await room.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath("players-week-" + width + ".png") });
  }
  await list.getByRole("combobox").selectOption("Midfielder");
  await expect(list.getByRole("button", { name: "All", exact: true })).toHaveText("All 2");
  const search = list.getByRole("searchbox");
  await search.fill("#8");
  await expect(list.getByRole("heading", { name: "1 player" })).toBeVisible();
  await alex.click();
  await expect(room.getByRole("table").filter({ hasText: "GPS to date" })).toContainText("5.7 km");
  await expect(room.getByRole("table").filter({ hasText: "GPS to date" })).toContainText("−0.3 km");
  await room.getByRole("button", { name: /Back to players/ }).click();
  await expect(search).toHaveValue("#8");
  await expect(alex).toBeFocused();
  await expect(list.getByRole("combobox")).toHaveValue("Midfielder");
  await list.getByRole("button", { name: "Not set" }).click();
  await expect(list.getByText("No players match these filters.")).toBeVisible();
  await list.getByRole("button", { name: "Clear filters" }).click();
  await expect(search).toBeFocused();
  await expect(alex).toBeVisible();
  await expect(list.getByRole("button", { name: /Blair Example.*Modified/ })).toBeVisible();
  expect(backend.writes).toEqual([]);
});


test("Player profile connects the selected activity, personal reports and like-for-like progress", async ({ page }, testInfo) => {
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const playerId = "qa-player-a";
  const requests = [];
  const backend = {
    canEdit: true, writes: [],
    extraEvents: [
      {id:"qa-first-training",date:"2026-11-24",type:"training",title:"Passing",time:"10:00"},
      {id:"qa-recovery",date:day,type:"recovery",title:"Afternoon recovery",time:"15:00"},
      {id:"qa-future",date:"2026-11-26",type:"training",title:"Finishing",time:"10:00"},
    ],
    records: [
      {kind:"baseline",subjectKey:"player:"+playerId,activityId:"",revision:1,targets:{distance:6100}},
      ...["qa-first-training","qa-training","qa-future"].map(activityId => ({
        kind:"plan",subjectKey:"player:"+playerId,activityId,revision:1,targets:{distance:6000,hsr:420,sprint:100},
      })),
    ],
    priorByType: {
      training: {distance:{average:5000,count:3},hsr:{average:370,count:3},sprint:{average:null,count:1}},
      recovery: {distance:{average:1500,count:3}}, match:{},
    },
    gpsActuals:{status:"ready",rows:[
      {playerId,activityId:"qa-first",metrics:{distance:9500},comparable:["distance"]},
      {playerId,activityId:"qa-first-training",metrics:{distance:5000,hsr:302,sprint:0},comparable:["distance","hsr","sprint"]},
      {playerId,activityId:"qa-training",sessionDurationMinutes:95,metrics:{distance:7000,hml:955,hsr:412,sprint:144,maxSpeed:30.2,accelerations:22,decelerations:20},comparable:["distance","hsr"]},
      {playerId,activityId:"qa-recovery",metrics:{distance:1000},comparable:["distance"]},
      {playerId,activityId:"qa-future",metrics:{distance:8000},comparable:["distance"]},
    ]},
    register:()=>({items:[{playerId,activityId:"qa-training",date:day,minutes:65}]}),
    checkins(request,params,entries) {
      requests.push(params.get("player"));
      return {players:entries[squadKey].players,activities:entries[scheduleKey].events,linkedPlayerIds:[playerId],
        wellness:[
          {playerId,date:day,source:"player",wellnessScore:4.2,seasonAverage:3.8,seasonCount:4,
            sleepMinutes:480,fatigue:"3 / 5",soreness:"2 / 5",stress:"2 / 5",sleepQuality:"4 / 5",painAreaLabels:["Private note"]},
          {playerId,date:day,score:82.5},
          {playerId:"qa-player-b",date:day,score:55},
        ],
        rpe:[
          {playerId,activityId:"qa-training",date:day,rating:6},
          {playerId,activityId:"qa-recovery",date:day,rating:2},
          {playerId:"qa-player-b",activityId:"qa-training",date:day,rating:9},
        ]};
    },
  };
  await page.setViewportSize({ width:1470, height:763 });
  const room = await boot(page,{backend});
  const go = name => room.getByRole("button",{name,exact:true}).click();
  await go("Players");
  await room.getByRole("button",{name:/Alex Example/}).click();
  const profile = room.locator(".pr-person");
  const reports = profile.locator(".pr-person-reports");
  const session = profile.locator(".pr-person-session");
  const progress = profile.getByRole("table",{name:"Development by session type"});
  await expect(reports).toContainText("4.2 / 5");
  await expect(reports).toContainText("82.5 / 100");
  await expect(reports).toContainText("6 / 10");
  await expect(reports).toContainText("390 AU");
  await expect(reports).not.toContainText("Private note");
  await expect(session).toContainText("95 min");
  await expect(session).toContainText("Check zones");
  await expect(profile.locator(".pr-person-reading")).toContainText("13 km");
  await expect(progress.getByRole("row",{name:/Distance/})).toContainText("+1 km");
  await expect(progress).not.toContainText("144 m");
  await expect(profile.locator(".pr-person-factors")).toContainText("8h");
  await expect(profile.locator("[data-pr-base=distance]")).toContainText("6.1 km");
  await expect(profile.locator("[data-pr-base=hsr]")).toContainText("420 m");
  await page.setViewportSize({width:1470,height:1450});
  await page.screenshot({path:testInfo.outputPath("player-focus.png"),fullPage:true});
  await go("Sprint");
  await expect(profile.locator(".pr-person-reading")).toContainText("0 m");
  await profile.getByRole("button",{name:/Afternoon recovery/}).filter({hasText:"Afternoon recovery"}).click();
  await expect(reports).toContainText("2 / 10");
  await expect(reports).not.toContainText("390 AU");
  await expect(progress).toContainText("−0.5 km");
  await expect(reports).toContainText("4.2 / 5");
  await go("Distance");
  for (const width of [960,390,320]) {
    await page.setViewportSize({width,height:844});
    expect(await room.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (width === 390) {
      await page.setViewportSize({width,height:2300});
      await page.screenshot({path:testInfo.outputPath("player-phone.png"),fullPage:true});
    }
  }
  await profile.getByRole("button",{name:/Tue 24 Nov/}).click();
  await expect(session).toContainText("Passing");
  await expect(reports).toContainText("No report");
  await expect(profile.locator(".pr-person-reading")).toContainText("5 km");
  await profile.getByRole("button",{name:/Wed 25 Nov/}).click();
  await expect(reports).toContainText("6 / 10");
  await profile.getByRole("combobox",{name:"Switch player"}).selectOption("qa-player-b");
  await expect(reports).toContainText("55 / 100");
  await expect(reports).not.toContainText("4.2 / 5");
  await expect(reports).toContainText("9 / 10");
  expect(requests.filter(Boolean)).toEqual([playerId,"qa-player-b"]);
  await go("Edit baselines");
  await expect(room.getByRole("combobox",{name:"Set reference for"})).toHaveValue("player:qa-player-b");
  expect(backend.writes).toEqual([]);
  expect(errors).toEqual([]);
});

test("Player profile discards late check-ins when switching players and leaves missing data empty", async ({page}) => {
  const backend = { records:[], canEdit:true, writes:[], checkins(req, params, entries) {
    const playerId = "qa-player-b";
    return { players: entries[squadKey].players, activities: entries[scheduleKey].events,
      linkedPlayerIds:[playerId], wellness:[{playerId,date:day,score:0}],
      rpe:[{playerId,date:day,activityId:"qa-training",rating:null}] };
  }};
  const room = await boot(page,{backend});
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const slow = "**/api/performance-load-plan?view=checkins&*player=qa-player-a";
  await page.route(slow,async route => {
    await gate;
    await route.fulfill({ json:{ok:true,week:"2026-11-23",players:[],activities:[],linkedPlayerIds:[],
      wellness:[{playerId:"qa-player-a",date:day,score:91}],rpe:[]} });
  });
  await room.getByRole("button",{name:"Players",exact:true}).click();
  const pending = page.waitForRequest(slow);
  await room.getByRole("button",{name:/Alex Example/}).click();
  await pending;
  await room.getByRole("combobox",{name:"Switch player"}).selectOption("qa-player-b");
  const reports = room.locator(".pr-person-reports");
  await expect(reports).toContainText("0 / 100");
  release();
  await expect(reports).toContainText("Awaiting response");
  await expect(reports).not.toContainText("91 / 100");
  await expect(room.locator(".pr-person-reading strong")).toContainText("—");
  await expect(room.locator(".pr-person-progress")).not.toContainText("+0 km");
});

test("Players groups a quiet week by position and opens the next training date", async ({ page }, testInfo) => {
  const backend = {
    today: "2026-12-27", records: [], writes: [], canEdit: false,
    extraPlayers: [
      { id: "qa-0", name: "Zoë Example", number: "0", position: "Goalkeeper" },
      { id: "qa-9", name: "Jordan Example", number: "9", position: "Forward" },
    ],
    extraEvents: [
      { id: "qa-skipped", date: "2026-12-28", type: "training", cancelled: true },
      { id: "qa-new", date: "2027-01-05", type: "training", title: "Pitch" },
    ],
  };
  await page.setViewportSize({ width: 1470, height: 763 });
  const room = await boot(page, { backend });
  await room.getByRole("button", { name: "Players", exact: true }).click();
  const list = room.locator(".pr-roster");
  const next = list.getByRole("button", { name: /Next training.*5 Jan/ });
  await expect(next).toBeVisible();
  await expect(list.locator(".pr-roster-metric")).toHaveCount(0);
  await expect(list.getByRole("heading", { name: "Midfielder 2" })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("players-off.png") });
  const search = list.getByRole("searchbox");
  for (const query of ["zoe", "0"]) {
    await search.fill(query);
    await expect(list.getByRole("button", { name: /Zoë Example/ })).toBeVisible();
    await expect(list.getByRole("heading", { name: "Midfielder 2" })).toBeHidden();
  }
  await next.click();
  await expect(room.getByLabel("Selected date")).toHaveValue("2027-01-05");
  await expect(list).toContainText("No player targets");
  await expect(search).toHaveValue("0");
  expect(backend.writes).toEqual([]);
});

test("Performance Room joins a two-match week and links back to the source workspaces", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1672, height: 950 });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const room = await boot(page);
  const navigation = room.getByRole("navigation", { name: "Performance Room" });
  await expect(navigation.getByRole("button", { name: "Overview" })).toHaveAttribute("aria-current", "page");
  await expect(navigation.getByRole("button")).toHaveCount(5);
  await expect(navigation.getByRole("button")).toHaveText(["Overview","Microcycle","Players","Analysis","Data"]);
  await expect(room.getByRole("button", { name: /Next match Second match/ })).toBeVisible();
  await expect(room.getByText(/60 min planned/).first()).toBeVisible();
  await expect(room.locator(".pr-overview .pr-day-amount").filter({ hasText: "60" })).toBeVisible();
  await expect(room.locator(".pr-overview .pr-day-bars")).toHaveCount(0);
  await expect(room.getByRole("button", { name: /Full training 1/ })).toBeVisible();
  await expect(room.getByText("Private clinical note")).toHaveCount(0);
  await expect(room.getByText("Outside Roster")).toHaveCount(0);
  await expect(page.locator('[data-open-workspace="performance-room"]').first()).toBeAttached();
  await room.screenshot({ path: testInfo.outputPath("performance-overview.png") });

  await navigation.getByRole("button", { name: "Microcycle" }).click();
  const planning = room.locator(".pr-plan-workbench");
  await planning.getByRole("button", { name: "By activity", exact: true }).click();
  await expect(planning.getByRole("row", { name: /Midweek training/ })).toContainText("High · 60 plan min");
  await expect(planning.getByRole("row", { name: /Staff meeting/ })).toHaveCount(0);
  await room.getByText("Week tools", { exact:true }).click();
  await room.getByRole("button", { name: "Week structure" }).click();
  await expect(room.getByRole("button", { name: /Mon.*First match/ })).toBeVisible();
  await expect(room.getByRole("button", { name: /Sat.*Second match/ })).toBeVisible();
  await room.getByRole("button", { name: "Load focus", exact: true }).click();
  await expect(room.getByRole("button", { name: /Midweek training.*Load focus High/ })).toBeVisible();
  await expect(room.getByRole("row", { name: /Transition games 35 min/ })).toBeVisible();
  await room.getByRole("button", { name: "Schedule", exact: false }).last().click();
  await expect(page.locator('body[data-active-workspace="schedule"]')).toHaveCount(1);
  await expect(page.locator("#scheduleWorkspace").getByText("Midweek training", { exact: true }).first()).toBeVisible();
  await expect(room).toBeEmpty();
  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(room.getByRole("heading", { name: "Session Plan", exact: true })).toBeVisible();
  await room.getByRole("button", { name: "Periodization", exact: false }).click();
  await expect(page.locator("[data-periodization-overlay] h2").first()).toHaveText("Wednesday, November 25");
  await page.goBack({ waitUntil: "domcontentloaded" });
  await expect(room.getByRole("heading", { name: "Session Plan", exact: true })).toBeVisible();
  await room.getByRole("button", { name: "Session Planner", exact: false }).click();
  await expect(page.locator('body[data-active-workspace="session-planner"]')).toHaveCount(1);
  await expect(page.locator("#sessionPlannerWorkspace").getByText("Build-up games", { exact: true }).first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("Performance Room keeps unknown data distinct, updates from the owner cache and fits mobile", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const room = await boot(page);
  await room.screenshot({ path: testInfo.outputPath("performance-mobile.png") });
  expect(await room.evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
  const navigation = room.getByRole("navigation", { name: "Performance Room" });
  await navigation.getByRole("button", { name: "Overview" }).click();
  await room.getByRole("button", { name: /Modified 1/ }).click();
  await room.getByRole("button", { name: /Blair Example.*Modified/ }).click();
  await expect(room.getByRole("heading", { name: "Blair Example" })).toBeVisible();
  await expect(room.getByRole("columnheader", { name: "GPS to date" })).toBeVisible();
  await expect(room.getByText("Private clinical note")).toHaveCount(0);
  await navigation.getByRole("button", { name: "Players" }).click();
  await room.getByRole("button", { name: "Not set", exact: true }).click();
  await expect(room.getByRole("button", { name: /Casey Example/ })).toBeVisible();
  await expect(room.getByRole("button", { name: /Alex Example/ })).toHaveCount(0);

  await navigation.getByRole("button", { name: "Analysis" }).click();
  await room.getByRole("button", { name: "14 days", exact: true }).click();
  await expect(room.getByText("60 min", { exact: true }).first()).toBeVisible();
  await room.getByText("1 day with plans outside the schedule").click();
  await expect(room.getByRole("button", {name:/17 Nov.*20 min/})).toBeVisible();
  await room.getByRole("button", { name: "Data", exact: true }).click();
  await expect(room.getByText("GPS coverage is shown in Team week", { exact: true })).toBeVisible();
  await expect(room.getByText("Requires check-in access", { exact: true }).first()).toBeVisible();

  await page.evaluate(({ sessionKey, day }) => {
    const data = JSON.parse(localStorage.getItem(sessionKey));
    data.sessions[day].blocks[0].minutes = 40;
    localStorage.setItem(sessionKey, JSON.stringify(data));
    window.dispatchEvent(new CustomEvent("footballscience:central-state-ready"));
  }, { sessionKey, day });
  await navigation.getByRole("button", { name: "Overview" }).click();
  await expect(room.getByText(/75 min planned/).first()).toBeVisible();
  await room.getByRole("button", { name: "Session details", exact: true }).click();
  await expect(room.getByRole("row", { name: /Build-up games 40 min/ })).toBeVisible();
});


test("a single session connects daily coverage, volume, responses, rates and the weekly player preview", async ({page},testInfo)=>{
  const backend = {
    canEdit:true, writes:[],
    records:[{kind:"plan",subjectKey:"player:qa-player-a",activityId:"qa-training",revision:1,targets:{distance:6000,hsr:440,sprint:85}}],
    gpsActuals:{status:"ready",rows:[
      {playerId:"qa-player-a",activityId:"qa-training",metrics:{distance:7200,hsr:422,maxSpeed:31.5},comparable:["distance"],sessionDurationMinutes:90},
      {playerId:"qa-player-b",activityId:"qa-training",metrics:{distance:0},comparable:["distance"],sessionDurationMinutes:10}
    ]},
    checkins(request,params,entries) {
      return {players:entries[squadKey].players,linkedPlayerIds:["qa-player-a"],wellness:[],
        activities:entries[scheduleKey].events.filter(a=>a.type!=="meeting"),
        rpe:[{playerId:"qa-player-a",date:day,activityId:"qa-training",rating:7}]};
    },
  };
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  const room=await boot(page,{backend});
  const click=name=>room.getByRole("button",{name,exact:true}).click();
  await click("Overview");
  await expect(room.locator(".pr-coverage-strip")).toContainText("2 / 3");
  await expect(room.locator(".pr-coverage-strip")).toContainText("RPE");
  await page.screenshot({path:testInfo.outputPath("overview.png")});
  await click("Review players");
  await expect(room.locator(".pr-roster-tool").last()).toContainText("Wellness");
  await room.locator(".pr-review-day-plan summary").click();
  await room.locator("[data-pr-duration]").fill("48");
  await expect(room.locator(".pr-sources output")).toContainText("12 min shorter");
  const tools=room.locator(".pr-roster-tool");
  await tools.first().locator("summary").click();
  await expect(tools.first().getByRole("row",{name:/Alex Example/})).toContainText("In review");
  await room.getByLabel("GPS measures").selectOption("movement");
  await expect(tools.first().getByRole("row",{name:/Alex Example/})).toContainText("31.5");
  await tools.last().locator("summary").click();
  await expect(tools.last().getByRole("row",{name:/Alex Example/})).toContainText("Linked");
  await tools.first().getByRole("button",{name:"Alex Example"}).click();
  await room.getByLabel("Chart measure").selectOption("7");
  const bars=room.locator(".pr-compare-bar:visible");
  await expect(bars.first()).toContainText("80 m/min");
  await expect(bars.nth(1)).toContainText("40 m/min");
  await room.locator("[data-pr-custom] summary").click();
  await room.locator("[data-pr-custom]").getByLabel("Blair Example").check();
  await expect(room.getByLabel("Chart measure")).toHaveValue("7");
  await expect(bars.last()).toContainText("Selection");
  await expect(bars.last()).toContainText("0 m/min");
  await expect(room.locator("[data-pr-difference]:visible")).toHaveText("+80 m/min vs selection");
  await room.locator("[data-pr-custom]").getByLabel("Alex Example").check();
  await expect(bars.last()).toContainText("40 m/min");
  await room.locator("[data-pr-custom]").getByRole("button", {name: "Done"}).click();
  await expect(bars.last()).toContainText("40 m/min");
  await page.screenshot({path:testInfo.outputPath("compare.png")});
  await click("Week grid");
  await expect(room.locator(".pr-week-grid:visible tbody tr").first()).toContainText("3.6 km");
  await room.getByLabel("Weekly measure").selectOption("hsr");
  await expect(room.locator(".pr-week-grid:visible")).not.toContainText("422 m");
  await expect(room.locator(".pr-sheet-status")).toContainText("HSR · 1 of 3");
  await room.getByLabel("Weekly group").selectOption({label:"Midfielder"});
  await expect(room.locator(".pr-sheet-status")).toContainText("1 of 2");
  await page.setViewportSize({width:390,height:844});
  expect(await room.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({path:testInfo.outputPath("mobile-grid.png")});
  await page.setViewportSize({width:1280,height:760});
  await click("Alex Example");
  await click("Team week");
  await click("Week grid");
  await expect(room.getByLabel("Weekly measure")).toHaveValue("hsr");
  await expect(room.getByLabel("Weekly group")).toHaveValue("role-Midfielder");
  await room.getByLabel("Weekly measure").selectOption("sprint");
  await room.getByRole("button",{name:/Open Wed 25 session/}).click();
  await expect(room.getByRole("button",{name:"Sprint",exact:true})).toHaveAttribute("aria-pressed","true");
  await click("Week grid");
  await expect(room.getByLabel("Weekly measure")).toHaveValue("sprint");
  await click("Alex Example");
  const session = room.getByLabel("Target session");
  await session.selectOption(await session.locator("option").filter({hasText:"Midweek"}).getAttribute("value"));
  const slider=room.getByRole("slider",{name:"Adjust Distance"});
  await slider.fill("6500");
  await expect(room.getByRole("textbox",{name:/Midweek training.*Total distance/})).toHaveValue("6.5");
  await expect(room.locator("[data-pr-impact]")).toContainText("6.5 km / 6.5 km");
  await page.screenshot({path:testInfo.outputPath("personal.png")});
  await page.setViewportSize({width:390,height:844});
  await expect.poll(()=>room.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
  expect(errors).toEqual([]);
  expect(backend.writes).toEqual([]);
});

test("staff can preview individual baselines by unit, preserving zeros and unsaved changes",async({page})=>{
  const backend={canEdit:true,writes:[],records:[
    {kind:"baseline",subjectKey:"player:qa-player-a",activityId:"",revision:1,targets:{distance:9000,sprint:150}},
    {kind:"baseline",subjectKey:"role:Midfielder",activityId:"",revision:1,targets:{distance:8000}},
    {kind:"plan",subjectKey:"player:qa-player-a",activityId:"qa-training",revision:1,targets:{sprint:0}}
  ]};
  const room=await boot(page,{backend});
  const click=name=>room.getByRole("button",{name,exact:true}).click();
  await click("Microcycle");
  await click("Edit player targets");
  await room.getByText("Set group targets").click();
  await room.locator("[data-pr-bulk-unit]").selectOption("Midfielder");
  await room.getByLabel("Template percentage").fill("50");
  await click("Preview targets");
  await expect(room.locator("[data-pr-proposal]")).toContainText("2 targets for 2");
  const alex=room.getByRole("textbox",{name:"Alex Example Total distance"});
  await expect(alex).toHaveValue("");
  await click("Apply draft");
  await expect(alex).toHaveValue("4.5");
  await expect(room.getByRole("textbox",{name:"Casey Example Total distance"})).toHaveValue("4");
  await expect(room.getByRole("textbox",{name:"Alex Example Sprint distance"})).toHaveValue("0");
  await expect(room.getByRole("textbox",{name:"Blair Example Total distance"})).toHaveValue("");
  expect(backend.writes).toEqual([]);
});

test("pitch selection follows Squad and changes only the selected coach readout",async({page},testInfo)=>{
  const backend={canEdit:true,writes:[],records:[{kind:"plan",subjectKey:"player:qa-player-b",
    activityId:"qa-training",revision:1,targets:{distance:6200}}]};
  const room=await boot(page,{backend,coach:true});
  await room.getByRole("button",{name:"Select Blair Example"}).click();
  await expect(room.locator(".pr-pitch-player")).toContainText("6.2 km");
  await expect(room.locator(".pr-pitch-player")).toContainText("Defender");
  await expect(room.locator(".pr-pitch")).not.toContainText("Private clinical");
  await expect(room.locator(".pr-roster-tool,.pr-coverage-strip")).toHaveCount(0);
  await page.screenshot({path:testInfo.outputPath("pitch.png")});
  expect(backend.writes).toEqual([]);
});

test("a Squad profile opens its saved plan, keeps changes after reload, and updates the team week", async ({ page }) => {
  const backend = { records: [], writes: [], canEdit: true };
  const squad = await boot(page, { fromSquad: true, backend });
  await squad.locator('[data-player-profile-select="qa-player-b"]').click();
  await squad.locator('[data-player-profile-tab="performance"]').click();
  await squad.getByRole("link", { name: "Open performance plan" }).click();

  const workbench = page.locator(".pr-plan-workbench");
  const player = workbench.getByRole("combobox", { name: "Player", exact: true });
  await expect(player).toHaveValue("qa-player-b");
  await expect(workbench.getByText("No player targets set")).toBeVisible();
  await workbench.getByRole("button", { name: "Edit player baselines" }).click();
  await workbench.getByRole("textbox", { name: "High-speed running", exact: true }).fill("480");
  await workbench.getByRole("button", { name: "Save reference" }).click();
  await expect(workbench.getByRole("status")).toHaveText("Baseline saved.");

  await workbench.getByRole("button", { name: "Player plan" }).click();
  const strip = workbench.locator(".pr-plan-reference-strip");
  await expect(strip).toContainText("5.15 km GPS history · 4 sessions");
  await expect(strip).toContainText("480 m Player");
  await expect(strip).not.toContainText("70 m");
  const distance = workbench.getByRole("textbox", { name: /Midweek training.*Total distance/ });
  const sprint = workbench.getByRole("textbox", { name: /Midweek training.*Sprint distance/ });
  await distance.fill("5,25");
  await sprint.fill("0");
  await workbench.getByRole("button", { name: "Save player plan" }).click();
  await expect(workbench.getByRole("status")).toContainText("Team week updated");
  expect(backend.writes).toEqual([
    [{ kind: "baseline", subjectKey: "player:qa-player-b", activityId: "", revision: 0, targets: { hsr: 480 } }],
    [{ kind: "plan", subjectKey: "player:qa-player-b", activityId: "qa-training", revision: 0, targets: { distance: 5250, sprint: 0 } }],
  ]);

  await workbench.getByRole("button", { name: "Team week" }).click();
  await workbench.getByRole("button", { name: "By activity", exact: true }).click();
  const training = workbench.getByRole("row", { name: /Midweek training/ });
  await expect(training.getByRole("cell").first()).toContainText("5.25 km");
  await expect(training.getByRole("cell").last()).toContainText("0 m");
  await page.reload({ waitUntil: "domcontentloaded" });
  await expect(player).toHaveValue("qa-player-b");
  await expect(distance).toHaveValue("5.25");
  await expect(workbench.getByText("480 m", { exact: false }).first()).toBeVisible();

  backend.records.find(({ kind }) => kind === "plan").revision = 2;
  await distance.fill("4.5");
  await workbench.getByRole("button", { name: "Save player plan" }).click();
  await expect(workbench.getByRole("status")).toContainText("The plan has changed");
  await expect(distance).toHaveValue("4.5");
  backend.canEdit = false;
  await workbench.getByRole("button", { name: "Reload saved values" }).click();
  await expect(distance).toHaveValue("5.25");
  await expect(distance).toHaveAttribute("readonly", "");
  await expect(workbench.getByRole("button", { name: "Save player plan" })).toHaveCount(0);
});

test("Team week displays existing goals per player and saves per-player edits against the planning roster", async ({ page }) => {
  const backend = { records: [{
    kind: "week-goal", basis: "per-player", subjectKey: "week:2026-11-23", activityId: "", revision: 1,
    targets: { distance: 40000, hsr: 2670 },
  }], writes: [], canEdit: true };
  const room = await boot(page, { backend });
  await room.getByRole("navigation", { name: "Performance Room" }).getByRole("button", { name: "Microcycle" }).click();
  const plan = room.locator(".pr-plan-workbench");
  await plan.getByRole("button", { name: "By activity", exact: true }).click();
  await plan.getByRole("button", { name: "Edit weekly goals", exact: true }).click();
  const goal = plan.getByRole("textbox", { name: "Weekly per-player Total distance" });
  await expect(goal).toHaveValue("40");
  await expect(plan.getByRole("textbox", { name: "Weekly per-player High-speed running" })).toHaveValue("2670");
  await plan.getByRole("button", { name: "Save weekly goals" }).click();
  await expect(plan.getByRole("status")).toContainText("No changes to save.");
  expect(backend.writes).toHaveLength(0);
  await goal.fill("42");
  await plan.getByRole("textbox", { name: "Weekly per-player Sprint distance" }).fill("800");
  await plan.getByRole("button", { name: "Save weekly goals" }).click();
  await expect(plan.getByRole("status")).toContainText("Weekly goals saved");
  expect(backend.writes[0]).toEqual([{
    kind: "week-goal", basis: "per-player", subjectKey: "week:2026-11-23", activityId: "", revision: 1,
    targets: { distance: 42000, hsr: 2670, sprint: 800 },
  }]);

  const training = plan.getByRole("row", { name: /Midweek training/ });
  await training.getByRole("button", { name: /Edit player targets/ }).click();
  const editor = plan.getByRole("region", { name: "Player targets" });
  const alex = editor.getByRole("row", { name: /Alex Example/ });
  const blair = editor.getByRole("row", { name: /Blair Example/ });
  const allDistance = editor.getByRole("textbox", { name: "All players Total distance" });
  await allDistance.fill("5,2");
  await editor.getByRole("textbox", { name: "All players High-speed running" }).fill("400");
  await editor.getByRole("textbox", { name: "All players Sprint distance" }).fill("80");
  await editor.getByRole("button", { name: "Fill empty targets" }).click();
  await expect(alex.getByRole("textbox", { name: /Total distance/ })).toHaveValue("5.2");
  await expect(blair.getByRole("textbox", { name: /High-speed running/ })).toHaveValue("400");
  await blair.getByRole("textbox", { name: /Sprint distance/ }).fill("0");
  await alex.getByRole("textbox", { name: /Total distance/ }).fill("6.2");
  const activity = editor.getByRole("combobox", { name: "Activity to edit" });
  await activity.selectOption("qa-first");
  await activity.selectOption("qa-training");
  await expect(alex.getByRole("textbox", { name: /Total distance/ })).toHaveValue("6.2");
  await expect(blair.getByRole("textbox", { name: /Sprint distance/ })).toHaveValue("0");
  expect(backend.writes).toHaveLength(1);

  await editor.getByRole("button", { name: "Save player targets" }).click();
  await expect(plan.getByRole("status")).toContainText("Player targets saved. Team week updated.");
  expect(backend.writes).toHaveLength(2);
  expect(backend.writes[1]).toHaveLength(3);
  expect(backend.writes[1]).toEqual(expect.arrayContaining([
    { kind: "plan", subjectKey: "player:qa-player-a", activityId: "qa-training", revision: 0, targets: { distance: 6200, hsr: 400, sprint: 80 } },
    { kind: "plan", subjectKey: "player:qa-player-b", activityId: "qa-training", revision: 0, targets: { distance: 5200, hsr: 400, sprint: 0 } },
  ]));
  await expect(training.locator("td").last()).toContainText("53 m");
  await expect(training.locator("td").last()).not.toContainText("160 m");
  await expect(plan.getByRole("region", { name: "Weekly training goals" })).toContainText("Plan avg · 5.533 km");
  await expect(goal).toHaveValue("42");

  await room.getByText("Week tools", { exact:true }).click();
  await plan.getByRole("button", { name: "Player plan" }).click();
  await plan.getByRole("combobox", { name: "Player", exact: true }).selectOption("qa-player-a");
  await expect(plan.getByRole("textbox", { name: /Midweek training.*Total distance/ })).toHaveValue("6.2");

  backend.canEdit = false;
  await page.reload({ waitUntil: "domcontentloaded" });
  await room.getByRole("navigation", { name: "Performance Room" }).getByRole("button", { name: "Microcycle" }).click();
  await plan.getByRole("button", { name: "By activity", exact: true }).click();
  await plan.getByRole("button", { name: "View weekly goals", exact: true }).click();
  await expect(goal).toHaveValue("42");
  await expect(goal).toHaveAttribute("readonly", "");
  await expect(plan.getByRole("button", { name: "Save weekly goals" })).toHaveCount(0);
  await expect(training.getByRole("button", { name: /Edit player targets/ })).toHaveCount(0);
});

test("Team week shows live totals across activities per player and saves the changed records together", async ({ page }) => {
  await page.setViewportSize({ width: 1460, height: 980 });
  const record = (player, activity, revision, targets) => ({
    kind: "plan", subjectKey: `player:${player}`, activityId: activity, revision, targets,
  });
  const backend = { records: [
    record("qa-player-a", "qa-first", 1, { distance: 8000, hsr: 450, sprint: 100 }),
    record("qa-player-a", "qa-training", 2, { distance: 5000, hsr: 300, sprint: 65 }),
  ], writes: [], canEdit: true };
  const room = await boot(page, { backend });
  await room.getByRole("navigation", { name: "Performance Room" }).getByRole("button", { name: "Microcycle" }).click();
  const plan = room.locator(".pr-plan-workbench");
  const byPlayer = plan.getByRole("button", { name: "By player", exact: true });
  const byActivity = plan.getByRole("button", { name: "By activity", exact: true });
  const grid = plan.getByRole("table", { name: "Player microcycles by day" });
  const alex = grid.getByRole("row", { name: /Alex Example/ });
  const blair = grid.getByRole("row", { name: /Blair Example/ });
  const trainingDistance = alex.getByRole("textbox", { name: /Midweek training.*Total distance/ });
  const weekTotal = (key) => alex.locator(`[data-pr-week-total="week:${key}"]`);

  await byPlayer.click();
  await expect(grid.locator("thead tr").first().getByRole("columnheader")).toHaveCount(8);
  await expect(grid.getByRole("columnheader", { name: /First match/ })).toBeVisible();
  await expect(grid.getByRole("columnheader", { name: /Second match/ })).toBeVisible();
  await expect(weekTotal("distance")).toHaveText("13 km");

  await trainingDistance.fill("-4");
  await expect(trainingDistance).toHaveAttribute("aria-invalid", "true");
  await expect(weekTotal("distance")).toHaveText("—");
  await trainingDistance.fill("6,2");
  await expect(trainingDistance).not.toHaveAttribute("aria-invalid", "true");
  await alex.getByRole("textbox", { name: /Midweek training.*High-speed running/ }).fill("420");
  await alex.getByRole("textbox", { name: /Midweek training.*Sprint distance/ }).fill("");
  await alex.getByRole("textbox", { name: /Second match.*Total distance/ }).fill("9");
  await alex.getByRole("textbox", { name: /Second match.*High-speed running/ }).fill("500");
  await alex.getByRole("textbox", { name: /Second match.*Sprint distance/ }).fill("0");
  await blair.getByRole("textbox", { name: /First match.*Total distance/ }).fill("0");
  await expect(weekTotal("distance")).toHaveText("23.2 km");
  await expect(weekTotal("hsr")).toHaveText("1,370 m");
  await expect(weekTotal("sprint")).toHaveText("100 m");
  await expect(alex.locator('[data-pr-week-total="training:distance"]')).toHaveText("6.2 km");
  await expect(alex.locator('[data-pr-week-total="matches:distance"]')).toHaveText("17 km");
  await expect(blair.locator('[data-pr-week-total="week:distance"]')).toHaveText("0 km");

  await byActivity.click();
  await plan.getByRole("button", { name: /Edit player targets for Midweek training/ }).click();
  const editor = plan.getByRole("region", { name: "Player targets" });
  await expect(editor.getByRole("textbox", { name: "Alex Example Total distance" })).toHaveValue("6,2");
  await editor.getByRole("textbox", { name: "Alex Example High-speed running" }).fill("440");
  await byPlayer.click();
  await expect(weekTotal("hsr")).toHaveText("1,390 m");
  expect(backend.writes).toHaveLength(0);

  await plan.getByRole("button", { name: "Save week changes" }).click();
  await expect(plan.getByRole("status")).toContainText("Week changes saved. Team week updated.");
  expect(backend.writes).toHaveLength(1);
  expect(backend.writes[0]).toHaveLength(3);
  expect(backend.writes[0]).toEqual(expect.arrayContaining([
    record("qa-player-a", "qa-training", 2, { distance: 6200, hsr: 440 }),
    record("qa-player-a", "qa-next", 0, { distance: 9000, hsr: 500, sprint: 0 }),
    record("qa-player-b", "qa-first", 0, { distance: 0 }),
  ]));
  await byActivity.click();
  await expect(plan.getByRole("row", { name: /Midweek training/ })).toContainText("6.2 km");

  backend.canEdit = false;
  await page.reload({ waitUntil: "domcontentloaded" });
  await room.getByRole("navigation", { name: "Performance Room" }).getByRole("button", { name: "Microcycle" }).click();
  await byPlayer.click();
  await expect(weekTotal("distance")).toHaveText("23.2 km");
  await expect(weekTotal("hsr")).toHaveText("1,390 m");
  await expect(grid.getByRole("textbox")).toHaveCount(0);
  await expect(plan.getByRole("button", { name: "Save week changes" })).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  const scrollArea = plan.getByRole("region", { name: "Scrollable player week" });
  expect(await scrollArea.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
  expect(await room.evaluate((node) => node.scrollWidth - node.clientWidth)).toBeLessThanOrEqual(1);
});

test("Team week pairs saved and edited plans with GPS by player and activity", async ({ page }) => {
  const backend = {
    records: [
      { kind: "plan", subjectKey: "player:qa-player-a", activityId: "qa-training", revision: 1,
        targets: { distance: 5100, hsr: 410, sprint: 70 } },
    ], writes: [], canEdit: true,
    gpsActuals: { status: "ready", sample: true, rows: [
      { playerId: "qa-player-a", activityId: "qa-training", metrics: { distance: 5400, hsr: 390, sprint: 0 },
        comparable: ["distance", "sprint"] },
      { playerId: "qa-player-b", activityId: "qa-training", metrics: { distance: 4200 }, comparable: ["distance"] },
      { playerId: "qa-player-b", activityId: "qa-first", metrics: { distance: 8200 }, comparable: ["distance"] },
      { playerId: "qa-player-b", activityId: "qa-next", metrics: { distance: 2800 }, comparable: ["distance"] },
      { playerId: "qa-player-a", activityId: "qa-next", metrics: { distance: 9000 }, comparable: ["distance"] },
    ] },
  };
  const room = await boot(page, { backend });
  await room.getByRole("navigation", { name: "Performance Room" }).getByRole("button", { name: "Microcycle" }).click();
  const plan = room.locator(".pr-plan-workbench");
  await plan.getByRole("button", { name: "By activity", exact: true }).click();
  const compare = plan.getByRole("button", { name: "Plan vs GPS" });
  await expect(compare).toHaveAttribute("aria-pressed", "true");
  await expect(plan.getByText("Example GPS data", { exact: true })).toBeVisible();
  const training = plan.getByRole("row", { name: /Midweek training/ });
  await expect(training.locator("td").first()).toContainText("GPS avg · 4.8 km");
  await expect(training.locator("td").first()).toContainText(/2 \/ \d+ players in GPS avg/);
  await expect(plan.getByRole("row", { name: /Match estimates Average per player/ }).locator("td").first())
    .toContainText("GPS avg · 10 km");
  await expect(plan.getByRole("row", { name: /Training week Average per player/ }).locator("td").first())
    .toContainText("Paired avg · 5.1 km plan / 5.4 km GPS");

  await plan.getByRole("button", { name: "By player" }).click();
  const grid = plan.getByRole("table", { name: "Player microcycles by day" });
  const alex = grid.getByRole("row", { name: /Alex Example/ });
  const session = alex.locator('[data-pr-week-activity="qa-training"]');
  const measure = (key) => session.locator(`[data-pr-week-metric="${key}"]`);
  const distance = measure("distance").getByRole("textbox");
  const gpsValue = (key) => measure(key).locator(".pr-gps-amount > span");
  const delta = (key) => measure(key).locator("[data-pr-gps-actual]");
  await expect(distance).toHaveValue("5.1");
  await expect(gpsValue("distance")).toHaveText("5.4 km");
  await expect(delta("distance")).toHaveText("+0.3 km");
  await expect(gpsValue("hsr")).toHaveText("Check zones");
  await expect(delta("hsr")).toHaveCount(0);
  await expect(gpsValue("sprint")).toHaveText("0 m");
  await expect(delta("sprint")).toHaveText("−70 m");
  await expect(alex.locator('[data-pr-week-activity="qa-first"] .pr-gps-amount > span').first()).toHaveText("—");
  await expect(alex.locator(".pr-week-gps-total")).toContainText("1 included");
  await expect(alex.locator(".pr-week-gps-total")).not.toContainText("390 m");

  await distance.fill("5,6");
  await expect(delta("distance")).toHaveText("−0.2 km");
  await compare.click();
  await expect(gpsValue("distance")).toHaveCount(0);
  await compare.click();
  await expect(distance).toHaveValue("5,6");
  await expect(delta("distance")).toHaveText("−0.2 km");
  expect(backend.writes).toHaveLength(0);

  await plan.getByLabel("Reason for changes").selectOption("role");
  await plan.getByRole("button", { name: "Save week changes" }).click();
  await expect(plan.getByRole("status")).toContainText("Week changes saved");
  expect(backend.savedReason).toBe("role");
  expect(backend.writes).toEqual([[{
    kind: "plan", subjectKey: "player:qa-player-a", activityId: "qa-training", revision: 1,
    targets: { distance: 5600, hsr: 410, sprint: 70 },
  }]]);
  await expect(gpsValue("distance")).toHaveText("5.4 km");
});

test("Microcycle keeps the player list in view with or without GPS", async ({ page }, testInfo) => {
  const backend = { canEdit: true, writes: [], records: [
    { kind: "plan", subjectKey: "player:qa-player-a", activityId: "qa-training", revision: 1,
      targets: { distance: 7424, hsr: 350, sprint: 0 } },
  ], gpsActuals: { status: "ready", rows: [] } };
  await page.setViewportSize({ width: 1470, height: 763 });
  const room = await boot(page, { backend });
  await room.getByRole("button", { name: "Microcycle" }).click();
  const review = room.getByRole("region", { name: "Session review", exact: true });
  const playerList = review.getByRole("table", { name: "Session player comparison" });
  await expect(review.getByText("No verified GPS for this measure")).toBeVisible();
  await expect(review.getByText("Training week plan avg")).toBeHidden();
  await expect(playerList.getByRole("row", { name: /Alex Example/ })).toBeInViewport();
  await page.screenshot({ path: testInfo.outputPath("cycle-review.png") });
  await review.getByRole("button", { name: "Edit player targets" }).click();
  const editor = review.getByRole("region", { name: "Player targets", exact: true });
  await expect(editor.getByRole("button", { name: "Save player targets" })).toBeInViewport();
  await expect(editor.getByRole("textbox", { name: "Alex Example Total distance" })).toBeInViewport();
  await expect(editor.locator('[data-pr-session-avg="sprint"]')).toHaveText("0 m · 1/3");
  await expect(editor.locator("[data-pr-gps-field]")).toHaveCount(0);
  await expect(editor.getByText("Fill empty targets", { exact: true })).toBeHidden();
  await page.screenshot({ path: testInfo.outputPath("cycle-edit.png") });
  for (const width of [1024, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await room.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect(editor.getByRole("button", { name: "Save player targets" })).toBeInViewport();
    await expect(editor.getByRole("textbox", { name: "Blair Example Sprint distance" })).toBeInViewport();
    await page.screenshot({ path: testInfo.outputPath("cycle-edit-" + width + ".png") });
  }
  await review.getByRole("button", { name: "Back to review" }).click();
  await expect(playerList).toBeVisible();
  expect(backend.writes).toHaveLength(0);
});

test("Session review leads from match to training and saves only intentional player edits", async ({ page }) => {
  const saved = (playerId, targets) => ({
    kind: "plan", subjectKey: `player:qa-player-${playerId}`, activityId: "qa-training", revision: 1, targets,
  });
  const backend = {
    checkins(request, params, entries) {
      return {
        canManageAccounts: true,
        linkedPlayerIds: ["qa-player-a", "qa-player-b"],
        players: entries[squadKey].players,
        activities: entries[scheduleKey].events.filter(({ type }) => type !== "meeting")
          .map((activity) => activity.id === "qa-first" ? { ...activity, autoRpe: true } : activity),
        wellness: [],
        rpe: [
          { playerId: "qa-player-a", activityId: "qa-training", date: day, rating: 7 },
          { playerId: "qa-player-b", activityId: "qa-training", date: day, rating: null },
          { playerId: "qa-player-a", activityId: "qa-first", date: "2026-11-23", rating: 9 },
        ],
      };
    },
    records: [saved("a", { distance: 6000, hsr: 400 }), saved("c", { distance: 9000, sprint: 0 })],
    extraEvents: [{ id: "qa-after", date: "2026-11-30", title: "Monday recovery", type: "recovery", time: "09:00" }],
    writes: [],
    canEdit: true,
    gpsActuals: { status: "ready", rows: [
      { playerId: "qa-player-a", activityId: "qa-first", metrics: { distance: 8900 }, comparable: ["distance"], sessionDurationMinutes: 94.2 },
      { playerId: "qa-player-b", activityId: "qa-first", metrics: { distance: 3600 }, comparable: ["distance"], sessionDurationMinutes: 32 },
      { playerId: "qa-player-a", activityId: "qa-next", metrics: { distance: 9300 }, comparable: ["distance"], sessionDurationMinutes: 96 },
      { playerId: "qa-player-a", activityId: "qa-training", metrics: { distance: 5700, hsr: 300 }, comparable: ["distance"] },
      { playerId: "qa-player-b", activityId: "qa-training", metrics: { distance: 0, sprint: 0 }, comparable: ["distance", "sprint"] },
    ] },
  };
  const room = await boot(page, { backend });
  await room.getByRole("button", { name: "Review players" }).click();
  await expect(room.getByRole("navigation", { name: "Performance Room" }).getByRole("button", { name: "Microcycle" })).toHaveAttribute("aria-current", "page");
  const review = room.getByRole("region", { name: "Session review", exact: true });
  const compare = review.getByRole("table", { name: "Session player comparison" });
  const summary = review.locator(".pr-review-summary");
  await expect(review.getByRole("heading", { name: "Midweek training" })).toBeVisible();
  await expect(summary).toContainText("1 of 3 players comparable");
  await expect(summary).toContainText("5.7 km");
  await expect(summary).toContainText("−0.3 km");
  await expect(summary).toContainText("7.5 km");
  await review.getByText(/Day plan · Session Planner/).click();
  await expect(review.getByText("Build-up games", { exact: true })).toBeVisible();
  await expect(review.getByText("1 of 2 assigned players responded")).toBeVisible();
  const columns = await compare.getByRole("columnheader").allTextContents();
  expect(columns.slice(0, 4)).toEqual(["Player", "Plan", "GPS", "RPE"]);
  await expect(compare.getByRole("row", { name: /Alex Example/ })).toContainText("7 / 10");
  await expect(compare.getByRole("row", { name: /Blair Example/ })).toContainText("Pending");
  await expect(compare.getByRole("row", { name: /Blair Example/ })).toContainText("0 km");
  await expect(compare.getByRole("row", { name: /Blair Example/ })).toContainText("No target");
  await expect(compare.getByRole("row", { name: /Casey Example/ })).toContainText("No linked GPS");
  await expect(compare.getByRole("row", { name: /Blair Example/ })).toContainText("Modified");
  await expect(review).not.toContainText("Private clinical note");

  await review.getByRole("button", { name: "First match", exact: true }).click();
  await expect(review.getByRole("heading", { name: "First match" })).toBeVisible();
  await expect(compare.getByRole("row", { name: /Alex Example/ })).toContainText("9 / 10");
  await expect(review.getByText("Available in the player app · 1 of 2 eligible players responded")).toBeVisible();
  await expect(compare.getByRole("row", { name: /Alex Example/ })).toContainText("94.2 min");
  await expect(compare.getByRole("row", { name: /Blair Example/ })).toContainText("32 min");
  await expect(review.getByText(/Official playing minutes are unavailable/)).toBeVisible();
  await expect(compare.getByRole("row", { name: /Blair Example/ })).toContainText("Pending");
  await review.getByRole("button", { name: "Manage session RPE" }).click();
  await expect(room.getByRole("combobox", { name: "Activity" })).toHaveValue("qa-first");
  await expect(room.getByText("Available automatically in the player app.")).toBeVisible();
  await room.getByRole("button", { name: "Microcycle" }).click();
  await review.getByRole("button", { name: "Midweek training", exact: true }).click();
  await review.getByRole("button", { name: "HSR", exact: true }).click();
  await expect(summary).toContainText("0 of 3 players comparable");
  await expect(compare.getByRole("row", { name: /Alex Example/ })).toContainText("Zones unconfirmed");
  await review.getByRole("button", { name: "Distance", exact: true }).click();

  await review.getByRole("button", { name: "Edit player targets" }).click();
  const editor = review.getByRole("region", { name: "Player targets" });
  const alex = editor.getByRole("row", { name: /Alex Example/ });
  const blair = editor.getByRole("row", { name: /Blair Example/ });
  const casey = editor.getByRole("row", { name: /Casey Example/ });
  await expect(review.locator(".pr-review-summary, .pr-review-rpe, .pr-review-day-plan")).toHaveCount(0);
  await editor.getByText("Set group targets").click();
  const proposal = editor.getByRole("textbox", { name: "All players Total distance" });
  const playerDistance = (row) => row.getByRole("textbox", { name: /Total distance/i });
  await proposal.fill("4");
  await editor.getByRole("button", { name: "Fill empty targets" }).click();
  await expect(playerDistance(alex)).toHaveValue("6");
  await expect(playerDistance(casey)).toHaveValue("9");
  await expect(playerDistance(blair)).toHaveValue("4");
  await expect(blair).toContainText("Team draft");

  await editor.locator("[data-pr-bulk-unit]").selectOption("Midfielder");
  await expect(alex.getByRole("checkbox")).toBeChecked();
  await expect(casey.getByRole("checkbox")).toBeChecked();
  await expect(blair.getByRole("checkbox")).not.toBeChecked();
  await casey.getByRole("checkbox").uncheck();
  await alex.getByRole("checkbox").check();
  await blair.getByRole("checkbox").check();
  await proposal.fill("5");
  await editor.getByRole("button", { name: "Replace targets for selected players" }).click();
  await expect(alex).toContainText("Group draft");
  await expect(playerDistance(blair)).toHaveValue("5");
  await expect(playerDistance(casey)).toHaveValue("9");
  await playerDistance(blair).fill("6");
  await expect(blair).toContainText("Individual draft");
  await expect(editor.locator('[data-pr-session-avg="distance"]')).toHaveText("6.667 km · 3/3");
  await review.getByText(/Training week average/).click();
  await expect(review.locator('[data-pr-week-avg="distance"]')).toHaveText("6.667 km · 3/3");
  await expect(review.locator('[data-pr-week-avg="sprint"]')).toHaveText("0 m · 1/3");
  expect(backend.writes).toHaveLength(0);

  await editor.getByRole("button", { name: "Save player targets" }).click();
  await expect(room.locator(".pr-plan-status")).toContainText("Player targets saved");
  expect(backend.writes).toHaveLength(1);
  expect(backend.writes[0]).toHaveLength(2);
  expect(backend.writes[0]).toEqual(expect.arrayContaining([
    saved("a", { distance: 5000, hsr: 400 }),
    { ...saved("b", { distance: 6000 }), revision: 0 },
  ]));
  await review.getByRole("button", { name: "Back to review" }).click();
  await expect(summary).toContainText("2 of 3 players comparable");
  await expect(summary).toContainText("5.5 km");
  await expect(summary).toContainText("2.85 km");
  await expect(summary.locator("[data-pr-review-week-avg]")).toHaveText("6.667 km");

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(review.getByRole("group", { name: "Week days" })).toBeVisible();
  expect(await room.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await compare.getByRole("button", { name: "Alex Example", exact: true }).click();
  await expect(room.getByRole("combobox", { name: "Player", exact: true })).toHaveValue("qa-player-a");
  await expect(room.getByRole("heading", { name: "Measured this week" })).toBeVisible();

  await room.getByRole("button", { name: "Team week", exact: true }).click();
  await review.getByRole("group", { name: "Week days" }).getByRole("button", { name: /Sat 28.*Match/ }).click();
  await review.getByRole("button", { name: "Monday recovery", exact: true }).click();
  await expect(review.getByRole("heading", { name: "Monday recovery" })).toBeVisible();
  await expect(compare.getByRole("row", { name: /Alex Example/ })).toContainText("96 min");
});

test("GPS History loads one selected week on demand and filters source players without reloading", async ({ page }) => {
  const historyReads = [];
  const room = await boot(page, { backend: {
    records: [], writes: [], canEdit: false, historyReads,
    history: { "2026-11-23": [
      { date: day, player: "Alex Example", type: "training", metrics: { distance: 5100, sprint: 0 }, link: "linked" },
      { date: day, player: "Former Courage Player", type: "match", opponent: "Example FC", metrics: { distance: 8500 }, link: "unmatched-player" },
    ] },
  } });
  expect(historyReads).toEqual([]);
  await room.getByRole("button", { name: "Data", exact: true }).click();
  await room.getByRole("button", { name: "GPS History", exact: true }).click();
  const table = room.getByRole("table");
  await expect(table.getByRole("row", { name: /Former Courage Player/ })).toContainText("Player needs a Squad link");
  const trace = table.getByRole("row", { name: /Former Courage Player/ }).locator(".pr-trace");
  await trace.locator("summary").click();
  await expect(trace).toContainText("Excluded from linked session totals");
  await expect(trace.getByRole("button", {name:/Open day/})).toHaveCount(0);
  await expect(table.getByRole("row", { name: /Alex Example/ })).toContainText("5.1");
  await expect(table.getByRole("row", { name: /Alex Example/ }).getByRole("cell", { name: "0", exact: true })).toBeVisible();
  await room.getByRole("checkbox", { name: "Needs review" }).check();
  await expect(table.getByRole("row", { name: /Alex Example/ })).toHaveCount(0);
  await expect(table.getByRole("row", { name: /Former Courage Player/ })).toBeVisible();
  await room.getByRole("checkbox", { name: "Needs review" }).uncheck();
  await room.getByRole("combobox", { name: "Player" }).selectOption("Former Courage Player");
  await expect(table.getByRole("row", { name: /Alex Example/ })).toHaveCount(0);
  expect(historyReads).toEqual(["2026-11-23"]);
  await room.getByRole("button", { name: "Previous week" }).click();
  await expect(room.getByRole("status")).toContainText("No workbook GPS entries for this week");
  expect(historyReads).toEqual(["2026-11-23", "2026-11-16"]);
});

test("GPS History publishes an isolated test report only after Staff eligibility is confirmed", async ({ page }) => {
  const requests = [];
  let eligible = false;
  let report = null;
  const room = await boot(page, { backend: {
    records: [], writes: [], canEdit: true,
    gpsTestReport(request) {
      requests.push(request.method());
      if (request.method() === "POST") report = request.postDataJSON();
      return { eligible, report };
    },
  } });
  const history = room.getByRole("button", { name: "GPS History", exact: true });
  const card = room.getByRole("region", { name: "GPS test report", exact: true });
  expect(requests).toEqual([]);
  await room.getByRole("button", { name: "Data", exact: true }).click();
  await history.click();
  await expect.poll(() => requests).toEqual(["GET"]);
  await expect(card).toHaveCount(0);
  await room.getByRole("button", { name: "Overview", exact: true }).click();
  eligible = true;
  await room.getByRole("button", { name: "Data", exact: true }).click();
  await history.click();
  await expect(card).toBeVisible();
  await expect(card.getByText(/Test Spelare’s FS Player app only/)).toBeVisible();
  await expect(card.getByLabel("Report date")).toHaveValue("2026-11-24");
  await expect(card.getByLabel("Distance (m)")).toHaveValue("");
  await card.getByLabel("Distance (m)").fill("5000");
  await card.getByLabel("High-speed running (m)").fill("5100");
  await card.getByLabel("Top speed (km/h)").fill("29.5");
  const publish = card.getByRole("button", { name: "Publish test report" });
  await publish.click();
  expect(requests).toEqual(["GET", "GET"]);
  await card.getByLabel("High-speed running (m)").fill("600");
  await room.getByRole("button", { name: "Previous week" }).click();
  await expect(card.getByLabel("Distance (m)")).toHaveValue("5000");
  await publish.click();
  await expect(card.getByRole("status")).toHaveText("Test report published to FS Player.");
  expect(requests).toEqual(["GET", "GET", "POST"]);
  expect(report).toEqual({ date: "2026-11-24", distance: 5000, hsr: 600, maxSpeed: 29.5 });
  await card.getByLabel("Distance (m)").fill("5300.5");
  await publish.click();
  await expect(card.getByRole("status")).toHaveText("Test report published to FS Player.");
  expect(report).toEqual({ date: "2026-11-24", distance: 5300.5, hsr: 600, maxSpeed: 29.5 });
});

test("Team week compares measured players and Squad units on the same activity", async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 950 });
  const room = await boot(page, { backend: {
    records: [], writes: [], canEdit: false,
    gpsActuals: { status: "ready", sample: true, rows: [
      { playerId: "qa-player-a", activityId: "qa-training", sessionDurationMinutes: 62,
        metrics: { distance: 5000, hml: 890, hsr: 303, sprint: 0, accelerations: 18, decelerations: 27, maxSpeed: 27.2 },
        comparable: ["distance", "hsr", "sprint"] },
      { playerId: "qa-player-b", activityId: "qa-training", sessionDurationMinutes: 58,
        metrics: { distance: 4000, hml: 610, hsr: 230, accelerations: 22, decelerations: 26, maxSpeed: 25.4 },
        comparable: ["distance"] },
      { playerId: "qa-player-c", activityId: "qa-training", sessionDurationMinutes: 60,
        metrics: { distance: 5500, hml: 700, accelerations: 16, decelerations: 20, maxSpeed: 28 },
        comparable: ["distance"] },
      { playerId: "qa-player-a", activityId: "qa-next", metrics: { distance: 8300 }, comparable: ["distance"] },
    ] },
  } });
  await expect(room.locator(".pr-kpi")).toHaveCount(0);
  await expect(room.locator(".pr-brief-head")).toContainText("Example GPS data");
  await room.getByText(/GPS averages ·/).first().click();
  await expect(room.locator(".pr-brief-extras")).toContainText("HML733.3 m");
  await room.getByRole("button", { name: "Microcycle" }).click();
  await room.getByRole("button", { name: "Compare", exact: true }).click();
  const comparison = room.getByRole("region", { name: "Squad GPS comparison" });
  await expect(comparison.getByRole("columnheader", { name: "Defenders" })).toBeVisible();
  const comparePlayer = comparison.getByRole("combobox", { name: "Compare player" });
  await comparePlayer.selectOption("qa-player-a");
  const group = comparison.getByRole("combobox", { name: "Position group" });
  const measure = comparison.getByLabel("Chart measure");
  const focus = comparison.locator(".pr-compare-focus:visible");
  await expect(group).toHaveValue("auto");
  await expect(comparison.getByRole("columnheader", { name: "Midfielders" })).toBeVisible();
  const difference = focus.locator("[data-pr-difference]:visible");
  await expect(difference).toHaveText("−0.25 km vs midfielders");
  await expect(focus.locator(".pr-compare-bar:visible")).toHaveCount(3);
  await expect(comparison.getByRole("columnheader", { name: "Defenders" })).toHaveCount(0);
  await room.screenshot({ path: testInfo.outputPath("performance-compare.png") });
  await group.selectOption("");
  await expect(difference).toHaveText("+0.17 km vs squad avg");
  const hml = comparison.getByRole("row", { name: /^HML/ }).getByRole("cell");
  await expect(hml.nth(0)).toHaveText("890");
  await expect(hml.nth(1)).toContainText("733");
  await expect(hml.nth(2)).toContainText("610");
  await expect(hml.nth(3)).toContainText("795");
  await expect(hml.nth(3).getByTitle("2 of 2 measured")).toHaveText("2 / 2");
  await expect(comparison.getByRole("row", { name: /^Sprint distance/ }).getByRole("cell", { name: "0", exact: true })).toBeVisible();
  await expect(comparison.getByRole("row", { name: /^High-speed running/ }).getByTitle("1 of 2 measured")).toHaveText("1 / 2");
  await expect(comparison.getByText(/Unconfirmed speed zones/)).toBeVisible();
  await expect(comparison.getByRole("row", { name: /^High-speed running/ })).not.toContainText("230");
  await group.selectOption("auto");
  await measure.selectOption("4");
  await expect(focus.locator(".pr-compare-result")).toContainText("0 m");
  await expect(difference).toContainText("Only player measured");
  await comparePlayer.selectOption("qa-player-b");
  await expect(difference).toHaveText("No comparable player value");
  await expect(focus.locator(".pr-compare-bar:visible").last()).toContainText("Defenders");
  await expect(comparison.getByRole("columnheader", { name: "Midfielders" })).toHaveCount(0);
  await measure.selectOption("1");
  await expect(difference).toContainText("Only player measured");
  await group.selectOption("squad");
  await expect(difference).toHaveText("−0.83 km vs squad avg");
  await expect(focus.locator(".pr-compare-bar:visible")).toHaveCount(2);
  await group.selectOption("Midfielders");
  await expect(difference).toHaveText("−1.25 km vs midfielders");
  await expect(focus.locator(".pr-compare-bar:visible").last()).toContainText("5.25 km");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: testInfo.outputPath("performance-compare-mobile.png") });
  expect(await room.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(comparison.getByRole("row", { name: /^GPS time/ }).getByRole("cell", { name: "58", exact: true })).toBeVisible();
  await comparison.getByRole("button", { name: /Sat.*28/ }).click();
  await expect(comparison.getByText("Second match", { exact: true })).toBeVisible();
  await expect(comparison.getByText("1 of 3 players with linked GPS", { exact: false })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await room.evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
});

test("Analysis turns a quiet week into an explicit GPS search and opens the exact session", async ({ page }, testInfo) => {
  const empty = { activities: 0, players: 0, metrics: {} };
  const training = { activities: 2, players: 2, metrics: { distance: { average: 6120, players: 2 },
    sprint: { average: 0, players: 1 }, hsr: { average: 455, players: 2 }, maxSpeed: { average: 25.2, players: 2 } } };
  const measured = { status: "ready", rosterSize: 3, scheduled: 4, all: training, training, matches: empty,
    weeks: [{ week: "2026-11-23", ...training }] };
  const quiet = { ...measured, scheduled: 0, all: empty, training: empty, weeks: [] };
  const backend = {
    today: "2026-12-27", rangeReads: [], records: [], writes: [], canEdit: true,
    extraEvents: [
      { id: "staff", type: "meeting", date: "2026-12-26", title: "Staff only" },
      { id: "pitch", type: "training", date: "2027-01-05", time: "10:00", title: "Training" },
      { id: "evening", type: "training", date: day, title: "Evening session", time: "17:00" },
    ],
    readRange(from) { return from === "2026-12-21" ? quiet : measured; },
  };
  await page.setViewportSize({ width: 1470, height: 763 });
  const room = await boot(page, { backend });
  await room.getByRole("button", { name: "Analysis", exact: true }).click();
  const period = room.locator(".pr-analysis");
  const latest = period.getByRole("button", { name: "Find latest GPS week" });
  await expect(latest).toBeVisible();
  await expect(period.getByRole("heading", { name: "No sessions in this period" })).toBeVisible();
  await expect(room.getByRole("button", { name: /Compare session/ })).toHaveCount(0);
  await expect(period.getByRole("button", { name: /Next session.*Training.*5 Jan 2027/ })).toBeVisible();
  await expect(period.getByRole("button", { name: /Previous session.*Second match/ })).toBeVisible();
  expect(backend.rangeReads).toEqual([["2026-12-21", "2026-12-27"]]);
  await page.screenshot({ path: testInfo.outputPath("analysis-off.png") });
  await page.setViewportSize({ width: 320, height: 780 });
  expect(await room.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await page.screenshot({ path: testInfo.outputPath("analysis-off-phone.png") });
  await latest.click();
  await expect(period.getByRole("table", { name: "GPS averages per measured player" })).toBeVisible();
  await expect(room.getByLabel("Selected date")).toHaveValue("2026-11-29");
  expect(backend.rangeReads).toEqual([["2026-12-21", "2026-12-27"], ["2025-12-28", "2026-12-27"], ["2026-11-23", "2026-11-29"]]);
  await expect(period.getByText("6.12 km", { exact: true }).first()).toBeVisible();
  await expect(period.locator(".pr-analysis-sessions")).toContainText("60 min planned");
  await expect(period.locator(".pr-analysis-sessions")).not.toContainText("120 min");
  await page.screenshot({ path: testInfo.outputPath("analysis-week-phone.png") });
  await page.setViewportSize({ width: 1470, height: 763 });
  await page.screenshot({ path: testInfo.outputPath("analysis-week.png") });
  await period.getByRole("button", { name: /Compare session.*Evening session/ }).click();
  await expect(room.getByLabel("Selected date")).toHaveValue(day);
  await expect(room.getByRole("region", { name: "Squad GPS comparison" }).locator(".pr-review-day-sessions strong")).toHaveText("Evening session");
  expect(backend.writes).toEqual([]);
});

test("Analysis keeps a new date when a prior GPS search finishes late", async ({ page }) => {
  const empty = { activities: 0, players: 0, metrics: {} };
  const quiet = { status: "ready", rosterSize: 3, scheduled: 0, all: empty, training: empty, matches: empty, weeks: [] };
  let finish;
  const backend = {
    today: "2026-12-27", rangeReads: [], records: [], writes: [], canEdit: false,
    extraEvents: [{ id: "jan", type: "training", date: "2027-01-05", time: "10:00", title: "Training" }],
    readRange(from) {
      if (!finish && from === "2025-12-28") return new Promise(resolve => { finish = resolve; });
      return quiet;
    },
  };
  const room = await boot(page, { backend });
  await room.getByRole("button", { name: "Analysis" }).click();
  await room.getByRole("button", { name: "Find latest GPS week" }).click();
  await expect.poll(() => typeof finish).toBe("function");
  await room.getByRole("button", { name: /Next session.*Training/ }).click();
  finish({ ...quiet, weeks: [{ week: "2026-11-23", activities: 1 }] });
  await expect(room.getByText("No verified GPS for these sessions")).toBeVisible();
  await expect(room.getByLabel("Selected date")).toHaveValue("2027-01-05");
  expect(backend.rangeReads.at(-1)).toEqual(["2026-12-30", "2027-01-05"]);
  await room.getByRole("button", { name: "Find latest GPS week" }).click();
  await expect(room.getByText(/No linked GPS in the last 365 days/)).toBeVisible();
  expect(backend.writes).toEqual([]);
});

test("Analysis shows distinct training and match averages, including measured zeros and missing weeks", async ({page}, testInfo) => {
  const load = (distance, sprint, players = 2) => ({ activities: 1, players, metrics: {
    distance: { average: distance, players }, sprint: { average: sprint, players },
  } });
  const backend = {
    records: [], writes: [], canEdit: false,
    gpsRange: { status: "ready", rosterSize: 3, scheduled: 4,
      all: { ...load(16480, 315), activities: 3 }, training: { ...load(6260, 0), activities: 2 }, matches: load(10220, 315),
      weeks: [{ week: "2026-11-02", ...load(4020, 0) }, { week: "2026-11-16", ...load(10220, 315) },
        { week: "2026-11-23", ...load(2240, 0) }],
    },
  };
  const room = await boot(page, { backend });
  await room.getByRole("button", { name: "Analysis" }).click();
  await room.getByRole("button", { name: "28 days" }).click();
  const gps = room.getByRole("table", { name: "GPS averages per measured player" });
  await expect(gps.getByRole("row", { name: /^Distance/ }).getByRole("cell")).toHaveText([/16.48 km/, /6.26 km/, /10.22 km/]);
  await room.locator("[data-pr-trend]").selectOption("sprint");
  await expect(room.locator(".pr-room-trend [data-gap]")).toHaveCount(2);
  await expect(room.locator(".pr-room-trend [data-zero]")).toHaveCount(2);
  for (const width of [1470, 390]) {
    await page.setViewportSize({ width, height: 810 });
    expect(await room.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: testInfo.outputPath("analysis-month-" + width + ".png") });
  }
  await room.getByText("1 day with plans outside the schedule").click();
  await room.getByRole("button", { name: /17 Nov.*20 min/ }).click();
  await expect(room.getByLabel("Selected date")).toHaveValue("2026-11-17");
  await expect(room.getByRole("button", { name: "Data", exact: true })).toHaveAttribute("aria-current", "page");
  expect(backend.writes).toEqual([]);
});

test("Season Monitoring loads only the selected GPS range and shows per-player averages and weeks", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const rangeReads = [];
  const training = { activities: 1, players: 2, metrics: { distance: { average: 6120, players: 2 }, sprint: { average: 0, players: 1 } } };
  const room = await boot(page, { backend: {
    records: [], writes: [], canEdit: false, rangeReads,
    gpsRange: { status: "ready", rosterSize: 3, scheduled: 2, all: training, training,
      matches: { activities: 0, players: 0, metrics: {} }, weeks: [{ week: "2026-11-23", ...training }] },
  } });
  expect(rangeReads).toEqual([]);
  await room.getByRole("button", { name: "Analysis" }).click();
  const gps = room.getByRole("table", { name: "GPS averages per measured player" });
  await expect(gps.getByRole("row", { name: /^Distance/ })).toContainText("6.12 km");
  await expect(gps.getByRole("row", { name: /^Sprint distance/ })).toContainText("0 m");
  await room.locator("[data-pr-trend]").selectOption("sprint");
  await expect(room.locator(".pr-trend")).toContainText("Weekly Sprint distance per measured player");
  await room.locator("[data-pr-trend]").selectOption("distance");
  await expect(room.getByText(/1 of 2 scheduled activities measured/)).toBeVisible();
  expect(await room.evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
  for (const label of ["14 days", "28 days", "Season"]) {
    await room.getByRole("button", { name: label, exact: true }).click();
    await expect(gps).toBeVisible();
  }
  expect(rangeReads).toEqual([
    ["2026-11-19", day], ["2026-11-12", day], ["2026-10-29", day], ["2026-01-01", "2026-12-31"],
  ]);
  await room.getByText(/Weekly breakdown/).click();
  await expect(room.getByRole("table", { name: "Weekly GPS averages" })).toContainText("23 Nov");
  await room.getByRole("button", { name: /Open Team week · .*23 Nov.*6.12 km/ }).click();
  await expect(room.locator("[data-pr-date-picker]")).toHaveValue("2026-11-23");
});

test("admin Wellness test loads on demand, refreshes in isolation and closes when the week or player changes", async ({ page }) => {
  const calls = [];
  let canViewWellnessTest = true;
  let row = { date: day, source: "player", stress: "4 / 5", fatigue: "3 / 5",
    sleepQuality: "4 / 5", soreness: "5 / 5", wellnessScore: 4 };
  const backend = {
    canEdit: true, records: [], writes: [],
    checkins(request, params, entries) {
      expect(request.method()).toBe("GET");
      return { canViewWellnessTest, players: entries[squadKey].players, linkedPlayerIds: ["qa-player-a"],
        activities: entries[scheduleKey].events, wellness: [], rpe: [] };
    },
    testWellness(week) {
      calls.push(week);
      return { json: { ok: true, week, wellness: row ? [row] : [] } };
    },
  };
  const room = await boot(page, { backend });
  await room.getByRole("button", { name: "Wellness & RPE", exact: true }).click();
  const open = room.getByRole("button", { name: "Test Spelare", exact: true });
  const panel = room.getByRole("region", { name: "Test Spelare · Wellness" });
  const refresh = panel.getByRole("button", { name: "Refresh test" });
  const ratings = panel.getByRole("table", { name: "Test Spelare ratings" });
  const selected = room.getByRole("checkbox", { name: "Open RPE for Alex Example" });
  await selected.check();
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await expect(room.getByRole("option", { name: "Test Spelare" })).toHaveCount(0);
  expect(calls).toEqual([]);
  await open.click();
  await expect(ratings.getByRole("rowheader")).toContainText("25 Nov");
  await expect(ratings.getByRole("cell")).toHaveText(["4 / 5", "4 / 5", "3 / 5", "4 / 5", "5 / 5"]);
  row = { ...row, fatigue: "4 / 5", wellnessScore: 4.25, editedAt: day + "T14:16:17Z" };
  await refresh.click();
  await expect(ratings.getByRole("rowheader")).toHaveCount(1);
  await expect(ratings.getByText("Edited")).toBeVisible();
  await expect(ratings.getByText("4.25 / 5")).toBeVisible();
  await expect(panel.locator("form, input, select")).toHaveCount(0);
  await expect(room.getByText("0 of 3 players recorded")).toBeVisible();
  await expect(selected).toBeChecked();
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await room.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await room.getByRole("combobox", { name: "Player" }).selectOption("qa-player-b");
  await expect(open).toHaveCount(0);
  await expect(panel).toHaveCount(0);
  await room.getByRole("combobox", { name: "Player" }).selectOption("");
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await open.click();
  await expect(ratings.getByText("Edited")).toBeVisible();
  await room.getByRole("button", { name: "Previous week" }).click();
  await expect(open).toHaveAttribute("aria-expanded", "false");
  await expect(room.getByText("Edited")).toHaveCount(0);
  expect(calls).toEqual(Array(3).fill("2026-11-23"));
  await open.click();
  await expect(panel).toContainText("Test check-ins unavailable");
  row = null;
  await refresh.click();
  await expect(panel).toContainText("No test check-ins this week");
  expect(calls.slice(3)).toEqual(["2026-11-16", "2026-11-16"]);
  canViewWellnessTest = "true";
  await room.getByRole("button", { name: "Refresh responses" }).click();
  await expect(room.getByText("0 of 3 players recorded")).toBeVisible();
  await expect(open).toHaveCount(0);
  await expect(panel).toHaveCount(0);
});

test("admin Wellness test discards late results and clears the panel when access is revoked", async ({ page }) => {
  let release;
  const late = new Promise(resolve => { release = resolve; });
  let calls = 0;
  const room = await boot(page, { backend: {
    canEdit: true, records: [], writes: [],
    checkins: (request, params, entries) => ({ canViewWellnessTest: true, players: entries[squadKey].players,
      linkedPlayerIds: [], activities: [], wellness: [], rpe: [] }),
    testWellness(week) {
      calls++;
      if (calls === 1) return late;
      if (calls === 2) return { json: { ok: true, week, wellness: [] } };
      return { status: 403, json: { ok: false } };
    },
  } });
  await room.getByRole("button", { name: "Wellness & RPE", exact: true }).click();
  const open = room.getByRole("button", { name: "Test Spelare", exact: true });
  const panel = room.getByRole("region", { name: "Test Spelare · Wellness" });
  await open.click();
  await expect.poll(() => calls).toBe(1);
  await open.click();
  await expect(panel).toBeHidden();
  await open.click();
  await expect(panel).toContainText("No test check-ins this week");
  release({ json: { ok: true, week: "2026-11-23", wellness: [{ date: day, source: "player", stress: "4 / 5",
    fatigue: "4 / 5", sleepQuality: "4 / 5", soreness: "4 / 5", wellnessScore: 4 }] } });
  await expect(panel.getByRole("table")).toHaveCount(0);
  await panel.getByRole("button", { name: "Refresh test" }).click();
  await expect(open).toHaveCount(0);
  await expect(panel).toHaveCount(0);
  await expect(room.getByText("0 of 3 players recorded")).toBeVisible();
  expect(calls).toEqual(3);
});

test("staff follow up Wellness by Squad profile and open RPE for selected linked players", async ({ page }) => {
  const requests = [];
  const responses = [];
  const wellness = [{ playerId: "qa-player-a", date: day, score: 82.5, sleepQuality: "Normal" }];
  const backend = {
    canEdit: true, records: [], writes: [],
    checkins(request, params, entries) {
      if (request.method() === "POST") {
        const data = request.postDataJSON();
        requests.push(data);
        responses.push(...data.playerIds.map((playerId) => ({
          playerId, activityId: data.activityId, date: day, rating: null,
        })));
        return { opened: data.playerIds };
      }
      const player = params.get("player");
      requests.push(player);
      return {
        canManageAccounts: true,
        linkedPlayerIds: ["qa-player-a"],
        players: entries[squadKey].players,
        activities: entries[scheduleKey].events.filter(({ type }) => type !== "meeting"),
        deviceSleep: [{ playerId: "qa-player-a", date: day, sleepMinutes: 462, sleepSource: "oura_health_connect" }],
        wellness: wellness.map((entry) => player === "qa-player-b" && entry.playerId === player
          ? { ...entry, painAreaLabels: ["Left knee", "Right calf"] } : entry),
        rpe: responses,
      };
    },
  };
  const room = await boot(page, { backend });
  await expect(room.getByText("RPE has not been opened for this activity.")).toBeVisible();
  expect(requests).toEqual([null]);
  await room.getByRole("button", { name: "Overview", exact: true }).click();
  await room.getByRole("button", { name: "Wellness & RPE", exact: true }).click();
  await expect(room.getByText("1 of 3 players recorded")).toBeVisible();
  await expect(room.getByRole("button", { name: "Test Spelare" })).toHaveCount(0);
  const deviceTable = room.getByRole("table", { name: "Shared sleep" });
  await expect(deviceTable).toContainText("Oura via Health Connect");
  await expect(deviceTable).toContainText("7h 42m");
  await expect(room.getByText("Squad average", { exact: true })).toBeVisible();
  expect(requests).toEqual([null]);
  await expect(room.getByRole("link", { name: /Player Profile/ })).toHaveAttribute("href", "https://player.footballscience.xyz/");
  await expect(room.getByRole("cell", { name: "Account not linked" })).toHaveCount(2);
  await room.getByRole("checkbox", { name: "Open RPE for Alex Example" }).check();
  await room.getByRole("button", { name: "Open RPE for completed session" }).click();
  await expect(room.getByText("Awaiting response")).toBeVisible();
  expect(requests.at(-1)).toMatchObject({ action: "open-rpe", activityId: "qa-training", playerIds: ["qa-player-a"] });
  responses[0].rating = 0;
  wellness.push({ playerId: "qa-player-b", date: day, source: "player", score: null,
    sleepMinutes: 465, sleepSource: "oura_manual", wellnessScore: 2.75, seasonAverage: 3.25, seasonCount: 12,
    sleepQuality: "5 / 5", stress: "2 / 5", fatigue: "3 / 5", soreness: "1 / 5" });
  await room.getByRole("button", { name: "Refresh responses" }).click();
  await expect(room.getByRole("row", { name: /Alex Example/ }).filter({ hasText: "0 / 10" })).toBeVisible();
  await expect(room.getByText("2 of 3 players recorded")).toBeVisible();
  await expect(room.getByText("Average of imported scores", { exact: true }).locator("..")).toContainText("82.5 / 100");
  const records = room.getByRole("region", { name: "Scrollable Wellness records" });
  const playerResponse = records.getByRole("row").filter({ hasText: "Blair Example" });
  await expect(playerResponse.getByText("2.75 / 5", { exact: true })).toBeVisible();
  await expect(playerResponse.getByText("3.25 / 5")).toBeVisible();
  await expect(playerResponse.getByText("−0.5 · 12 prior days")).toBeVisible();
  await expect(playerResponse.getByText("7h 45m")).toBeVisible();
  await expect(playerResponse.getByText("Oura · player entry")).toBeVisible();
  await expect(records.getByRole("row").filter({ hasText: "Alex Example" })).not.toContainText("Oura");
  await expect(records.getByRole("row").filter({ hasText: "Alex Example" })).not.toContainText("prior days");
  await expect(playerResponse.getByRole("cell", { name: "5 / 5", exact: true })).toBeVisible();
  await expect(playerResponse.getByRole("cell", { name: "Player app", exact: true })).toBeVisible();
  await expect(records.getByRole("cell", { name: "Imported", exact: true })).toBeVisible();
  await expect(records.getByRole("list", { name: "Reported pain areas" })).toHaveCount(0);

  const checkinPlayer = room.getByRole("combobox", { name: "Player" });
  await checkinPlayer.selectOption("qa-player-b");
  const reportedAreas = records.getByRole("list", { name: "Reported pain areas" });
  await expect(reportedAreas.getByRole("listitem")).toHaveText(["Left knee", "Right calf"]);
  await expect(deviceTable).toHaveCount(0);
  await expect(records.getByText("−0.5 · 12 prior days")).toBeVisible();
  await expect(records.getByText("7h 45m")).toBeVisible();
  await expect(records.getByText("Oura · player entry")).toBeVisible();
  await expect(records.getByRole("columnheader", { name: /100/ })).toHaveCount(0);
  expect(requests.at(-1)).toBe("qa-player-b");
  await expect(records.getByText("Edited", { exact: true })).toHaveCount(0);
  Object.assign(wellness.find(entry => entry.playerId === "qa-player-b"), {
    stress: "5 / 5", wellnessScore: 3.5, editedAt: day + "T13:26:07Z",
  });
  await room.getByRole("button", { name: "Refresh responses" }).click();
  await expect(records.getByText("Edited", { exact: true })).toBeVisible();
  await expect(records.getByText("3.5 / 5", { exact: true })).toBeVisible();
  await expect(records.getByText("2.75 / 5", { exact: true })).toHaveCount(0);
  await expect(records.getByText("+0.25 · 12 prior days")).toBeVisible();
  await expect(records.getByRole("row")).toHaveCount(2);
  await expect(reportedAreas.getByRole("listitem")).toHaveText(["Left knee", "Right calf"]);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(reportedAreas).toBeVisible();
  expect(await room.evaluate((root) => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
  await page.setViewportSize({ width: 1440, height: 900 });

  await room.getByRole("button", { name: "Players", exact: true }).click();
  await room.getByRole("button", { name: /Alex Example/ }).click();
  await room.getByRole("button", { name: /Wellness & RPE/ }).last().click();
  await expect(room.getByRole("combobox", { name: "Player" })).toHaveValue("qa-player-a");
  await expect(room.getByText("Linked to this Squad profile")).toBeVisible();
  await expect(reportedAreas).toHaveCount(0);
  expect(requests.at(-1)).toBe("qa-player-a");
  await room.getByRole("button", { name: "Overview", exact: true }).click();
  await room.getByText(/Personal wellness changes/).click();
  await expect(room.getByRole("button", { name: /Blair Example · 3.5 \/ 5.*Edited/ })).toBeVisible();
});

test("a signed-in player on mobile sees their own records and submits a 1-10 RPE", async ({ page }, testInfo) => {
  const week = "2026-11-23";
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setFixedTime(new Date(`${day}T20:00:00Z`));
  await page.route("**/api/client-config", (route) => {
    expect(route.request().postDataJSON().email).toBe("player@example.test");
    return route.fulfill({ json: { ok: true, session: { access_token: "qa-player-token" } } });
  });
  let saved = null;
  await page.route("**/api/performance-rpe**", (route) => {
    const request = route.request();
    expect(request.headers().authorization).toBe("Bearer qa-player-token");
    if (request.method() === "POST") {
      expect(request.postDataJSON()).toEqual({ week, activityId: "qa-training", rating: 7 });
      saved = 7;
      return route.fulfill({ json: { ok: true, rating: saved } });
    }
    return route.fulfill({ json: { ok: true, week,
      rpe: [{ activityId: "qa-training", date: day, title: "Midweek training", rating: saved }],
      profile: { id: "player-id", name: "Example Player", firstName: "Example", lastName: "Player", email: "player@example.test", team: "North Carolina Courage" },
      development: { focus: "Scan before receiving", nextStep: "Check both shoulders" },
      gps: [{ date: day, title: "Midweek training", distance: 6370, hsr: 280, maxSpeed: 28.4 }],
      wellness: [{ date: day, score: 82.5, sleepQuality: "Normal" }],
    } });
  });

  await page.goto("/src/modules/performance/rpe-response.html");
  await expect(page.getByRole("heading", { name: "Player Profile" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Wellness" })).toBeHidden();
  await page.getByLabel("Email").fill("player@example.test");
  await page.getByLabel("Password", { exact: true }).fill("fixture-password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: "My Development" })).toBeVisible();
  await expect(page.getByText("Scan before receiving")).toBeVisible();
  await expect(page.getByText(/6.37 km ·/)).toBeVisible();
  await expect(page.getByText("0 of 1 session ratings sent")).toBeVisible();
  await expect(page.getByRole("radio")).toHaveCount(10);
  await expect(page.getByRole("radio", { name: "0", exact: true })).toHaveCount(0);
  await page.screenshot({ path: testInfo.outputPath("player-development-mobile.png") });
  await page.getByRole("radio", { name: "7", exact: true }).check();
  await page.getByRole("button", { name: "Send response" }).click();
  await expect(page.getByText("Response saved.")).toBeVisible();
  await expect(page.getByText("1 of 1 session ratings sent")).toBeVisible();
  await page.getByRole("button", { name: "My Performance" }).click();
  await expect(page.getByText("Submitted · 7 / 10")).toBeVisible();
  await expect(page.getByText("82.5 / 100")).toBeVisible();
  await expect(page.getByText("28.4 km/h")).toBeVisible();
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.screenshot({ path: testInfo.outputPath("player-performance-desktop.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "My Profile" }).click();
  await expect(page.getByLabel("First name")).toHaveValue("Example");
  await expect(page.getByText("player@example.test", { exact: true })).toBeVisible();
  await page.route("**/api/admin-users", (route) => {
    expect(route.request().method()).toBe("PATCH");
    expect(route.request().postDataJSON()).toEqual({ id: "player-id", firstName: "Updated", lastName: "Player" });
    return route.fulfill({ json: { ok: true, user: { firstName: "Updated", lastName: "Player" } } });
  });
  await page.getByLabel("First name").fill("Updated");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Updated Player")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByText("82.5 / 100")).toBeHidden();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("academy players stay outside the active squad, team week and Wellness/RPE staff selections", async ({ page }) => {
  const academyId = "qa-academy";
  const backend = {
    canEdit: true, records: [], writes: [],
    extraPlayers: [{
      id: academyId, name: "Academy Example", rosterType: "academy", countsInSquad: true,
      temporaryFrom: "2026-11-23", temporaryTo: "2026-11-30",
    }],
    checkins(request, params, entries) {
      return {
        canManageAccounts: true,
        linkedPlayerIds: [academyId],
        players: entries[squadKey].players,
        activities: entries[scheduleKey].events.filter(({ type }) => type !== "meeting"),
        wellness: [{ playerId: academyId, date: day, score: 82, sleepQuality: "Normal" }],
        rpe: [{ playerId: academyId, activityId: "qa-training", date: day, rating: 7 }],
      };
    },
  };
  const room = await boot(page, { backend });
  await room.getByRole("navigation", { name: "Performance Room" }).getByRole("button", { name: "Overview" }).click();
  await expect(room.locator(".pr-brief-group").filter({ hasText: "Unavailable" })).toHaveText("Unavailable 0");
  await expect(room.getByRole("button", { name: /Unavailable 0/ })).toHaveCount(0);
  await expect(room.getByText("Academy Example", { exact: true })).toHaveCount(0);
  await expect(room.locator(".pr-brief-group").filter({ hasText: "Modified" })).toContainText("Blair Example");

  const navigation = room.getByRole("navigation", { name: "Performance Room" });
  await navigation.getByRole("button", { name: "Players", exact: true }).click();
  await expect(room.getByRole("button", { name: /Casey Example/ })).toBeVisible();
  await expect(room.getByText("Academy Example", { exact: true })).toHaveCount(0);

  await navigation.getByRole("button", { name: "Microcycle" }).click();
  await room.getByRole("button", { name: "By player", exact: true }).click();
  await expect(room.getByRole("row", { name: /Alex Example/ })).toBeVisible();
  await expect(room.getByRole("row", { name: /Academy Example/ })).toHaveCount(0);

  await room.getByRole("button", { name: "Overview", exact: true }).click();
  await room.getByRole("button", { name: "Wellness & RPE", exact: true }).click();
  await expect(room.getByText("0 of 3 players recorded")).toBeVisible();
  await expect(room.getByText("0 / 0 assigned players answered")).toBeVisible();
  await expect(room.getByRole("option", { name: "Academy Example" })).toHaveCount(0);
  await expect(room.getByRole("row", { name: /Academy Example/ })).toHaveCount(0);
});

test("staff publish an activity briefing, switch to the coach and confirm the current revision", async ({page},testInfo) => {
  let message = "";
  const backend = {
    canEdit:true,writes:[],records:[],
    brief(row,method) {
      if (method === "POST" && row.message) {
        expect(row).toMatchObject({revision:0,owner:"head-coach",activityId:"qa-training",date:day});
        message = row.message;
      }
      const receipt = method === "POST" && !row.message;
      return {revision:message ? 1 : 0,canPublish:!message,canAck:!!message,message,owner:"head-coach",
        readByMe:receipt,receipts:Number(receipt)};
    },
  };
  const room = await boot(page,{backend});
  await room.getByRole("button",{name:"Prepare coach meeting"}).click();
  await room.getByLabel("Follow-up lead").selectOption("head-coach");
  await room.getByLabel("Action for the next session").fill("Check the sprint block <img> at 14.00");
  await room.getByRole("button",{name:"Add follow-up"}).click();
  await room.getByLabel("Action and update").fill("Confirm finishing drill");
  await room.getByLabel("Action status").selectOption({label:"In progress"});
  await room.getByRole("button",{name:"Publish to Coach view"}).click();
  await expect(room.locator(".pr-message")).toContainText("Head coach · Version 1");
  await room.getByRole("button",{name:"Coach view",exact:true}).click();
  await expect(room.locator(".pr-message")).toContainText("<img>");
  await expect(room.locator(".pr-assigned")).toContainText("In progress · Head coach");
  await expect(room.locator(".pr-message img, .pr-brief-checkins, .pr-meeting-editor")).toHaveCount(0);
  await room.getByRole("button",{name:"Confirm read"}).click();
  await expect(room.locator(".pr-message")).toContainText("Read by you");
  for (const width of [1440,720,390,320]) {
    await page.setViewportSize({width,height:850});
    expect(await room.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  }
  await room.screenshot({path:testInfo.outputPath("coach-mobile.png")});
});

test("Coach view protects check-ins, shows paired GPS and reports quality without changing dates", async ({ page }, testInfo) => {
  let reads = 0;
  const backend = {
    canEdit: true, writes: [],
    extraEvents: [{ id: "qa-lift", date: day, title: "Afternoon lift", type: "training", time: "15:00" }],
    records: [{ kind: "plan", subjectKey: "player:qa-player-a", activityId: "qa-training", revision: 1, targets: { distance: 6000 } }],
    gpsActuals: { status: "ready", rows: [
      { playerId: "qa-player-a", activityId: "qa-training", metrics: { distance: 7250, hsr: 419, sprint: 419, maxSpeed: 29.4 }, comparable: ["distance"] },
      { playerId: "qa-player-b", activityId: "qa-training", metrics: { distance: 0 }, comparable: ["distance"], sessionDurationMinutes: 32 },
    ] },
    checkins(request, params, entries) {
      reads++;
      return { players: entries[squadKey].players, linkedPlayerIds: [], activities: [], wellness: [], rpe: [] };
    },
  };
  const room = await boot(page, { backend, coach: true });
  const brief = room.locator(".pr-brief");
  await expect(brief).toContainText("2 of 3 with linked GPS");
  await expect(brief).toContainText("3 in Squad");
  await expect(brief).toContainText("All 2 · 3.625 km");
  await expect(brief.locator(".pr-brief-session").getByRole("row", { name: /Distance.*6 km.*7.25 km/ })).toBeVisible();
  await expect(brief).toContainText("+1.25 km");
  await expect(brief).toContainText("Blair Example");
  await expect(brief).not.toContainText("419 m");
  await expect(brief).not.toContainText("Private clinical note");
  await expect(brief.locator("form, input, textarea, select")).toHaveCount(0);
  await expect(room.getByRole("button", { name: "Exit coach view" })).toBeVisible();
  await brief.getByText(/Distance differences/).click();
  await expect(brief.getByRole("row", { name: /Alex Example/ })).toContainText("7.25 km");
  await room.screenshot({ path: testInfo.outputPath("coach.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await room.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
  await expect(room.getByRole("button", { name: "Data", exact: true })).toHaveCount(0);
  expect(reads).toBe(0);
  await room.getByRole("button", { name: "Exit coach view" }).click();
  await expect.poll(() => reads).toBeGreaterThan(0);
  const overviewReads = reads;
  await room.getByRole("button", { name: "Data", exact: true }).click();
  const checks = room.locator(".pr-quality-lines");
  await expect(checks.getByText("Identical HSR and sprint")).toBeVisible();
  await checks.getByText("Speed zones unconfirmed").click();
  await expect(checks.getByText("Alex Example", { exact: true }).filter({ visible: true })).toBeVisible();
  const activitySelect = room.getByRole("combobox", { name: "Activity" });
  await activitySelect.selectOption("qa-lift");
  await expect(checks.getByText("No linked GPS").locator("..")).toContainText("3 / 3");
  await activitySelect.selectOption("qa-training");
  expect(reads).toBe(overviewReads);
  await room.getByRole("button", { name: /Open session review/ }).click();
  await expect(room.getByRole("region", { name: "Session review" })).toContainText("Midweek training");
  await room.locator('[data-pr-action="plan-review-day"][data-pr-value="2026-11-26"]').click();
  await expect(room.locator("[data-pr-date-picker]")).toHaveValue("2026-11-26");
  await expect(room.locator(".pr-review-empty")).toContainText("No training or match scheduled");
  await expect(room.getByRole("group", { name: "Other sessions this week" }).getByRole("button", { name: /Midweek training/ })).toBeVisible();
  await room.getByRole("button", { name: "Overview", exact: true }).click();
  await expect(brief).toBeVisible();
  await expect(brief.locator(".pr-brief-head")).toHaveCount(0);
  await expect(room.locator("[data-pr-date-picker]")).toHaveValue("2026-11-26");
  await expect.poll(() => reads).toBeGreaterThan(0);
  expect(backend.writes).toEqual([]);
});

test("Staff register previews file, saves test, pairs participation and RPE and excludes GPS inputs",async({page},testInfo)=>{
  const writes=[];
  const playerId="qa-player-a",activityId="qa-training";
  const room=await boot(page,{backend:{canEdit:true,records:[],writes:[],
    register(request,p) {
      if (p.get("kind")==="exposure") return {items:[{date:day,playerId,activityId,minutes:34,source:"Staff"}]};
      if (request.method()==="GET") return {};
      const body=request.postDataJSON();
      writes.push(body);
      return {revision:1,changed:1,items:JSON.parse(body.raw).map(row=>({...row,source:body.label,revision:1}))};
    },
    checkins(req,p,entries){return {players:entries[squadKey].players,activities:[],linkedPlayerIds:[playerId],
      wellness:[{playerId,date:day,score:81},{playerId,date:day,source:"player",sleepQuality:"4 / 5",stress:"2 / 5"}],
      rpe:[{activityId,playerId,rating:6}]};}
  }});
  const click=name=>room.getByRole("button",{name,exact:true}).click();
  await click("Players");
  await click("Testing");
  await click("Add physical test ›");
  const form=room.locator("[data-pr-register]");
  await expect(form).toContainText("weekly revision 0");
  await form.getByLabel("Squad player").selectOption(playerId);
  await form.getByLabel("Protocol & device").fill("Force plate A");
  await form.getByLabel("Result",{exact:true}).fill("32.5");
  await click("Review rows");
  await expect(form).toContainText("1 of 1 rows validated");
  expect(writes).toHaveLength(0);
  await click("Confirm and save");
  await expect(form).toContainText("32.5 cm");
  expect(writes).toHaveLength(1);
  await expect(form.locator('[name="kind"] option')).toHaveText(["Physical test","Participation"]);
  await form.locator('[name="kind"]').selectOption("exposure");
  await form.locator('[name="mode"]').selectOption("file");
  await expect(form).toContainText("weekly revision 0");
  await form.locator('[data-input-file]').setInputFiles({name:"example.csv",mimeType:"text/csv",
    buffer:Buffer.from("date,playerId,activityId,Duration\n2026-11-25,qa-player-a,qa-training,51")});
  await form.locator('[name="label"]').fill("Test device");
  await click("Review rows");
  await form.locator('[data-column="Duration"]').selectOption("minutes");
  await click("Review rows");
  await expect(form).toContainText("51 min");
  const columnsUrl=await form.getByText("Save column mapping").getAttribute("href");
  const template=JSON.parse(decodeURIComponent(columnsUrl.split(",")[1]));
  expect(template.mapping.Duration).toBe("minutes");
  expect(JSON.stringify(template)).not.toContain("qa-player-a");
  await form.getByText("Reuse a column mapping").click();
  await form.locator("[data-template]").setInputFiles({name:"columns.json",mimeType:"application/json",buffer:Buffer.from(JSON.stringify(template))});
  await click("Review rows");
  await expect(form.locator('[data-column="Duration"]')).toHaveValue("minutes");
  await click("Review rows");
  await expect(form.getByText("Confirm and save")).toBeVisible();
  await form.getByText("Reuse a column mapping").click();
  await page.setViewportSize({width:1440,height:1080});
  await room.screenshot({path:testInfo.outputPath("register.png")});
  await form.locator('[name="mode"]').selectOption("batch");
  const file={name:"one.csv",mimeType:"text/csv",buffer:Buffer.from("date,playerId,activityId,minutes\n2026-11-25,qa-player-a,qa-training,51")};
  await form.locator("[data-input-file]").setInputFiles([file,{...file,name:"two.csv"}]);
  await click("Review rows");
  await expect(form).toContainText("Same record in file 2");
  await expect(form.locator("[data-commit]")).toHaveCount(0);
  await form.locator("[data-input-file]").setInputFiles([file]);
  await click("Review rows");
  await expect(form).toContainText("1 of 1 files checked without issues");
  await form.locator('[name="mode"]').selectOption("paste");
  await form.locator('[name="raw"]').fill("playerId\tdate\tactivityId\tminutes\nother\t2026-11-25\tqa-training\t70");
  await form.locator('[name="label"]').fill("Other system");
  await click("Review rows");
  await expect(form).toContainText("Player outside selected squad");
  await expect(form.locator("[data-commit]")).toHaveCount(0);
  await form.locator("[data-link]").selectOption(playerId);
  await click("Review rows");
  await expect(form).toContainText("1 of 1 rows validated");
  await form.locator('[name="label"]').fill("Updated");
  await expect(form.locator("[data-commit]")).toHaveCount(0);
  await click("Overview");
  await click("Participation");
  await expect(form.getByRole("row",{name:/Alex Example/})).toContainText("204");
  await click("Microcycle");
  await room.getByText("Week tools", { exact:true }).click();
  await click("Drill Library");
  await expect(room).toContainText("Exercises in Session Planner");
  await expect(form).toHaveCount(0);
  await click("Microcycle");
  await click("Compare");
  const comparison=room.getByRole("region",{name:"Squad GPS comparison"});
  await comparison.getByRole("combobox",{name:"Compare player"}).selectOption(playerId);
  await expect(comparison.getByRole("row",{name:/^Session RPE/})).toContainText("204");
  await expect(comparison.getByRole("row",{name:/^Imported wellness/})).toContainText("81");
  await expect(comparison.getByRole("row",{name:/^Sleep quality/})).toContainText("4");
  await expect(comparison.getByRole("row",{name:/^GPS time/})).toHaveCount(0);
  await room.screenshot({path:testInfo.outputPath("staff-compare.png")});
  expect(writes).toHaveLength(1);
});

test("Week balance separates matches, units, true zero and missing GPS",async({page},testInfo)=>{
  const room=await boot(page,{backend:{canEdit:true,writes:[],
    records:[5000,7000,0].map((distance,i)=>({kind:"plan",subjectKey:"player:qa-player-"+["a","b","c"][i],activityId:"qa-training",revision:1,targets:{distance,hsr:200}})),
    gpsActuals:{status:"ready",rows:[
      {playerId:"qa-player-a",activityId:"qa-training",metrics:{distance:4750,hsr:250},comparable:["distance"]},
      {playerId:"qa-player-c",activityId:"qa-training",metrics:{distance:0},comparable:["distance"]},
    ]}
  }});
  const click=name=>room.getByRole("button",{name,exact:true}).click();
  await click("Week balance");
  const summary=room.locator(".pr-balance-summary");
  await expect(summary).toContainText("4 km");
  await expect(summary).toContainText("2.375 km");
  await expect(room.getByRole("row",{name:/Alex Example/})).toContainText("0.25 km left");
  await expect(room.getByRole("row",{name:/Casey Example/})).toContainText("Met");
  await expect(room.getByRole("row",{name:/Blair Example/})).toContainText("Incomplete");
  await room.screenshot({path:testInfo.outputPath("balance.png")});
  await room.locator("[data-pr-unit]").selectOption("Midfielder");
  await expect(summary).toContainText("2.5 km");
  await expect(room.getByText("Blair Example")).toHaveCount(0);
  await page.setViewportSize({width:390,height:844});
  expect(await room.evaluate(root=>root.scrollWidth-root.clientWidth)).toBeLessThanOrEqual(1);
  await click("HSR");
  await expect(summary).toContainText("0 paired");
  await click("Matches");
  await expect(room.locator(".pr-register")).toContainText("2 matches");
  await click("References");
  await expect(room.locator(".pr-register a")).toHaveCount(3);
});

test("Overview follows the selected day and session through review, comparison and targets", async ({ page }, testInfo) => {
  const backend = {
    canEdit: true, writes: [],
    extraEvents: [{ id: "qa-lift", date: day, title: "Afternoon lift", type: "training", time: "15:00" }],
    records: [{ kind: "plan", subjectKey: "player:qa-player-a", activityId: "qa-training", revision: 1,
      targets: { distance: 6000, hsr: 440, sprint: 85 } }],
    gpsActuals: { status: "ready", rows: [
      { playerId: "qa-player-a", activityId: "qa-training", metrics: { distance: 7250, hsr: 419, sprint: 419 }, comparable: ["distance"] },
      { playerId: "qa-player-b", activityId: "qa-training", metrics: { distance: 7110, hsr: 350, sprint: 0 }, comparable: ["distance","hsr","sprint"] },
      { playerId: "qa-player-a", activityId: "qa-lift", metrics: { distance: 1250 }, comparable: ["distance"] },
      { playerId: "qa-player-a", activityId: "qa-first", metrics: { distance: 9300 }, comparable: ["distance"] },
    ] },
    checkins(request, params, entries) {
      return {players: entries[squadKey].players, linkedPlayerIds: ["qa-player-a"], activities: entries[scheduleKey].events,
        wellness: [{playerId: "qa-player-a", date: day, score: 81}],
        rpe: [{playerId: "qa-player-a", activityId: "qa-training", date: day, rating: 5}]};
    },
  };
  await page.setViewportSize({ width: 1440, height: 920 });
  const room = await boot(page, {backend});
  const figures = room.locator(".pr-reading");
  const click = name => room.getByRole("button", {name,exact:true}).click();
  const sessions = room.getByRole("group", {name:"Sessions on selected day"});
  await sessions.getByRole("button", {name:/Midweek training/}).click();
  await expect(figures).toContainText("7.18 km");
  await expect(figures).toContainText("2 of 3 measured");
  await expect(figures).toContainText("+1.25 km vs plan");
  await expect(figures).not.toContainText("419 m");
  await expect(figures).toContainText("0 m");
  await expect(room.locator(".pr-brief-checkins")).toContainText("1 of 1 assigned players responded");
  await expect(room.locator(".pr-brief-checkins")).toContainText("RPE 5 / 10");
  const chart = room.getByRole("group",{name:"Select day"});
  await expect(chart.getByRole("button", {name:/Midweek training/})).toHaveAttribute("title", /GPS 7.805 km · 2 players/);
  await expect(chart.locator(".pr-day-bars")).toHaveCount(7);
  await room.screenshot({path:testInfo.outputPath("daily.png")});
  await page.setViewportSize({ width: 390, height: 844 });
  await room.screenshot({path:testInfo.outputPath("daily-mobile.png")});
  const weekBox = await chart.boundingBox();
  expect((await room.getByRole("heading",{name:"Midweek training"}).boundingBox()).y).toBeGreaterThanOrEqual(weekBox.y + weekBox.height);
  expect(await room.evaluate(root=>root.scrollWidth-root.clientWidth)).toBeLessThanOrEqual(1);
  await click("HSR");
  await expect(chart.getByRole("button", {name:/Midweek training/})).toHaveAttribute("title", /GPS 350 m · 1 player/);
  await chart.getByRole("button", {name:/26 Nov/}).click();
  await expect(figures).toHaveCount(0);
  await expect(room.locator(".pr-brief-head")).toHaveCount(0);
  await expect(room.locator("[data-pr-date-picker]")).toHaveValue("2026-11-26");
  await chart.getByRole("button", {name:/Midweek training/}).click();
  await expect(room.locator(".pr-brief-head")).toContainText("Midweek training");
  await sessions.getByRole("button",{name:/Afternoon lift/}).click();
  await expect(figures).toContainText("1.25 km");
  await expect(room.locator(".pr-brief-checkins")).toContainText("RPE has not been opened");
  await click("Wellness & RPE");
  await expect(room.getByRole("combobox",{name:"Activity"})).toHaveValue("qa-lift");
  await click("Overview");
  await click("Compare");
  await expect(room.getByRole("region",{name:"Squad GPS comparison"}).locator(".pr-review-day-sessions strong")).toHaveText("Afternoon lift");
  await click("Overview");
  await click("Set targets");
  await expect(room.getByRole("heading",{name:"Afternoon lift"})).toBeVisible();
  await expect(room.getByRole("region",{name:"Player targets"})).toBeVisible();
  await click("Overview");
  await sessions.getByRole("button",{name:/Midweek training/}).click();
  await click("Review players");
  await expect(room.getByRole("region",{name:"Session review"}).getByRole("heading",{name:"Midweek training"})).toBeVisible();
  expect(backend.writes).toEqual([]);
});

test("Overview leads with the week and keeps the correct GPS sample per measure below it", async ({ page }, testInfo) => {
  const backend = {
    records: [], writes: [], canEdit: true,
    extraEvents: [{ id: "qa-tomorrow", date: "2026-11-26", type: "training", title: "Recovery" }],
    gpsActuals: { status: "ready", rows: [
      { playerId: "qa-player-a", activityId: "qa-training", sessionDurationMinutes: 82,
        metrics: { distance: 6300, hml: 1300, maxSpeed: 29, accelerations: 22, hsr: 740, sprint: 129 }, comparable: ["distance"] },
      { playerId: "qa-player-b", activityId: "qa-training",
        metrics: { distance: 7462, hml: 980, maxSpeed: 30, decelerations: 26, hsr: 650, sprint: 138 }, comparable: ["distance"] },
      { playerId: "qa-player-b", activityId: "qa-first", metrics: { distance: 9350 }, comparable: ["distance"] },
    ] },
    checkins(request, params, entries) {
      return {players: entries[squadKey].players, linkedPlayerIds: ["qa-player-a"], activities: entries[scheduleKey].events,
        wellness: [{playerId: "qa-player-a", date: day, score: 80}], rpe: []};
    },
  };
  await page.setViewportSize({ width: 1470, height: 763 });
  const room = await boot(page, {backend});
  const readings = room.locator(".pr-reading");
  await expect(readings.locator(":scope > dl dt")).toHaveText(["Distance", "GPS time", "HML", "Top speed"]);
  await expect(readings.locator(":scope > dl dd:first-of-type")).toHaveText(["6.881 km", "82 min", "1140 m", "29.5 km/h"]);
  await expect(readings.locator(":scope > dl dd:last-of-type")).toHaveText(["2 of 3 measured", "1 of 3 measured", "2 of 3 measured", "2 of 3 measured"]);
  await expect(readings).not.toContainText("740 m");
  await expect(readings).toContainText("2 on hold");
  await expect(room.locator(".pr-day-key")).not.toContainText("Plan");
  const status = room.getByRole("region", { name: "Daily coverage" });
  await expect(status.getByRole("button", { name: /RPE/ })).toContainText("No requests");
  await expect(status.getByRole("button", { name: /Wellness/ })).toContainText("2 without a report");
  const gps = status.getByRole("button", { name: /GPS/ });
  await expect(gps).toContainText("1 without linked data");
  for (const width of [1470, 1024, 390, 320]) {
    await page.setViewportSize({width, height: 763});
    const measurement = await readings.boundingBox();
    const week = await room.locator(".pr-overview > .pr-week-plot:first-child").boundingBox();
    expect(measurement.y).toBeGreaterThanOrEqual(week.y + week.height);
    expect(week.y).toBeLessThan((await room.locator(".pr-navigation").boundingBox()).y + 100);
    expect(await room.evaluate(root => root.scrollWidth - root.clientWidth)).toBeLessThanOrEqual(1);
    if ([1470,390].includes(width)) await page.screenshot({path: testInfo.outputPath(`session-output-${width}.png`)});
  }
  await gps.click();
  await expect(room.locator(".pr-quality .pr-panel-head")).toContainText("Midweek training");
  await expect(room.getByRole("region", {name: "Speed zone review"})).toBeVisible();
  expect(backend.writes).toEqual([]);
});

test("Unconfirmed HSR and sprint remain reviewable as source metres only for the active session", async ({ page }) => {
  await page.setViewportSize({width: 390, height: 844});
  const backend = {
    records: [], writes: [], canEdit: true,
    extraEvents: [{ id: "qa-lift", date: day, title: "Afternoon lift", type: "training", time: "15:00" }],
    gpsActuals: { status: "ready", rows: [
      {playerId:"qa-player-a",activityId:"qa-training",metrics:{distance:7100,hsr:127.4,sprint:127.4},comparable:["distance"]},
      {playerId:"qa-player-b",activityId:"qa-training",metrics:{distance:6200,hsr:0},comparable:["distance"]},
      {playerId:"qa-player-c",activityId:"qa-training",metrics:{hsr:246,sprint:11},comparable:["hsr"]},
      {playerId:"qa-player-a",activityId:"qa-lift",metrics:{hsr:35,sprint:0},comparable:["hsr","sprint"]},
      {playerId:"former-player",activityId:"qa-training",metrics:{hsr:994,sprint:994},comparable:[]},
    ] },
  };
  const room = await boot(page,{backend});
  const sessions = room.getByRole("group",{name:"Sessions on selected day"});
  await sessions.getByRole("button",{name:/Midweek training/}).click();
  const readings = room.locator(".pr-reading");
  await expect(readings).toContainText("246 m");
  await expect(readings).not.toContainText("127.4");
  await expect(readings).toContainText("2 on hold");
  await expect(room.locator(".pr-zone-link")).toContainText("Speed thresholds in km/h unconfirmed");
  await room.getByRole("button",{name:/Review source distances/}).click();
  const source = room.getByRole("region",{name:"Speed zone review"});
  await expect(source).toContainText("1 of 2 players with both values");
  await source.getByText(/View source distances by player/).click();
  const table = source.getByRole("table");
  await expect(table.getByRole("row",{name:/Alex Example/}).getByRole("cell")).toHaveText(["127.4","127.4"]);
  await expect(table.getByRole("row",{name:/Blair Example/}).getByRole("cell")).toHaveText(["0","—"]);
  await expect(table.getByRole("row",{name:/Casey Example/})).toContainText("In comparison");
  await expect(table).not.toContainText("994");
  expect(await room.evaluate(root=>root.scrollWidth-root.clientWidth)).toBeLessThanOrEqual(1);
  await room.getByRole("combobox",{name:"Activity"}).selectOption("qa-lift");
  await expect(source).toHaveCount(0);
  const coverage = room.locator(".pr-quality .pr-roster-tool");
  await coverage.locator("summary").click();
  await coverage.getByRole("button",{name:/Midweek training/}).click();
  await expect(room.getByRole("combobox",{name:"Activity"})).toHaveValue("qa-training");
  await room.getByRole("combobox",{name:"Activity"}).selectOption("qa-lift");
  await room.getByRole("button",{name:"Overview",exact:true}).click();
  await expect(readings).toContainText("35 m");
  await expect(readings).toContainText("0 m");
  await expect(room.locator(".pr-zone-link")).toHaveCount(0);
  expect(backend.writes).toEqual([]);
});

test("GPS Devices links Squad, separates session swaps, previews CSV, protects unsaved edits and works on mobile", async ({page}, info) => {
  const saves = [], reads = [], saved = new Map();
  const room = await boot(page, {backend:{canEdit:true,records:[],writes:[],
    extraPlayers:[{id:"archived",name:"Past Player",archivedAt:"2026-04-01",rosterType:"squad"}],
    devices(request, params) {
      const id = params.get("activityId");
      const state = saved.get(id) ?? {revision:0,items:[]};
      if (request.method() === "GET") { reads.push(id); return state; }
      const body = request.postDataJSON();
      const items = body.items ?? [...state.items.filter(r=>r.playerId!=="qa-player-a"), {playerId:"qa-player-a",deviceId:"030",athleteId:"A1"}];
      if (body.mode === "preview") return {...state,items,preview:true};
      saves.push({id,...body});
      saved.set(id,{items,revision:state.revision+1});
      return saved.get(id);
    },
  }});
  const click = name => room.getByRole("button",{name,exact:true}).click();
  await click("Data");
  expect(reads).toHaveLength(0);
  await click("GPS Devices");
  const area = room.locator(".pr-devices");
  await expect(area).toContainText("0 of 3 players");
  await expect(area).not.toContainText("Past Player");
  const alex = area.getByLabel("GPS device ID for Alex Example");
  const blair = area.getByLabel("GPS device ID for Blair Example");
  await alex.fill("001");
  await blair.fill("001");
  await expect(area.getByRole("alert")).toContainText("twice");
  await expect(area.getByRole("button",{name:"Review changes"})).toBeDisabled();
  await blair.fill("002");
  page.once("dialog",d=>d.dismiss());
  await click("Players");
  await expect(alex).toHaveValue("001");
  await click("Review changes");
  await click("Back to editing");
  await expect(blair).toHaveValue("002");
  await click("Review changes");
  expect(saves).toHaveLength(0);
  await click("Save assignments");
  await expect(area).toContainText("2 of 3 players");
  await area.getByLabel("Missing device").check();
  await expect(alex).toBeHidden();
  await area.getByLabel("Missing device").uncheck();
  const select = area.locator("[data-pod-session]");
  await select.selectOption("qa-training");
  await click("Use squad defaults");
  await expect(blair).toHaveValue("002");
  await alex.fill("002"); await blair.fill("001");
  await click("Review changes");
  await click("Save assignments");
  await expect(area).toContainText("Assignments saved");
  await select.selectOption("");
  await expect(alex).toHaveValue("001");
  expect(saves.map(x=>x.id)).toEqual(["","qa-training"]);
  const file = area.locator("[data-pod-file]");
  const upload = text => file.setInputFiles({name:"devices.csv",mimeType:"text/csv",buffer:Buffer.from(text)});
  await upload("playerId,deviceId\noutside,030");
  await expect(area.getByRole("alert")).toContainText("Unknown Squad ID");
  await upload("playerId,deviceId,athleteId\nqa-player-a,030,A1");
  await expect(area).toContainText("Pod 030");
  expect(saves).toHaveLength(2);
  await click("Cancel");
  await expect(alex).toHaveValue("001");
  if (process.env.FS_DEVICE_SHOTS) await page.screenshot({path:info.outputPath("devices.png")});
  await page.setViewportSize({width:390,height:844});
  await expect(area.getByText("Sync not connected",{exact:false})).toBeVisible();
  expect(await area.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
  if (process.env.FS_DEVICE_SHOTS) await page.screenshot({path:info.outputPath("devices-mobile.png")});
  await click("Clear IDs for Alex Example");
  await click("Review changes");
  await expect(area).toContainText("Unassigned");
  await click("Back to editing");
  page.once("dialog",d=>d.accept());
  await click("Discard changes");
  await expect(alex).toHaveValue("001");
  await upload("playerId,deviceId,athleteId\nqa-player-a,030,A1");
  await click("Save assignments");
  await expect(alex).toHaveValue("030");
  expect(saves[2].raw).toContain("qa-player-a,030,A1");
});

test("GPS Devices Whistle names preview, save, search, session check and unlink stay independent from devices",async({page},info)=>{
  let saved={revision:0,items:[]};
  const room=await boot(page,{backend:{canEdit:true,records:[],writes:[],devices(req,params){
    if(params.get("provider")==="statsports")return {revision:0,items:[{playerId:"qa-player-a",deviceId:"004"}]};
    if(req.method()==="GET")return saved;
    const body=req.postDataJSON();
    if(body.mode==="match")return {...saved,results:[{index:0,via:"alias",playerId:"qa-player-a"},{index:1,reason:"historical"}]};
    const items=body.items.filter(r=>!r.clear);
    if(body.mode==="preview")return {...saved,items,preview:true};
    saved={items,revision:saved.revision+1};return saved;
  }}});
  const click=name=>room.getByRole("button",{name,exact:true}).click();
  await click("Data"); await click("GPS Devices"); await click("Whistle names");
  const area=room.locator(".pr-devices");
  const name=area.getByLabel("Whistle name for Alex Example");
  const aliases=area.getByLabel("Aliases for Alex Example");
  await name.fill("Alexandra Example");await aliases.fill("Lex Example | A. Example");
  await area.getByLabel("Whistle name for Blair Example").fill("LEX EXAMPLE");
  await click("Review changes");
  await expect(area.getByRole("alert")).toContainText("twice");
  await area.getByLabel("Whistle name for Blair Example").fill("Blair Sample");
  await area.getByLabel("Historical only for Blair Example").check();
  page.once("dialog",d=>d.dismiss());await click("Device assignments");await expect(name).toHaveValue("Alexandra Example");
  await click("Review changes");
  await expect(area).toContainText("Blair Sample · Historical");expect(saved.revision).toBe(0);
  await click("Back to editing");await expect(aliases).toHaveValue("Lex Example | A. Example");
  await click("Review changes");await click("Save Whistle names");
  await expect(area).toContainText("1 active · 1 historical · 1 unlinked");
  await click("Device assignments");await expect(area.getByLabel("GPS device ID for Alex Example")).toHaveValue("004");
  await click("Whistle names");
  await expect(aliases).toHaveValue("Lex Example | A. Example");
  if(process.env.FS_DEVICE_SHOTS)await page.screenshot({path:info.outputPath("names.png")});
  await area.getByRole("searchbox").fill("lex ex");
  await expect(area.getByLabel("Whistle name for Blair Example")).toBeHidden();
  await area.locator("summary").click();
  await area.getByLabel("Whistle session names").fill("Lex Example\nBlair Sample");
  await click("Check names");
  await expect(area.locator("[data-matches]")).toContainText("Alex Example");
  await expect(area.locator("[data-matches]")).toContainText("Historical only");
  await page.setViewportSize({width:390,height:844});
  await area.locator("summary").click();
  await expect(area).toBeVisible();
  expect(await area.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThan(3);
  if(process.env.FS_DEVICE_SHOTS)await page.screenshot({path:info.outputPath("names-mobile.png")});
  await click("Unlink Alex Example");await click("Review changes");await expect(area).toContainText("→ Unlinked");
});
