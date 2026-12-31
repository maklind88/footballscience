import { renderBoard, portrait, sessionLabel as label, icon } from "./performance-lift-board.mjs";
import { dateLabel, weekDates } from "./performance-overview.mjs";
import { canEdit, maxExercises } from "./performance-lift-data.mjs";
import { mediaControls } from "./performance-lift-media.mjs";

const done = session => session.exercises.filter(row => row.done).length;

function button(key, text, attrs = "") {
  return `<button type="button" data-lift-action="${key}" ${attrs}>${text}</button>`;
}

function weeklyStatus(sessions) {
  const count = sessions.filter(s => s.status === "published").length;
  const archived = sessions.filter(s => s.status === "archived").length;
  const drafts = sessions.filter(s => s.status === "draft").length;
  const complete = sessions.filter(s => label(s) === "Complete").length;
  return [
    count ? `${count} published` : "",
    archived ? `${archived} archived` : "",
    complete ? `${complete} complete` : "",
    drafts ? `${drafts} ${drafts === 1 ? "draft" : "drafts"}` : "",
  ].filter(Boolean).join(" · ") || "No plan";
}


function roster(s, escape) {
  const { players, sessions } = s.data;
  const rows = players.map(p => ({
    id: escape(p.id), name: escape(p.name), avatar: portrait(p), selected: s.playerId === p.id,
    status: weeklyStatus(sessions.filter(session => session.playerId === p.id)),
  }));
  return `<aside class="pr-lift-roster" aria-label="Players">
    <div data-lift-roster>${rows.map(({ id, name, avatar, selected, status }) => button("player",
      `${avatar}<strong>${name}</strong><small>${status}</small>`, `value="${id}" aria-pressed="${selected}"`)).join("")}</div>
    ${rows.find(row => row.selected).avatar}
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
  const { exercises } = s.editor;
  return `<form class="pr-lift-editor" aria-label="Lift session" autocomplete="off">
    <div class="pr-lift-list">${exercises.map((row, index) => exercise(row, index, exercises.length, escape)).join("")}</div>
    <header>${button("add", "+ Add exercise", exercises.length === maxExercises ? "disabled" : "")}
      ${button("exercises", icon("lift") + " Browse exercises")}</header>
    ${s.screen === "builder" ? `<footer><p>Shared with Performance staff. Assign to players separately.</p>
      ${button("save-program", "Save program", 'class="pr-lift-primary"')}</footer>` : `
    <footer class="pr-lift-buttons">
      ${button("draft", "Save draft", 'class="pr-lift-secondary"')}
      ${button("publish", "Publish to FS Player", 'class="pr-lift-primary"')}
    </footer>`}
  </form>`;
}

function readSession(s, escape) {
  const { saved } = s;
  if (!saved) return '<p class="pr-lift-empty">No individual session for this date.</p>';
  const published = saved.status === "published";
  const archived = saved.status === "archived";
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
      <p>${archived ? "The player can view the session summary in Archive." : past ? "Past sessions are read-only." :
        progress ? "Player progress locks this session." : "Withdraw this session to edit it."}</p>
      ${published ? button("archive", "Archive session", 'class="pr-lift-secondary"') : ""}
      ${archived || (published && !past) ? button("withdraw", "Withdraw from FS Player", 'class="pr-lift-secondary"') : ""}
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
      <p>Choose an empty day. Only exercises, coaching cues and media are copied.</p>
    </form>` : ""}
  </div>`;
}

function loadError(message, escape) {
  return `<p tabindex="-1" role="alert">${escape(message)} ${button("refresh", "Refresh Lift")}</p>`;
}

function session(s, escape, days) {
  const uploading = s.editor?.exercises.some(row => row.file && !row.media);
  const progress = uploading ? "Uploading media…" : "Working…";
  const status = s.saved ? label(s.saved) : canEdit(s) ? "New session" : "No session";
  return `<div class="pr-lift-plan">
    <header><h3>${escape(s.player.name)}</h3>${canEdit(s)
      ? button("library", icon("book") + " Load program", 'class="pr-lift-secondary"')
      : ""}</header>
    ${calendar(s, escape, days)}
    <div class="pr-lift-date"><strong>${dateLabel(s.day, { weekday: "long", day: "numeric", month: "long" })}</strong>
      ${s.teamDays.has(s.day) ? `<span class="pr-lift-source">${escape(s.teamDays.get(s.day))}</span>` : ""}
      <span>${status}</span><span data-lift-dirty${s.dirty ? "" : " hidden"}>Unsaved changes</span></div>
    ${copySession(s, escape)}
    ${s.editor.title ? `<p class="pr-lift-loaded">${escape(s.editor.title)}</p>` : ""}
    ${s.error ? loadError(s.error, escape) : ""}
    <p role="status" tabindex="-1">${s.busy ? progress : escape(s.notice)}</p>
    ${canEdit(s) ? editSession(s, escape) : readSession(s, escape)}
  </div>`;
}

export function renderLift(s, escape) {
  if (s.data && s.screen === "board") return renderBoard(s, escape);
  const back = button("board", "‹ All players");
  if (s.data && s.screen === "builder") {
    return `<div class="pr-lift-plan pr-lift-builder">
      <header>${back}${button("library", icon("book") + " Load program", 'class="pr-lift-secondary"')}</header>
      <div class="pr-lift-program-name">
        <label>Program name<input data-program-name required maxlength="100" placeholder="Name your strength program" value="${escape(s.editor.title)}"></label>
        ${button("csv", icon("upload") + " Upload CSV", 'class="pr-lift-secondary"')}
      </div>
      <span data-lift-dirty${s.dirty ? "" : " hidden"}>Unsaved changes</span>
      ${s.error ? `<p role="alert" tabindex="-1">${escape(s.error)}</p>` : ""}
      <p role="status" tabindex="-1">${s.busy ? "Saving program…" : escape(s.notice)}</p>
      ${editSession(s, escape)}</div>`;
  }
  if (s.player) {
    return `<div class="pr-lift-back">${back}</div><div class="pr-lift-body">${roster(s, escape)}${session(s, escape, weekDates(s.day))}</div>`;
  }
  if (s.error) return loadError(s.error, escape);
  return `<p class="pr-lift-empty" tabindex="-1" role="status">${s.busy ? "Loading Lift…" : "No players on the active roster."}</p>`;
}
