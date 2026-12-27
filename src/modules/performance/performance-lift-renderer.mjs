import { dateLabel, weekDates } from "./performance-overview.mjs";
import { canEdit, maxExercises } from "./performance-lift-data.mjs";
import { mediaControls } from "./performance-lift-media.mjs";

const done = session => session.exercises.filter(row => row.done).length;
const label = session => {
  if (!session) return "Empty";
  if (session.status !== "published") return session.status === "withdrawn" ? "Withdrawn" : "Draft";
  return done(session) === session.exercises.length ? "Complete" : done(session) ? "In progress" : "Published";
};

function button(key, text, attrs = "") {
  return `<button type="button" data-lift-action="${key}" ${attrs}>${text}</button>`;
}

function weeklyStatus(sessions) {
  const count = sessions.filter(s => s.status === "published").length;
  const drafts = sessions.filter(s => s.status === "draft").length;
  const complete = sessions.filter(s => label(s) === "Complete").length;
  return [
    count ? `${count} published` : "",
    complete ? `${complete} complete` : "",
    drafts ? `${drafts} ${drafts === 1 ? "draft" : "drafts"}` : "",
  ].filter(Boolean).join(" · ") || "No plan";
}

function roster(s, escape) {
  const { players, sessions } = s.data;
  const published = new Set(sessions.filter(session => session.status === "published").map(session => session.playerId));
  const planned = new Set(sessions.filter(session => session.status !== "withdrawn").map(session => session.playerId));
  const rows = players.map(p => ({
    id: escape(p.id), name: escape(p.name), selected: s.playerId === p.id,
    status: weeklyStatus(sessions.filter(session => session.playerId === p.id)),
  }));
  return `<aside class="pr-lift-roster" aria-label="Weekly coverage">
    <h3>Squad <small>${players.length}</small></h3>
    <div class="pr-lift-coverage"><span>${published.size} published</span>
      <span>${planned.size - published.size} draft only</span>
      <span>${players.length - planned.size} unplanned</span></div>
    <div data-lift-roster>${rows.map(({ id, name, selected, status }) => button("player",
      `<strong>${name}</strong><small>${status}</small>`, `value="${id}" aria-pressed="${selected}"`)).join("")}</div>
    <select aria-label="Select player" data-lift-player>${rows.map(({ id, name, selected, status }) =>
      `<option value="${id}"${selected ? " selected" : ""}>${name} · ${status}</option>`).join("")}</select>
  </aside>`;
}

function calendar(s, escape, days) {
  const sessions = s.data.sessions.filter(session => session.playerId === s.playerId);
  const scheduled = days.some(day => s.teamDays.has(day));
  const marker = `<span class="pr-team-lift"><svg width="14" height="14" viewBox="0 0 24 24"
    aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <path d="M2 12h2m4 0h8m4 0h2M4 7v10M8 4v16M16 4v16M20 7v10"/></svg>Lift</span>`;
  return `<div class="pr-lift-week" role="group" aria-label="Lift dates">
    ${days.map(day => {
      const session = sessions.find(item => item.day === day);
      const status = label(session);
      const source = s.teamDays.get(day);
      const title = [dateLabel(day), source, session ? status : "No individual session", session?.title].filter(Boolean).join(" · ");
      return `<button type="button" data-pr-action="day" data-pr-value="${day}" data-pr-focus="lift-${day}"
        aria-pressed="${day === s.day}" title="${escape(title)}" aria-label="${escape(title)}"
        data-status="${status}"${day === s.data.today ? ' aria-current="date"' : ""}>
        ${dateLabel(day, { weekday: "short" })}<strong>${dateLabel(day, { day: "numeric" })}</strong>
        ${scheduled ? source ? marker : '<span class="pr-team-lift"></span>' : ""}
        <small>${session ? status : "–"}</small></button>`;
    }).join("")}
  </div>`;
}

function field(key, label, value, limit, focus, attrs = "") {
  const params = `data-lift-field="${key}" data-pr-focus="lift-${focus}-${key}" maxlength="${limit}" ${attrs}`;
  return `<label class="pr-lift-${key}">${label}${key === "note"
    ? `<textarea rows="1" ${params}>${value}</textarea>`
    : `<input ${params} value="${value}">`}</label>`;
}

const required = 'required pattern=".*\\S.*"';

function exercise(row, index, count, escape) {
  const n = index + 1;
  const action = (key, text, aria, disabled) => button(key, text, `aria-label="${aria}" title="${aria}"${disabled ? " disabled" : ""}`);
  return `<fieldset data-lift-row="${index}">
    <legend class="pr-visually-hidden">Exercise ${n}</legend>
    ${field("name", "Exercise", escape(row.name), 100, n, required)}
    ${field("sets", "Sets", escape(String(row.sets)), 2, n, 'type="number" required min="1" max="99" step="1" inputmode="numeric"')}
    ${field("reps", "Reps", escape(row.reps), 40, n, required)}
    ${field("load", "Load", escape(row.load), 40, n, 'placeholder="Optional"')}
    ${field("rest", "Rest", escape(row.rest), 40, n, 'placeholder="Optional"')}
    ${field("note", "Coaching cue", escape(row.note), 500, n, 'placeholder="Optional"')}
    <div class="pr-lift-order-actions">
      ${action("up", "↑", `Move exercise ${n} up`, index === 0)}
      ${action("down", "↓", `Move exercise ${n} down`, n === count)}
      ${action("remove", "×", `Remove exercise ${n}`, count === 1)}
    </div>
    ${mediaControls(row, index, escape, true)}
  </fieldset>`;
}

