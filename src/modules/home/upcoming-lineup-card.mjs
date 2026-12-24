import { escapeHtml as defaultEscapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { formatHomeDate, splitHomeFixture } from "./home-season-dates.mjs";
import { homeIcon } from "./home-icons.mjs";
import { isHomeClub, renderClubMark, resolveClubMark } from "./home-club-marks.mjs";
import { resolveGameplanPresentationLineup } from "../gameplan/gameplan-presentation-adapter.mjs";

function cleanText(value = "") {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function addDaysToDateValue(dateValue = "", dayOffset = 0) {
  const normalizedDate = cleanText(dateValue);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalizedDate)) return "";
  const [year, month, day] = normalizedDate.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + Number(dayOffset || 0)));
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

function normalizeMeetingType(value = "") {
  return cleanText(value).toLowerCase() === "technical" ? "technical" : "team";
}

function getSelectionStatus(count = 0, expectedCount = 0, hasSelection = false) {
  if (!hasSelection) return "missing";
  if (expectedCount && count >= expectedCount) return "ready";
  return count ? "partial" : "empty";
}

function getSelectionRoute(lineup = {}, match = {}, target = "starting-xi") {
  const isMatchSquad = target === "match-squad";
  const ownDate = isMatchSquad ? lineup.matchSquadSourceDate : lineup.startingXiSourceDate;
  const ownMeetingType = isMatchSquad
    ? lineup.matchSquadSourceMeetingType
    : lineup.startingXiSourceMeetingType;
  const pairedMeetingType = isMatchSquad
    ? lineup.startingXiSourceMeetingType
    : lineup.matchSquadSourceMeetingType;
  const matchDate = cleanText(match?.date);
  const creationDate = isMatchSquad ? matchDate : addDaysToDateValue(matchDate, -1);
  return {
    dateValue: cleanText(ownDate || creationDate),
    meetingType: normalizeMeetingType(ownMeetingType || pairedMeetingType || lineup.sourceMeetingType),
    target,
  };
}

export function selectHomeUpcomingLineup({
  nextMatch = null,
  scheduleMatches = [],
  presentationState = {},
  players = [],
  isArchivedPlayer,
  dateLabel = "",
  relativeLabel = "",
  fixtures = [],
  history = [],
} = {}) {
  const match = nextMatch && typeof nextMatch === "object" ? nextMatch : null;
  const lineup = resolveGameplanPresentationLineup({
    presentationState,
    scheduleMatches,
    plan: match
      ? {
          matchEventId: cleanText(match.id),
          date: cleanText(match.date),
          lineup: {},
        }
      : { lineup: {} },
    players,
    isArchivedPlayer,
  });
  const startingXiCount = lineup.startingPlayerIds.length;
  const matchSquadCount = lineup.matchSquadPlayerIds.length;
  const matchTitle = cleanText(match?.title || match?.opponent || "Upcoming match");
  const matchMeta = [relativeLabel || dateLabel, cleanText(match?.time)].filter(Boolean).join(" · ");

  return {
    hasMatch: Boolean(match),
    matchId: cleanText(match?.id),
    dateValue: cleanText(match?.date),
    title: matchTitle,
    opponent: cleanText(match?.opponent),
    kickOff: cleanText(match?.time),
    meta: matchMeta,
    formationLabel: lineup.formationLabel || "4-3-3",
    selectedCount: startingXiCount,
    startingXiCount,
    matchSquadCount,
    hasStartingXi: Boolean(lineup.hasStartingXi),
    hasMatchSquad: Boolean(lineup.hasMatchSquad),
    status: getSelectionStatus(startingXiCount, 11, Boolean(lineup.hasStartingXi)),
    startingXiStatus: getSelectionStatus(startingXiCount, 11, Boolean(lineup.hasStartingXi)),
    matchSquadStatus: getSelectionStatus(matchSquadCount, 0, Boolean(lineup.hasMatchSquad)),
    source: lineup.source || "Presentation",
    sourceDate: lineup.startingXiSourceDate || lineup.matchSquadSourceDate || lineup.sourceDate || "",
    sourceMeetingType: normalizeMeetingType(
      lineup.startingXiSourceMeetingType || lineup.matchSquadSourceMeetingType || lineup.sourceMeetingType
    ),
    routes: {
      matchSquad: getSelectionRoute(lineup, match, "match-squad"),
      startingXi: getSelectionRoute(lineup, match, "starting-xi"),
    },
    fixtures: Array.isArray(fixtures) ? fixtures : [],
    history: Array.isArray(history) ? history : [],
  };
}

function getMatchSquadLabel(lineup = {}) {
  if (!lineup.hasMatchSquad) return "Select squad";
  return lineup.matchSquadCount === 1 ? "1 selected" : `${lineup.matchSquadCount} selected`;
}

