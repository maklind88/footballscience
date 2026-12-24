import { expect, test } from "@playwright/test";
import { existsSync } from "node:fs";
import { homeIcon } from "../src/modules/home/home-icons.mjs";
import {
  renderHomeUpcomingLineupCard,
  selectHomeUpcomingLineup,
} from "../src/modules/home/upcoming-lineup-card.mjs";

const formationSlots = ["gk", "lb", "lcb", "rcb", "rb", "lcm", "cm", "rcm", "lw", "st", "rw"];
const players = formationSlots.map((slot, index) => ({
  id: `player-${index + 1}`,
  name: `${slot.toUpperCase()} Player`,
  number: String(index + 1),
}));
const lineupAssignments = Object.fromEntries(formationSlots.map((slot, index) => [slot, players[index].id]));

test("Home links the next match squad and Starting XI to their Presentation source without exposing the lineup", () => {
  const nextMatch = {
    id: "match-boston",
    date: "2026-08-29",
    time: "19:00",
    type: "match",
    title: "NCC - Boston",
  };
  const model = selectHomeUpcomingLineup({
    nextMatch,
    scheduleMatches: [nextMatch],
    players,
    dateLabel: "Sat 29 Aug",
    relativeLabel: "Sat 29 Aug",
    presentationState: {
      decks: {
        "2026-08-27": {
          updatedAt: "2026-08-27T15:00:00.000Z",
          infoSlides: [
            { layout: "starting-xi", formation: "4-3-3", lineup: lineupAssignments },
            { layout: "match-squad", matchSquadPlayerIds: players.map((player) => player.id) },
          ],
        },
      },
    },
  });

  expect(model).toMatchObject({
    hasMatch: true,
    matchId: "match-boston",
    title: "NCC - Boston",
    meta: "Sat 29 Aug · 19:00",
    formationLabel: "4-3-3",
    selectedCount: 11,
    startingXiCount: 11,
    matchSquadCount: 11,
    hasStartingXi: true,
    hasMatchSquad: true,
    status: "ready",
    source: "Presentation",
    sourceDate: "2026-08-27",
    routes: {
      matchSquad: { dateValue: "2026-08-27", meetingType: "team", target: "match-squad" },
      startingXi: { dateValue: "2026-08-27", meetingType: "team", target: "starting-xi" },
    },
  });

  const html = renderHomeUpcomingLineupCard({ upcomingLineup: model }, (value) => String(value ?? ""));
  expect(html).toContain('aria-label="Upcoming match selection"');
  expect(html).toContain(
    '<h2>NCC - Boston <span class="dashboard-match-gateway-date">(Sat 29 Aug · 19:00)</span></h2>'
  );
  expect(html).not.toContain("<h2>Team Selection</h2>");
  expect(html).not.toContain("<strong>NCC - Boston</strong>");
  expect(html).not.toContain("dashboard-match-gateway-summary");
  expect(html).not.toContain("Prepare the matchday squad");
  expect(html).toContain('<span class="dashboard-match-selection-state">11 selected</span>');
  expect(html).toContain('<span class="dashboard-match-selection-state">11/11</span>');
  expect(html).toContain("<small>4-3-3</small>");
  expect(html).toContain("<strong>19:00</strong>");
  expect(html).toContain("<small>Sat 29 Aug 2026</small>");
  expect(html).toContain('data-match-selection-target="match-squad"');
  expect(html).toContain('data-match-selection-target="starting-xi"');
  expect(html).toContain('data-match-selection-date="2026-08-27"');
  expect(html).not.toContain("GK Player");
  expect(html).not.toContain("dashboard-lineup-pitch");
  expect(html).not.toContain('data-open-workspace="gameplan"');
});

test("Home routes separately saved squad and lineup selections to the correct meeting decks", () => {
  const nextMatch = { id: "match-gotham", date: "2026-09-06", type: "match", title: "NCC - Gotham" };
  const model = selectHomeUpcomingLineup({
    nextMatch,
    scheduleMatches: [nextMatch],
    players,
    presentationState: {
      decks: {
        "2026-09-04": {
          updatedAt: "2026-09-04T09:00:00.000Z",
          infoSlides: [{ layout: "match-squad", matchSquadPlayerIds: players.slice(0, 7).map((player) => player.id) }],
        },
      },
      meetingDecks: {
        technical: {
          "2026-09-05": {
            updatedAt: "2026-09-05T14:00:00.000Z",
            infoSlides: [{ layout: "starting-xi", formation: "4-3-3", lineup: lineupAssignments }],
          },
        },
      },
    },
  });

  expect(model.matchSquadCount).toBe(7);
  expect(model.startingXiCount).toBe(11);
  expect(model.routes.matchSquad).toEqual({ dateValue: "2026-09-04", meetingType: "team", target: "match-squad" });
  expect(model.routes.startingXi).toEqual({ dateValue: "2026-09-05", meetingType: "technical", target: "starting-xi" });
});

