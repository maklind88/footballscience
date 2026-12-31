import { getTopIconSvg } from "../../../top-icons.js";
import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";
import { escapeHtml as esc } from "../../core/runtime-ui-helpers.mjs";
import { icons } from "./icons.mjs";

const states = { assigned: "Assigned", live: "Live", sent: "For review", done: "Completed", cancelled: "Cancelled" };
const button = (type, text, style = "", icon = "", extra = "") =>
  `<button type="button" data-do="${type}" class="${style}" ${extra}>${icons[icon] || ""}${text}</button>`;
const privateTest = item => item.coach.id === item.analyst.id;
const calendar = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const when = item => esc([calendar.format(new Date(item.date)), item.time].filter(Boolean).join(" · "));
const result = item => item.events.filter(e => e.yes).length;
const badge = item => `<span class="sk-state" data-state="${item.state}">${states[item.state]}</span>`;

export function sectionOf(item) {
  if (["done", "cancelled"].includes(item.state)) return "history";
  return privateTest(item) ? "practice" : "assignments";
}

export function shell() {
  return `<header class="workspace-top-card">
    ${renderWorkspaceTopCardIdentity({ title: "Skunk Room" })}
    <nav class="sk-tabs workspace-top-card__actions" aria-label="Skunk Room sections"></nav>
  </header>
  <section class="sk-app">
    <div class="sk-panel" aria-busy="true">Loading assignments…</div><div role="alert" hidden></div>
  </section>`;
}

export function tabs(vm) {
  const tab = (id, title, icon) => `<button type="button" data-do="tab" data-tab="${id}"
    ${vm.tab === id ? 'aria-current="page"' : ""}>${icon}<span>${title}</span></button>`;
  return tab("assignments", "Assignments", icons["clipboard-list"]) +
    tab("history", "History", icons["book-open"]) +
    (vm.canAssign ? tab("practice", "Practice", getTopIconSvg("skunks")) : "");
}

function field(label, name, size, value, example, required = false) {
  return `<label>${label}<textarea name="${name}" maxlength="${size}" rows="2" placeholder="${esc(example)}"
    ${required ? "required" : ""}>${esc(value ?? "")}</textarea></label>`;
}

function dateFields(draft, blocks) {
  return `<div class="sk-split">
    <label>Date<input name="date" type="date" required value="${esc(draft.date)}"></label>
    <label>Start time<input name="time" type="time" value="${esc(draft.time ?? "")}"></label></div>
    ${blocks.length ? `<label>Planned exercise<select name="block">
      <option value="">Other exercise</option>
      ${blocks.map((b,i) => `<option value="${i}" ${draft.block === String(i) ? "selected" : ""}>${esc([b.time,b.title].filter(Boolean).join(" · "))}</option>`).join("")}
      </select></label>` : ""}
    <label ${draft.block ? "hidden" : ""}>Exercise<input name="exercise" required maxlength="120" value="${esc(draft.exercise ?? "")}" placeholder="Build With GK"></label>`;
}

function editor(vm, item) {
  const { draft, staff, blocks } = vm;
  const follow = vm.mode === "follow";
  const practice = vm.tab === "practice" || vm.privateOnly;
  const options = staff.map(p => `<option value="${esc(p.id)}" ${p.id === draft.analystId ? "selected" : ""}>${esc(p.name)} · ${p.role === "analyst" ? "Analyst" : "Coach"}</option>`);
  const recipient = follow ? `<p>Assigned to <strong>${esc(item.analyst.name)}</strong></p>` :
    practice ? `<input type="hidden" name="analystId" value="${esc(vm.actorId)}"><p class="sk-sub">Private · Only you</p>` :
    `<label>Assign to<select name="analystId" required>
      <option value="">${staff.length ? "Select a staff member" : "No eligible staff available"}</option>${options.join("")}
    </select></label>`;
  return `<form data-task="${vm.mode}">
    <div class="sk-bar"><h2>${follow ? "Follow-up assignment" : vm.tab === "practice" ? "Private practice" : "New assignment"}</h2></div>
    <div class="sk-columns">
      <section class="sk-block">
        <h3>${icons["calendar-days"]}Training session</h3>
        ${dateFields(draft, blocks)}
        ${recipient}
      </section>
      <section class="sk-block">
        <h3>${icons["notebook-pen"]}Observation</h3>
        ${field("What do you want to find out?", "question", 240, draft.question, "Can we play through the first press using our No. 6?", true)}
        ${field("What counts as a yes? (optional)", "criterion", 300, draft.criterion, "Our No. 6 receives the ball beyond the first line of pressure.")}
      </section>
    </div>
    <div class="sk-footer">
      ${item ? button("back", "Cancel") : ""}
      <button class="sk-primary" type="submit" ${!follow && !practice && !staff.length ? "disabled" : ""}>
        ${follow ? "Send follow-up" : practice ? "Start private practice" : "Send assignment"}${icons["chevron-right"]}
      </button>
    </div></form>`;
}