function editSession(s, escape) {
  const { title, note, exercises } = s.editor;
  return `<form class="pr-lift-editor" aria-label="Lift session" autocomplete="off">
    <div class="pr-lift-session">
      ${field("title", "Session title", escape(title), 100, "session", required)}
      ${field("note", "Note for player", escape(note), 500, "session", 'placeholder="Optional"')}
    </div>
    <div class="pr-lift-list">${exercises.map((row, index) => exercise(row, index, exercises.length, escape)).join("")}</div>
    ${button("add", "+ Add exercise", exercises.length === maxExercises ? "disabled" : "")}
    <footer>
      <p>Only ${escape(s.player.name)} will see this session in FS Player after publication.</p>
      <div class="pr-lift-buttons">
        ${button("draft", "Save draft", 'class="pr-lift-secondary"')}
        ${button("publish", "Publish to FS Player", 'class="pr-lift-primary"')}
      </div>
    </footer>
  </form>`;
}

function readSession(s, escape) {
  const { saved } = s;
  if (!saved) return '<p class="pr-lift-empty">No individual session for this date.</p>';
  const published = saved.status === "published";
  const past = s.day < s.data.today;
  const progress = done(saved);
  return `<article class="pr-lift-summary">
    <header><h3>${escape(saved.title)}</h3><span>${progress} of ${saved.exercises.length} exercises complete</span></header>
    ${saved.note ? `<p>${escape(saved.note)}</p>` : ""}
    <ol>${saved.exercises.map((item, index) => `<li>
      <div><strong>${escape(item.name)}</strong>
        <p>${item.sets} × ${escape(item.reps)}${item.load ? " · Load " + escape(item.load) : ""}${item.rest ? " · Rest " + escape(item.rest) : ""}</p>
        ${item.note ? `<small>${escape(item.note)}</small>` : ""}
        ${mediaControls(item, index, escape)}
      </div>
      <span class="${item.done ? "pr-tone-full" : ""}">${item.done ? "✓ Done" : "Pending"}</span>
    </li>`).join("")}</ol>
    <footer>
      <p>${past ? "Past sessions are read-only." : progress ? "Player progress locks this session." : "Withdraw this session to edit it."}</p>
      ${published && !past ? button("withdraw", "Withdraw from FS Player", 'class="pr-lift-secondary"') : ""}
    </footer>
  </article>`;
}

function copySession(s, escape) {
  if (!s.saved) return "";
  return `<div data-lift-copy${s.dirty ? " hidden" : ""}>
    ${button("toggle-copy", s.copyOpen ? "Cancel copy" : "Copy session", `aria-expanded="${s.copyOpen}"`)}
    ${s.copyOpen ? `<form class="pr-lift-copy" aria-label="Copy session">
      <label>Copy to player<select data-lift-copy-player>${s.data.players.map(p =>
        `<option value="${escape(p.id)}"${p.id === s.copyPlayer ? " selected" : ""}>${escape(p.name)}</option>`).join("")}</select></label>
      <label>Copy to date<input type="date" data-lift-copy-day required min="${s.data.today}" value="${escape(s.copyDay)}"></label>
      ${button("copy", "Create unsaved copy", 'class="pr-lift-secondary"')}
      <p>Choose an empty day. The copy includes notes and starts with no player progress.</p>
    </form>` : ""}
  </div>`;
}

function session(s, escape, days) {
  const uploading = s.editor?.exercises.some(row => row.file && !row.media);
  const progress = uploading ? "Uploading media…" : "Working…";
  const status = s.saved ? label(s.saved) : canEdit(s) ? "New session" : "No session";
  return `<div class="pr-lift-plan">
    <h3>${escape(s.player.name)}</h3>
    ${calendar(s, escape, days)}
    <div class="pr-lift-date"><strong>${dateLabel(s.day, { weekday: "long", day: "numeric", month: "long" })}</strong>
      ${s.teamDays.has(s.day) ? `<span class="pr-lift-source">${escape(s.teamDays.get(s.day))}</span>` : ""}
      <span>${status}</span><span data-lift-dirty${s.dirty ? "" : " hidden"}>Unsaved changes</span></div>
    ${copySession(s, escape)}
    ${s.error ? `<p tabindex="-1" role="alert">${escape(s.error)}</p>` : ""}
    <p role="status" tabindex="-1">${s.busy ? progress : escape(s.notice)}</p>
    ${canEdit(s) ? editSession(s, escape) : readSession(s, escape)}
  </div>`;
}

export function renderLift(s, escape) {
  const days = weekDates(s.day);
  const date = day => dateLabel(day, { day: "numeric", month: "short" });
  const range = `${date(days[0])} – ${date(days[6])} ${days[6].slice(0, 4)}`;
  return `<header class="pr-lift-head">
    <div><h2>Lift</h2><span>Individual strength training</span></div>
    <div><strong>${range}</strong>${button("refresh", "Refresh", 'aria-label="Refresh Lift"')}</div>
  </header>
  ${s.player ? `<div class="pr-lift-body">${roster(s, escape)}${session(s, escape, days)}</div>`
    : `<p class="pr-lift-empty" tabindex="-1" role="${s.error ? "alert" : "status"}">${s.busy ? "Loading Lift…" :
      escape(s.error || "No players on the active roster.")}</p>`}`;
}