test("Home preserves the presentation dates without adding deadlines to the two selection buttons", () => {
  const nextMatch = { id: "match-angel-city", date: "2026-08-26", type: "match", title: "NCC - Angel City" };
  const emptyModel = selectHomeUpcomingLineup({ nextMatch, scheduleMatches: [nextMatch], players });

  expect(emptyModel.routes.matchSquad).toEqual({ dateValue: "2026-08-26", meetingType: "team", target: "match-squad" });
  expect(emptyModel.routes.startingXi).toEqual({ dateValue: "2026-08-25", meetingType: "team", target: "starting-xi" });

  const squadOnlyModel = selectHomeUpcomingLineup({
    nextMatch,
    scheduleMatches: [nextMatch],
    players,
    presentationState: {
      decks: {
        "2026-08-26": {
          infoSlides: [{ layout: "match-squad", matchSquadPlayerIds: players.map((player) => player.id) }],
        },
      },
    },
  });
  expect(squadOnlyModel.routes.matchSquad.dateValue).toBe("2026-08-26");
  expect(squadOnlyModel.routes.startingXi.dateValue).toBe("2026-08-25");

  const html = renderHomeUpcomingLineupCard({ upcomingLineup: emptyModel }, (value) => String(value ?? ""));
  const actions = html.match(/<nav class="dashboard-match-selection-actions"[\s\S]+?<\/nav>/)?.[0] || "";
  const [startingXi, squad] = actions.match(/<button[\s\S]+?<\/button>/g) || [];
  expect(startingXi).toContain(homeIcon("pitch"));
  expect(startingXi).toContain("<strong>Starting XI</strong>");
  expect(squad).toContain(homeIcon("staff"));
  expect(squad).toContain("<strong>Match squad</strong>");
  expect(actions.replace(/<[^>]*>/g, "")).not.toMatch(/\bMD\b|matchday squad|2026|Aug/i);
  expect(html).toContain('data-match-selection-date="2026-08-26"');
  expect(html).toContain('data-match-selection-date="2026-08-25"');
});

test("Home keeps Schedule and saved match history available when no future match exists", () => {
  const historyItem = {
    title: "NCC - Portland",
    meta: "Sat 22 Aug · 18:00",
    formationLabel: "4-3-3",
    startingXiCount: 11,
    matchSquadCount: 18,
    hasStartingXi: true,
    hasMatchSquad: true,
    startingXiStatus: "ready",
    matchSquadStatus: "partial",
    routes: {
      matchSquad: { dateValue: "2026-08-20", meetingType: "team", target: "match-squad" },
      startingXi: { dateValue: "2026-08-20", meetingType: "team", target: "starting-xi" },
    },
  };
  const model = selectHomeUpcomingLineup({ history: [historyItem] });
  const html = renderHomeUpcomingLineupCard({ upcomingLineup: model, canAccessSchedule: true });

  expect(model).toMatchObject({ hasMatch: false, selectedCount: 0, status: "missing" });
  expect(html).toContain("No upcoming match");
  expect(html).toContain("Previous matches");
  expect(html).toContain("NCC - Portland");
  expect(html).toContain('class="dashboard-match-history-actions"');
  expect(html).toContain('role="group"');
  expect(html).toContain('aria-label="NCC - Portland selections"');
  expect(html).toContain('data-match-selection-create="false"');
  expect(html).toContain('data-open-workspace="schedule"');
  expect(html).not.toContain('data-open-workspace="gameplan"');
});

