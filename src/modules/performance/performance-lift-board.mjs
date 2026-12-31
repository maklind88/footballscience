import { renderPlayerProfileAvatar } from "../squad/player-profile-ui-helpers.mjs";

const icons = {
  book: '<path d="M12 6C9 4 5 4 2 5v14c3-1 7-1 10 1 3-2 7-2 10-1V5c-3-1-7-1-10 1v14"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  lift: '<g transform="rotate(45 12 12)"><path d="M2 12h2m4 0h8m4 0h2M4 7v10M20 7v10"/><rect x="5" y="4" width="3" height="16" rx="1"/><rect x="16" y="4" width="3" height="16" rx="1"/></g>',
  arrow: '<path d="m9 5 7 7-7 7"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M3 14v6h18v-6"/>',
};
export const icon = key => `<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true" fill="none"
  stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[key]}</svg>`;
export const normalize = value => value.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

export function portrait(player) {
  const avatar = renderPlayerProfileAvatar(player.portrait || { name: player.name }, "pr-lift-avatar");
  return `<span class="pr-lift-portrait" aria-hidden="true">${avatar}</span>`;
}

export function sessionLabel(session) {
  if (!session) return "No program";
  if (session.status === "archived") return "Archived";
  if (session.status !== "published") return session.status === "withdrawn" ? "Withdrawn" : "Draft";
  const done = session.exercises.filter(row => row.done).length;
  return done === session.exercises.length ? "Complete" : done ? "In progress" : "Published";
}

// A player appears once. Show today's session or the next one, then the most
// recent session. Archived and withdrawn sessions come after active programs.
function groups(s) {
  const { players, sessions, today } = s.data;
  const byPlayer = new Map(players.map(p => [p.id, []]));
  for (const row of sessions.concat(s.nextWeek.sessions)) byPlayer.get(row.playerId)?.push(row);
  const priority = row => (["withdrawn", "archived"].includes(row.status) ? 2 : 0) + Number(row.day < today);
  return players.map(player => {
    const rows = byPlayer.get(player.id);
    rows.sort((a, b) => priority(a) - priority(b) ||
      (a.day < today ? b.day.localeCompare(a.day) : a.day.localeCompare(b.day)));
    return { player, rows };
  });
}

function matches(row, filter) {
  return !filter || (filter === "published" ? row.status === "published" : sessionLabel(row) === filter);
}

function playerRow({ player, rows }, filter, query, escape) {
  const session = rows.find(row => matches(row, filter) &&
    normalize([player.name, player.position, row.title, ...row.exercises.map(ex => ex.name)].join(" ")).includes(query));
  if (!session && (rows.length || (filter && filter !== "No program") ||
    !normalize([player.name, player.position].join(" ")).includes(query))) return "";
  const title = session && (session.title === "Strength training" ? session.exercises[0].name : session.title);
  const status = sessionLabel(session);
  const count = session?.exercises.length;
  const progress = ["published", "archived"].includes(session?.status)
    ? `${session.exercises.filter(row => row.done).length}/${count} completed` : "—";
  const total = rows.filter(row => !["withdrawn", "archived"].includes(row.status)).length;
  return `<button type="button" data-lift-action="open" value="${escape(player.id)}" class="pr-lift-line"
    data-session-day="${session?.day || ""}" data-status="${status}" aria-label="Open program for ${escape(player.name)}">
    <span class="pr-lift-person">${portrait(player)}<span><strong>${escape(player.name)}</strong>
      ${player.position ? `<small>${escape(player.position)}</small>` : ""}</span></span>
    <span class="pr-lift-title">${session ? `<strong>${escape(title)}</strong><small>${count} exercise${count === 1 ? "" : "s"}</small>`
      : "No program"}</span>
    ${session ? `<span class="pr-lift-status">${status}</span><span class="pr-lift-progress">${progress}</span>
      <span class="pr-lift-count">${total ? total + (total === 1 ? " session" : " sessions") : "—"}</span>` : ""}
    <span class="pr-lift-link">${session ? "Open" : "Add exercises"} ${icon("arrow")}</span></button>`;
}

function results(s, players, escape) {
  const query = normalize(s.query || "");
  return players.map(group => playerRow(group, s.filter, query, escape)).join("") ||
    `<p class="pr-lift-none">${players.length ? "No players match these filters." : "No players on the active roster."}</p>`;
}

export function renderBoard(s, escape) {
  const players = groups(s);
  const filters = [["", "All players"], ["published", "Published"], ["Draft", "Draft"],
    ["Complete", "Complete"], ["Archived", "Archived"], ["Withdrawn", "Withdrawn"], ["No program", "No program"]];
  const count = filter => players.filter(({ rows }) =>
    !filter || (filter === "No program" ? !rows.length : rows.some(row => matches(row, filter)))).length;
  return `<div class="pr-lift-board">
    <div class="pr-lift-tools">
      <label>${icon("search")}<input type="search" aria-label="Search player or program" data-lift-search
        placeholder="Search player or program" value="${escape(s.query || "")}"></label>
      <select aria-label="Filter programs" data-lift-filter>${filters.map(([value, label]) =>
        `<option value="${value}"${s.filter === value ? " selected" : ""}>${label} (${count(value)})</option>`).join("")}</select>
      <div><button type="button" data-lift-action="library" class="pr-lift-secondary">${icon("book")} Program library</button>
        <button type="button" data-lift-action="exercises" class="pr-lift-secondary">${icon("lift")} Browse exercises</button>
        <button type="button" data-lift-action="create" class="pr-lift-primary">${icon("plus")} Create program</button>
      </div>
    </div>
    ${s.error ? `<p role="alert">${escape(s.error)} <button type="button" data-lift-action="refresh">Refresh Lift</button></p>` : ""}
    ${s.notice ? `<p role="status" tabindex="-1">${escape(s.notice)}</p>` : ""}
    <div class="pr-lift-line pr-lift-columns"><span>Player</span><span>Program</span>
      <span>Status</span><span>Progress</span><span>This week &amp; next</span></div>
    <div data-lift-results>${results(s, players, escape)}</div>
  </div>`;
}

export function filterBoard(s, escape) {
  const list = s.host.querySelector("[data-lift-results]");
  if (list) list.innerHTML = results(s, groups(s), escape);
}
