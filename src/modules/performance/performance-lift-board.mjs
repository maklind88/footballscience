import { dateLabel } from "./performance-overview.mjs";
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
  if (session.status !== "published") return session.status === "withdrawn" ? "Withdrawn" : "Draft";
  const done = session.exercises.filter(row => row.done).length;
  return done === session.exercises.length ? "Complete" : done ? "In progress" : "Published";
}

function playerRow(s, player, escape) {
  const sessions = s.data.sessions.filter(row => row.playerId === player.id);
  const session = sessions.find(row => row.day === s.day);
  const title = session && (session.title === "Strength training" ? session.exercises[0].name : session.title);
  const status = sessionLabel(session);
  const count = session?.exercises.length;
  const progress = session?.status === "published"
    ? `${session.exercises.filter(row => row.done).length}/${count} completed` : "—";
  const tags = sessions.map(row => dateLabel(row.day, { weekday: "short" }));
  const week = tags.length ? tags.join(" · ") : "No sessions";
  const query = [player.name, player.position, title, ...(session?.exercises.map(item => item.name) ?? [])].join(" ");
  return `<button type="button" data-lift-action="open" value="${escape(player.id)}" class="pr-lift-line"
    data-query="${escape(normalize(query))}" data-status="${status}" aria-label="Open program for ${escape(player.name)}">
    <span class="pr-lift-person">${portrait(player)}<span><strong>${escape(player.name)}</strong>
      ${player.position ? `<small>${escape(player.position)}</small>` : ""}</span></span>
    <span class="pr-lift-title">${session ? `<strong>${escape(title)}</strong><small>${count} exercise${count === 1 ? "" : "s"}</small>`
      : s.day < s.data.today ? "—" : '<span class="pr-lift-link">Add exercises</span>'}</span>
    <span class="pr-lift-status">${status}</span><span class="pr-lift-progress">${progress}</span>
    <span class="pr-lift-weekdays">${week}</span>
    <span class="pr-lift-link">Open ${icon("arrow")}</span></button>`;
}

export function renderBoard(s, escape) {
  const today = s.data.sessions.filter(row => row.day === s.day);
  const filters = [
    ["", "All players", s.data.players.length],
    ["published", "Published", today.filter(row => row.status === "published").length],
    ["Draft", "Draft", today.filter(row => row.status === "draft").length],
    ["Complete", "Complete", today.filter(row => sessionLabel(row) === "Complete").length],
    ["Withdrawn", "Withdrawn", today.filter(row => row.status === "withdrawn").length],
    ["No program", "No program", s.data.players.length - today.length],
  ];
  return `<div class="pr-lift-board">
    <div class="pr-lift-tools">
      <label>${icon("search")}<input type="search" aria-label="Search player or program" data-lift-search
        placeholder="Search player or program" value="${escape(s.query || "")}"></label>
      <select aria-label="Filter programs" data-lift-filter>${filters.map(([value, label, count]) =>
        `<option value="${value}"${s.filter === value ? " selected" : ""}>${label} (${count})</option>`).join("")}</select>
      <div><button type="button" data-lift-action="library" class="pr-lift-secondary">${icon("book")} Program library</button>
        <button type="button" data-lift-action="exercises" class="pr-lift-secondary">${icon("lift")} Browse exercises</button>
        <button type="button" data-lift-action="create" class="pr-lift-primary">${icon("plus")} Create program</button>
      </div>
    </div>
    ${s.error ? `<p role="alert">${escape(s.error)} <button type="button" data-lift-action="refresh">Refresh Lift</button></p>` : ""}
    ${s.notice ? `<p role="status" tabindex="-1">${escape(s.notice)}</p>` : ""}
    <div class="pr-lift-line pr-lift-columns"><span>Player</span><span>Program · ${dateLabel(s.day)}</span>
      <span>Status</span><span>Progress</span><span>This week</span></div>
    ${s.data.players.map(player => playerRow(s, player, escape)).join("")}
    <p class="pr-lift-none" hidden>${s.data.players.length ? "No players match these filters." : "No players on the active roster."}</p>
  </div>`;
}

export function filterBoard(s) {
  const board = s.host.querySelector(".pr-lift-board");
  if (!board) return;
  const query = normalize(s.query || "");
  let visible = 0;
  for (const row of board.querySelectorAll("button[data-query]")) {
    const { status } = row.dataset;
    const match = s.filter === "published" ? ["Published", "In progress", "Complete"].includes(status)
      : !s.filter || status === s.filter;
    row.hidden = !match || !row.dataset.query.includes(query);
    if (!row.hidden) visible++;
  }
  board.querySelector(".pr-lift-none").hidden = visible > 0;
}