test("Home fixture shortcuts jump to the day and only open Schedule with permission", () => {
  const first = { id: "first", type: "match", date: "2027-01-16", title: "NCC - Orlando", time: "15:00" };
  const second = { ...first, id: "second", date: "2027-01-23", title: "Louisville - NCC" };
  const fixtures = [first, second];
  const upcomingLineup = selectHomeUpcomingLineup({ nextMatch: first, scheduleMatches: fixtures, fixtures });
  const context = { upcomingLineup, homeDate: "2027-01-15", canAccessSchedule: true };
  const before = renderHomeUpcomingLineupCard(context);
  expect(before).toContain("Fixtures");
  expect(before).toContain("Upcoming matches");
  expect(before).toContain("Louisville - NCC");
  expect(before).toContain('data-home-match-day="2027-01-23"');
  expect(before).toContain('class="dashboard-match-banner" data-home-match-day="2027-01-16"');
  expect(before).toContain("Go to match day");
  expect(before).not.toContain("data-dashboard-open-schedule-date");

  const onMatchDay = { ...context, homeDate: first.date };
  const selected = renderHomeUpcomingLineupCard(onMatchDay);
  expect(selected).toContain('data-dashboard-open-schedule-date="2027-01-16"');
  expect(selected).toContain("View match day schedule");
  const restricted = renderHomeUpcomingLineupCard({ ...onMatchDay, canAccessSchedule: false });
  expect(restricted).not.toContain("data-dashboard-open-schedule-date");
  expect(restricted).not.toContain("View match day schedule");
  expect(restricted).not.toContain("Louisville");
  expect(restricted).not.toContain("data-home-match-day");
  expect(restricted).toContain("<strong>15:00</strong>");
  expect(renderHomeUpcomingLineupCard({ canAccessSchedule: false })).not.toContain('data-open-workspace="schedule"');
});

test("Home keeps away fixtures in order and preserves imported time zones unless Schedule sets a time", () => {
  const match = { id: "away", type: "match", date: "2027-01-23", title: "Louisville - NCC (7:30 PM ET)" };
  const homeClub = { clubName: "North Carolina Courage", initials: "NCC", logoUrl: "/club.svg" };
  const render = (nextMatch) => renderHomeUpcomingLineupCard({
    homeClub, upcomingLineup: selectHomeUpcomingLineup({ nextMatch, scheduleMatches: [nextMatch] }),
  });
  const imported = render(match);
  expect(imported).toContain("<strong>Louisville</strong>");
  expect(imported).toContain("<strong>7:30 PM ET</strong>");
  expect(imported).toContain('<img src="/club.svg"');
  expect(imported.indexOf("<strong>Louisville</strong>")).toBeLessThan(imported.indexOf("<strong>7:30 PM ET</strong>"));
  expect(imported.indexOf("<strong>7:30 PM ET</strong>")).toBeLessThan(imported.indexOf('<img src="/club.svg"'));
  expect(render({ ...match, time: "19:45" })).toContain("<strong>19:45</strong>");
  const unnamed = render({ ...match, title: "Winter Cup" });
  expect(unnamed).toContain("<strong>Winter Cup</strong>");
  expect(unnamed).toContain("<strong>TBD</strong>");
  expect(unnamed.match(/class="dashboard-match-team"/g)).toHaveLength(1);
  expect(unnamed).toContain('class="dashboard-match-title"');
  expect(unnamed).toContain('<img src="/club.svg"');
  expect(unnamed).not.toContain("<span>WC</span>");
  const single = render({ ...match, title: "Orlando" });
  expect(single.indexOf("<strong>NCC</strong>")).toBeGreaterThan(0);
  expect(single.indexOf("<strong>NCC</strong>")).toBeLessThan(single.indexOf("<strong>TBD</strong>"));
  expect(single.indexOf("<strong>TBD</strong>")).toBeLessThan(single.indexOf("<strong>Orlando</strong>"));
});