function getStartingXiLabel(lineup = {}) {
  return lineup.hasStartingXi ? `${lineup.startingXiCount}/11` : "Select lineup";
}

function renderSelectionButton({
  label = "",
  detail = "",
  statusLabel = "",
  status = "missing",
  route = {},
  icon = "",
  createIfMissing = false,
  escapeHtml = defaultEscapeHtml,
} = {}) {
  return `
    <button
      type="button"
      class="dashboard-match-selection-row is-${escapeHtml(status)}"
      data-dashboard-open-match-selection
      data-match-selection-date="${escapeHtml(route.dateValue || "")}"
      data-match-selection-meeting-type="${escapeHtml(route.meetingType || "team")}"
      data-match-selection-target="${escapeHtml(route.target || "")}"
      data-match-selection-create="${createIfMissing ? "true" : "false"}"
    >
      ${icon ? homeIcon(icon) : ""}
      <span class="dashboard-match-selection-copy">
        <strong>${escapeHtml(label)}</strong>
        ${detail ? `<small>${escapeHtml(detail)}</small>` : ""}
      </span>
      <span class="dashboard-match-selection-state">${escapeHtml(statusLabel)}</span>
      ${homeIcon("right")}
    </button>
  `;
}

function fixtureTeams(title, opponent, club) {
  const names = title.split(/\s+(?:[-–—]|vs?\.?)\s+/i);
  if (names.length === 2) return names;
  return club.clubName && opponent ? [club.clubName, opponent] : [];
}

function renderFixtureMark(event, club, escapeHtml) {
  const { title } = splitHomeFixture(cleanText(event.title || event.opponent));
  const teams = fixtureTeams(title, event.opponent, club);
  let opponent = title;
  if (teams.length) {
    const [home, away] = teams;
    opponent = isHomeClub(home, club) ? away : isHomeClub(away, club) ? home : "";
  }
  return renderClubMark(resolveClubMark(opponent, club), escapeHtml, { lazy: true });
}

function renderHistoryItem(item, club, escapeHtml) {
  const actions = [];
  if (item.hasMatchSquad) {
    actions.push(
      renderSelectionButton({
        label: "Match squad",
        detail: item.matchSquadCount === 1 ? "1 player" : `${item.matchSquadCount} players`,
        statusLabel: "Open",
        status: item.matchSquadStatus,
        route: item.routes?.matchSquad,
        escapeHtml,
      })
    );
  }
  if (item.hasStartingXi) {
    actions.push(
      renderSelectionButton({
        label: "Starting XI",
        detail: item.formationLabel || "Lineup",
        statusLabel: `${item.startingXiCount}/11`,
        status: item.startingXiStatus,
        route: item.routes?.startingXi,
        escapeHtml,
      })
    );
  }
  return `
    <section class="dashboard-match-history-item" aria-label="${escapeHtml(item.title || "Previous match")}">
      <header>
        ${renderFixtureMark(item, club, escapeHtml)}
        <strong>${escapeHtml(item.title || "Previous match")}</strong>
        <span>${escapeHtml(item.meta || item.dateLabel || "")}</span>
      </header>
      <div
        class="dashboard-match-history-actions"
        role="group"
        aria-label="${escapeHtml(`${item.title || "Previous match"} selections`)}"
      >${actions.join("")}</div>
    </section>
  `;
}

function renderFixtures(lineup, homeDate, canAccessSchedule, club, escapeHtml) {
  const history = Array.isArray(lineup.history) ? lineup.history : [];
  const fixtures = canAccessSchedule && Array.isArray(lineup.fixtures) ? lineup.fixtures : [];
  const upcoming = fixtures.map((event) => `
    <button type="button" class="dashboard-match-fixture" data-home-match-day="${escapeHtml(event.date)}"
      aria-pressed="${event.date === homeDate}">
      ${renderFixtureMark(event, club, escapeHtml)}
      <span>${escapeHtml(event.title || event.opponent || "Match")}</span>
      <small>${escapeHtml([formatHomeDate(event.date), event.time].filter(Boolean).join(" · "))}</small>
      ${homeIcon("right")}
    </button>
  `).join("");
  return `
    <details class="dashboard-match-history">
      <summary>Fixtures ${homeIcon("down")}</summary>
      <div class="dashboard-match-history-menu">
        ${upcoming ? `<h3>Upcoming matches</h3>${upcoming}` : ""}
        <h3>Previous matches</h3>
        ${history.length
          ? history.map((item) => renderHistoryItem(item, club, escapeHtml)).join("")
          : '<p role="note">Saved squads and lineups will appear here after matchday.</p>'}
      </div>
    </details>
  `;
}

function renderTeam(name, mark, escapeHtml, isTitle = false) {
  return `
    <span class="${isTitle ? "dashboard-match-title" : "dashboard-match-team"}">
      ${renderClubMark(mark, escapeHtml)}
      <strong>${escapeHtml(name)}</strong>
    </span>
  `;
}