function history(vm) {
  const items = vm.items.filter(x => sectionOf(x) === "history");
  return `<div class="sk-bar"><h2>History</h2></div>${items.length ? `
    <div class="sk-row sk-legend" aria-hidden="true"><span>Exercise / Date</span><span>Analyst</span><span>Yes / Total</span><span>Status</span></div>
    ${items.map(x => `<button type="button" class="sk-row" data-do="open" data-id="${esc(x.id)}">
      <span><strong>${esc(x.exercise)}</strong><small>${when(x)}</small></span>
      <span>${privateTest(x) ? "Private practice" : esc(x.analyst.name)}</span>
      <span>${result(x)} / ${x.events.length}</span>${badge(x)}${icons["chevron-right"]}
    </button>`).join("")}` : '<p class="sk-block sk-sub">No completed assignments yet.</p>'}`;
}

function score(item) {
  const yes = result(item);
  const total = item.events.length;
  return `<div class="sk-score" aria-live="polite"><strong>${yes} of ${total}</strong> Yes
    ${total ? `<span>No: ${total-yes}</span>` : ""}
    <div class="sk-sequence" aria-hidden="true">${item.events.slice(-24).map(e =>
      `<i class="${e.yes ? "sk-yes" : ""} ${e.marked ? "sk-mark" : ""}"></i>`).join("")}</div></div>`;
}

function clock(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds % 60)]
    .map(n => String(n).padStart(2, "0")).join(":");
}
function evidence(item, review) {
  const marks = item.events.map((e, i) => ({...e, n: i+1})).filter(e => e.marked);
  return `${item.playlist ? `<a class="sk-link" href="/?workspace=analysis-room&amp;playlist=${encodeURIComponent(item.playlist)}">${icons.play}Open playlist in FS Player</a>` : ""}
    ${marks.length ? `<details class="sk-marks"><summary>${marks.length} ${marks.length === 1 ? "marker" : "markers"} from start</summary>
      <ol>${marks.map(e => {
        const delta = Math.max(0, Math.round((e.at-item.started)/1000));
        return `<li>Attempt ${e.n} · ${e.yes ? "Yes" : "No"} <time>${clock(delta)}</time>
          ${review ? button("seek","Play", "", "play", 'data-at="'+delta+'" hidden') : ""}</li>`;
      }).join("")}</ol>
      ${review ? `<label>Open local video<input type="file" accept="video/*" name="video"></label>
        <div data-review hidden><label>Video time at assignment start<input name="offset" type="text" value="00:00:00"></label>
        <video controls playsinline></video></div>` : ""}
    </details>` : ""}`;
}

function report(item, review) {
  return `${score(item)}
    <div class="sk-note"><b>${esc(item.analyst.name)} · Feedback</b><p>${esc(item.summary)}</p></div>
    ${evidence(item, review)}`;
}

function live(item, analyst, draft) {
  const last = item.events.at(-1);
  const blocked = last ? "" : "disabled";
  return `${score(item)}${analyst ? `
    <div class="sk-tally">${button("yes","Yes","sk-yes","circle-check")}${button("no","No","","x")}</div>
    <div class="sk-actions">${button("mark",last?.marked ? "Remove marker" : "Mark latest","","",blocked + ' aria-pressed="'+!!last?.marked+'"')}
      ${button("undo","Undo","","undo-2",blocked)}</div>` : ""}
    ${item.note ? `<div class="sk-note"><b>Next break</b><p>${esc(item.note)}</p></div>` : ""}
    ${evidence(item, false)}
    ${analyst ? `<details><summary>${item.note ? "Edit note" : "Note for the next break"}</summary>
      <form data-task="note">${field("Note", "note", 400, draft.note ?? item.note, "What did you notice?", true)}
      <button type="submit">Share with ${esc(item.coach.name)}</button></form></details>
      ${button("finish","Finish and review","sk-primary","",blocked)}` : ""}`;
}