test("Home resolves Courage schedule names, full names and past opponents to local crests", () => {
  const homeClub = { clubName: "North Carolina Courage", initials: "NCC", logoUrl: "/club.svg" };
  const matches = [
    ["Orlando", "orlando-pride.svg"], ["Louisville", "racing-louisville.svg"],
    ["Carolina Ascent", "carolina-ascent.png"], ["Boston", "boston-legacy.svg"],
    ["NCC - Denver", "denver-summit.svg"], ["Gotham - NCC", "gotham.svg"],
    ["Houston - NCC", "houston-dash.svg"], ["NCC - San Diego", "san-diego-wave.svg"],
    ["Seattle - NCC", "seattle-reign.svg"], ["NCC - Utah", "utah-royals.svg"],
    ["NCC - Portland", "portland-thorns.svg"], ["Kansas City - NCC", "kansas-city-current.svg"],
    ["Washington - NCC", "washington-spirit.svg"], ["NCC - Bay FC", "bay-fc.svg"],
    ["NCC - Angel City", "angel-city.svg"], ["Chicago - NCC", "chicago-stars.svg"],
    ["Rosenborg - NCC", "rosenborg.png"], ["Brann - NCC", "brann.png"],
    ["Racing Louisville FC vs NC Courage (7PM ET)", "racing-louisville.svg"],
    ["NCC - Orlanda (8PM ET)", "orlando-pride.svg"], ["NCC - Gotham (PM ET)", "gotham.svg"],
  ];
  const clubTints = new Map();
  for (const [title, file] of matches) {
    const match = { title, date: "2027-01-16", type: "match" };
    const upcomingLineup = selectHomeUpcomingLineup({ nextMatch: match, fixtures: [match], history: [match] });
    const html = renderHomeUpcomingLineupCard({ homeClub, upcomingLineup, canAccessSchedule: true });
    const path = "assets/team-logos/opponents/" + file;
    expect(existsSync(new URL("../" + path, import.meta.url)), file).toBe(true);
    expect(html.split('src="' + path + '"').length - 1, title).toBe(3);
    expect(html.match(/src="\/club.svg"/g), title).toHaveLength(1);
    const sides = Object.fromEntries([...html.matchAll(/--match-(left|right)(-dark)?:(#[a-f0-9]{6})/g)]
      .map(([, side, theme, value]) => [side + (theme || ""), value]));
    const away = title.endsWith("- NCC") || title.includes("vs NC Courage");
    const own = away ? "right" : "left";
    const opponent = away ? "left" : "right";
    expect([sides[own], sides[own + "-dark"]], title).toEqual(["#e5effa", "#273c56"]);
    const tint = [sides[opponent], sides[opponent + "-dark"]];
    expect(tint, title).not.toContain(undefined);
    expect(tint, title).not.toContain("#eef1f5");
    if (clubTints.has(file)) expect(tint, title).toEqual(clubTints.get(file));
    clubTints.set(file, tint);
  }
  for (const theme of [0, 1]) expect(new Set([...clubTints.values()].map(pair => pair[theme])).size).toBe(18);
});

test("Home uses shields for unverified teams and neutral marks for undecided fixtures", () => {
  const club = { clubName: "North Carolina Courage", initials: "NCC", logoUrl: "/club.svg" };
  const render = (title, homeClub = club) => renderHomeUpcomingLineupCard({
    homeClub, upcomingLineup: selectHomeUpcomingLineup({ nextMatch: { title, date: "2027-01-16" } }),
  });
  expect(render("NCC - Boys Academy")).toContain('class="dashboard-match-shield">BA</b>');
  expect(render("Playoff")).toContain('class="dashboard-match-shield">✦</b>');
  expect(render("Playoff")).toContain("--match-right:#eef1f5");
  expect(render("Unknown - NCC")).toContain("--match-left-dark:#2d3746");
  expect(render("Houston - NCC")).toContain("--match-left:#feeadc;--match-right:#e5effa");
  expect(render("Orlando", { ...club, clubName: "Another Club", initials: "AC" })).not.toContain("#f0eaf9");
  expect(render("Playoff")).not.toContain("team-logos/opponents");
  expect(render("Louisville United")).not.toContain("racing-louisville.svg");
  expect(render("Louisville", { ...club, clubName: "Another Club", initials: "AC" })).not.toContain("racing-louisville.svg");
  expect(render("NCC - ../../Boston")).not.toContain("team-logos/opponents");
});

test("Home escapes untrusted fixture text in the banner, fixture list and accessible labels", () => {
  const match = { id: "cup", type: "match", date: "2027-01-16", title: 'NCC - <img src="x"> & Co' };
  const upcomingLineup = selectHomeUpcomingLineup({ nextMatch: match, scheduleMatches: [match], fixtures: [match] });
  const html = renderHomeUpcomingLineupCard({ upcomingLineup, canAccessSchedule: true });
  expect(html).not.toContain("<img");
  expect(html).toContain("<strong>&lt;img src=&quot;x&quot;&gt; &amp; Co</strong>");
  expect(html).toContain("<span>NCC - &lt;img src=&quot;x&quot;&gt; &amp; Co</span>");
  expect(html).toContain('aria-label="NCC - &lt;img src=&quot;x&quot;&gt; &amp; Co team selection"');
});