function renderFixtureBanner(lineup, club, action, escapeHtml) {
  const { title: fixture, time: scheduledTime, label } = splitHomeFixture(cleanText(lineup.title), lineup.kickOff);
  const kickOff = label || scheduledTime || "TBD";
  const teams = fixtureTeams(fixture, lineup.opponent, club);
  const date = formatHomeDate(lineup.dateValue) || label;
  const time = `
    <span class="dashboard-match-time">
      <small>${escapeHtml(date)}</small>
      <strong>${escapeHtml(kickOff)}</strong>
      <small>Kick-off</small>
    </span>`;
  let banner = `<strong>${escapeHtml(fixture)}</strong>${time}`;
  let colors = "";
  if (teams.length || (club.initials && club.clubName && club.clubName !== "Football Science")) {
    // A standalone title can be an opponent or a tournament. Use only registered tints in CSS.
    const [leftName, rightName] = teams.length ? teams : [club.initials, fixture];
    const left = resolveClubMark(leftName, club);
    const right = resolveClubMark(rightName, club);
    colors = ` style="--match-left:${left.tint.light};--match-right:${right.tint.light};--match-left-dark:${left.tint.dark};--match-right-dark:${right.tint.dark}"`;
    banner = `${renderTeam(leftName, left, escapeHtml)}${time}${renderTeam(rightName, right, escapeHtml, !teams.length)}`;
  }
  return action
    ? `<button type="button" class="dashboard-match-banner" ${action}${colors}>${banner}</button>`
    : `<div class="dashboard-match-banner"${colors}>${banner}</div>`;
}

function renderMatchActions(lineup, escapeHtml) {
  return `
    <nav class="dashboard-match-selection-actions" aria-label="${escapeHtml(`${lineup.title} team selection`)}">
      ${renderSelectionButton({
        label: "Starting XI",
        icon: "pitch",
        detail: lineup.hasStartingXi ? lineup.formationLabel : "",
        statusLabel: getStartingXiLabel(lineup),
        status: lineup.startingXiStatus,
        route: lineup.routes?.startingXi,
        createIfMissing: true,
        escapeHtml,
      })}
      ${renderSelectionButton({
        label: "Match squad",
        icon: "staff",
        statusLabel: getMatchSquadLabel(lineup),
        status: lineup.matchSquadStatus,
        route: lineup.routes?.matchSquad,
        createIfMissing: true,
        escapeHtml,
      })}
    </nav>
  `;
}

function renderEmptyMatch(context) {
  const ended = Boolean(context.season && context.season.endsOn < context.todayValue);
  return `
    <div class="dashboard-match-gateway-empty">
      <strong>${ended ? "This season has ended" : "No upcoming match"}</strong>
      ${!ended && context.canAccessSchedule ? `
        <span>Add the next fixture in Schedule to prepare its squad and Starting XI.</span>
        <button type="button" class="dashboard-match-link" data-open-workspace="schedule">Open schedule ${homeIcon("arrow")}</button>` : ""}
    </div>`;
}

export function renderHomeUpcomingLineupCard(context = {}, escapeHtml = defaultEscapeHtml) {
  const lineup = context.upcomingLineup || selectHomeUpcomingLineup();
  const club = context.homeClub || {};
  const matchMeta = cleanText(lineup.meta || lineup.dateValue);
  const homeDate = context.homeDate || context.todayValue;
  const isMatchDay = lineup.hasMatch && Boolean(homeDate) && lineup.dateValue === homeDate;
  const target = isMatchDay ? "data-dashboard-open-schedule-date" : "data-home-match-day";
  const action = lineup.dateValue && context.canAccessSchedule
    ? `${target}="${escapeHtml(lineup.dateValue)}"` : "";
  return `
    <article class="dashboard-panel dashboard-upcoming-lineup-card" aria-label="Upcoming match selection">
      <header class="dashboard-match-gateway-head">
        <div>
          <p>${isMatchDay ? "Match day" : "Next Match"}</p>
          <h2>${escapeHtml(lineup.hasMatch ? lineup.title : "Team Selection")}${
            lineup.hasMatch && matchMeta
              ? ` <span class="dashboard-match-gateway-date">(${escapeHtml(matchMeta)})</span>`
              : ""
          }</h2>
        </div>
        ${renderFixtures(lineup, homeDate, context.canAccessSchedule, club, escapeHtml)}
      </header>
      ${lineup.hasMatch ? `
        ${renderFixtureBanner(lineup, club, action, escapeHtml)}
        ${renderMatchActions(lineup, escapeHtml)}
        ${action ? `<button type="button" class="dashboard-match-link" ${action}>
          ${homeIcon("flag")} ${isMatchDay ? "View match day schedule" : "Go to match day"} ${homeIcon("arrow")}
        </button>` : ""}
      ` : renderEmptyMatch(context)}
    </article>
  `;
}