function stage(vm, item, analyst) {
  if (vm.mode === "finish") return `<form data-task="send">${score(item)}
    ${field("Your feedback", "summary", 600, vm.draft.summary, "What did you see? What should we try next?", true)}
    <label>FS Player playlist (optional)<input name="playlist" type="url" maxlength="1024" value="${esc(vm.draft.playlist ?? "")}" placeholder="https://footballscience.xyz/…"></label>
    <div class="sk-actions">${button("back","Back")}<button type="submit" class="sk-primary">Send feedback</button></div></form>`;
  if (item.state === "assigned") return analyst ? button("accept","Accept assignment","sk-primary") :
    '<p class="sk-sub">Waiting for the analyst to accept.</p>';
  if (item.state === "live") return live(item, analyst, vm.draft);
  if (item.state === "cancelled") return '<p class="sk-sub">This assignment was cancelled.</p>';
  return `${report(item, true)}${!analyst && item.state === "sent" ? `<div class="sk-actions">
    ${button("close","Complete","sk-primary","circle-check")}${button("follow","Follow up")}</div>` : ""}`;
}

function brief(vm, item) {
  const test = privateTest(item);
  const analyst = test ? vm.asAnalyst : item.analyst.id === vm.actorId;
  const historic = vm.tab === "history";
  const active = vm.items.filter(x => sectionOf(x) === vm.tab);
  const picker = !historic && active.length > 1 && vm.mode === "show" ? `<select name="pick" aria-label="Select assignment">
    ${active.map(x => `<option value="${esc(x.id)}" ${x.id === item.id ? "selected" : ""}>${when(x)} · ${esc(x.exercise)} · ${states[x.state]} · ${esc(x.question)}</option>`).join("")}</select>` : "";
  return `<div class="sk-bar${item.state === "live" && analyst ? " sk-counting" : ""}">
      ${historic ? button("tab","History","sk-quiet","arrow-left",'data-tab="history"') : `<h2>${test ? "Private practice" : "Assignments"}</h2>`}
      ${vm.canAssign && !test && !historic && vm.mode === "show" ? button("new", "New assignment", "sk-primary","plus") : ""}
    </div>
    ${picker ? `<div class="sk-picker">${picker}</div>` : ""}
    <div class="sk-columns">
      <section class="sk-block">
        <div class="sk-meta">${badge(item)} ${when(item)}</div>
        <strong class="sk-exercise">${esc(item.exercise)}</strong>
        <h2>${esc(item.question)}</h2>
        ${test ? "" :
          `<p class="sk-sub">${analyst ? "From " + esc(item.coach.name) : "Assigned to " + esc(item.analyst.name)}</p>`}
        ${item.criterion && item.state === "assigned" ? `<div class="sk-note"><b>What counts as a yes</b><p>${esc(item.criterion)}</p></div>` : ""}
        ${item.criterion && item.state === "live" ? `<details class="sk-rule"><summary>What counts as a yes</summary><p>${esc(item.criterion)}</p></details>` : ""}
        ${!analyst && (test || !vm.privateOnly) && ["assigned","live"].includes(item.state) ? button("cancel","Cancel assignment","sk-quiet") : ""}
      </section>
      <section class="sk-block">
        ${test && vm.mode === "show" && !historic ? `<div class="sk-test" role="group" aria-label="Practice role">
          ${button("coach","Head coach","","",'aria-pressed="'+!analyst+'"')}
          ${button("analyst","Analyst","","",'aria-pressed="'+analyst+'"')}</div>` : ""}
        ${vm.privateOnly && !test && !historic
          ? (item.state === "sent" ? report(item, true) : score(item))
          : stage(vm, item, analyst)}
      </section>
    </div>
    ${item.previous.slice().reverse().map(round => `<details class="sk-round"><summary>Previous round · ${when(round)}</summary>
      <p>${esc(round.question)}</p>${report({ ...round, analyst: item.analyst }, false)}</details>`).join("")}`;
}

export function view(vm) {
  const item = vm.items.find(x => x.id === vm.id);
  if (["create","follow"].includes(vm.mode)) return editor(vm, item);
  if (item) return brief(vm, item);
  if (vm.tab === "history") return history(vm);
  return `<div class="sk-bar"><h2>Assignments</h2>${vm.canAssign ? button("new","New assignment","sk-primary","plus") : ""}</div>
    <p class="sk-block sk-sub">No active assignments.</p>`;
}
