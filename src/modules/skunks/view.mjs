import { getTopIconSvg } from "../../../top-icons.js";
import { icons } from "./icons.mjs";

const esc = value => String(value ?? "").replace(/[&<>"']/g, s => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
})[s]);
const stateText = { assigned: "Skickat", live: "Live", sent: "Återkoppling", done: "Klart", cancelled: "Avbrutet" };
const btn = (type, text, style = "", icon = "", extra = "") =>
  `<button type="button" data-do="${type}" class="${style}" ${extra}>${icons[icon] || ""}${text}</button>`;
const when = item => esc([item.date, item.time].filter(Boolean).join(" · "));
const privateTest = item => item.coach.id === item.analyst.id;
export function clock(seconds) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, Math.floor(seconds % 60)]
    .map(n => String(n).padStart(2, "0")).join(":");
}
function field(title, name, size, value, example, required = false) {
  return `<label>${title}<textarea name="${name}" maxlength="${size}" rows="2" placeholder="${esc(example)}"
    ${required ? "required" : ""}>${esc(value)}</textarea></label>`;
}
function dateFields(draft, blocks) {
  return `<div class="sk-split">
    <label>Datum<input name="date" type="date" required value="${esc(draft.date)}"></label>
    <label>Starttid<input name="time" type="time" value="${esc(draft.time)}"></label></div>
    ${blocks.length ? `<label>Från träningsplanen<select name="block">
      <option value="">Egen övning</option>
      ${blocks.map((b,i) => `<option value="${i}" ${draft.block === String(i) ? "selected" : ""}>${esc([b.time,b.title].filter(Boolean).join(" · "))}</option>`).join("")}
      </select></label>` : ""}
    <label ${draft.block ? "hidden" : ""}>Övning<input name="exercise" required maxlength="120" value="${esc(draft.exercise)}" placeholder="Build With GK"></label>`;
}
function editor(vm, item) {
  const { draft, staff, blocks, mode, actorId } = vm;
  const follow = mode === "follow";
  const options = staff.map(p => `<option value="${esc(p.id)}" ${p.id === draft.analystId ? "selected" : ""}>${esc(p.name)} · ${p.role === "analyst" ? "Analytiker" : "Tränare"}</option>`);
  return `<form data-task="${mode}">
    <h2>${follow ? "Följ upp med " + esc(item.analyst.name) : "Nytt uppdrag"}</h2>
    ${dateFields(draft, blocks)}
    ${field("Vad vill du veta?", "question", 240, draft.question, "Spelar vi förbi första pressen via sexan?", true)}
    ${field("När räknas det som ja? (valfritt)", "criterion", 300, draft.criterion, "Vid varje uppspel: ja om vi når sexan bakom första pressen.")}
    ${follow ? "" : `<label>Ansvarig<select name="analystId" required>
      <option value="">Välj en person</option>${options.join("")}
      <option value="${esc(actorId)}" ${draft.analystId === actorId ? "selected" : ""}>Privat test · bara jag</option>
    </select></label>`}
    <div class="sk-actions">${btn("back", "Avbryt")}
      <button class="sk-primary" type="submit">${follow ? "Skicka uppföljning" : draft.analystId === actorId ? "Starta privat test" : "Skicka uppdrag"}</button>
    </div></form>`;
}
function score(item) {
  const yes = item.events.filter(e => e.yes).length;
  const n = item.events.length;
  return `<div class="sk-score" aria-live="polite"><strong>${yes} av ${n}</strong> ja
    ${n ? `<span>Nej: ${n-yes}</span>` : ""}
    <div class="sk-sequence" aria-hidden="true">${item.events.slice(-24).map(e =>
      `<i class="${e.yes ? "sk-yes" : ""} ${e.marked ? "sk-mark" : ""}"></i>`).join("")}</div></div>`;
}
function evidence(item, review) {
  const marks = item.events.map((e, i) => ({...e, n: i+1})).filter(e => e.marked);
  return `${item.playlist ? `<a class="sk-link" href="/?workspace=analysis-room&amp;playlist=${encodeURIComponent(item.playlist)}">${icons.play}Visa spellista i FS Player</a>` : ""}
    ${marks.length ? `<details class="sk-marks"><summary>${marks.length} ${marks.length === 1 ? "markering" : "markeringar"} från start</summary>
      <ol>${marks.map(e => {
        const delta = Math.max(0, Math.round((e.at-item.started)/1000));
        return `<li>Försök ${e.n} · ${e.yes ? "Ja" : "Nej"} <time>${clock(delta)}</time>
          ${review ? btn("seek","Spela", "", "play", 'data-at="'+delta+'" hidden') : ""}</li>`;
      }).join("")}</ol>
      ${review ? `<label>Öppna video lokalt<input type="file" accept="video/*" name="video"></label>
        <div data-review hidden><label>Videotid vid uppdragsstart<input name="offset" type="text" inputmode="numeric" value="00:00:00"></label>
        <video controls playsinline></video></div>` : ""}
    </details>` : ""}`;
}
function report(item, review) {
  return `${score(item)}<div class="sk-note"><b>${esc(item.analyst.name)} · Slutsats</b><p>${esc(item.summary)}</p></div>
    ${evidence(item, review)}`;
}
function live(item, analyst, draft) {
  const last = item.events.at(-1);
  const blocked = last ? "" : "disabled";
  return `${score(item)}${analyst ? `
    <div class="sk-tally">${btn("yes","Ja","sk-yes","circle-check")}${btn("no","Nej","","x")}</div>
    <div class="sk-actions">${btn("mark",last?.marked ? "Avmarkera" : "Markera senaste","","",blocked + ' aria-pressed="'+!!last?.marked+'"')}
      ${btn("undo","Ångra","","undo-2",blocked)}</div>` : ""}
    ${item.note ? `<div class="sk-note"><b>Till nästa paus</b><p>${esc(item.note)}</p></div>` : ""}
    ${evidence(item, false)}
    ${analyst ? `<details><summary>${item.note ? "Ändra pausnotering" : "Till nästa paus"}</summary>
      <form data-task="note">${field("Notering", "note", 400, draft.note ?? item.note, "Vad ser du?", true)}
      <button type="submit">Dela med ${esc(item.coach.name)}</button></form></details>
      ${btn("finish","Avsluta och sammanfatta","sk-primary","",blocked)}` : ""}`;
}
function brief(vm, item) {
  const test = privateTest(item);
  const analyst = test ? vm.asAnalyst : item.analyst.id === vm.actorId;
  const label = analyst && item.state === "assigned" ? "Nytt uppdrag" :
    analyst && item.state === "sent" ? "Skickat" : stateText[item.state];
  const peer = analyst ? "Från " + item.coach.name : "Ansvarig: " + item.analyst.name;
  const finish = vm.mode === "finish";
  return `${test && !finish ? `<div class="sk-test"><span>Privat test</span>
    <div role="group" aria-label="Testvy">${btn("coach","Huvudtränare","","",'aria-pressed="'+!analyst+'"')}
    ${btn("analyst","Analytiker","","",'aria-pressed="'+analyst+'"')}</div></div>` : ""}
    <div class="sk-meta"><span class="sk-state" data-state="${item.state}">${label}</span> ${when(item)}</div>
    <strong class="sk-exercise">${esc(item.exercise)}</strong>
    <h2>${esc(item.question)}</h2>
    ${!test ? `<p class="sk-peer">${esc(peer)}</p>` : ""}
    ${item.criterion && ["assigned","live"].includes(item.state) ? `<p class="sk-criterion">${esc(item.criterion)}</p>` : ""}
    ${finish ? `<form data-task="send">${score(item)}
      ${field("Din slutsats", "summary", 600, vm.draft.summary, "Vad såg du? Vad testar vi nästa gång?", true)}
      <label>Spellista i FS Player (valfritt)<input name="playlist" type="url" maxlength="1024" value="${esc(vm.draft.playlist)}" placeholder="https://footballscience.xyz/…"></label>
      <div class="sk-actions">${btn("back","Tillbaka")}<button type="submit" class="sk-primary">Skicka slutsats</button></div></form>` : ""}
    ${item.state === "assigned" ? analyst ? btn("accept","Jag tar uppdraget","sk-primary") :
      '<p class="sk-muted">Väntar på att uppdraget tas emot.</p>' : ""}
    ${item.state === "live" && !finish ? live(item, analyst, vm.draft) : ""}
    ${["sent","done"].includes(item.state) ? report(item, true) : ""}
    ${!analyst && item.state === "sent" ? `<div class="sk-actions">${btn("close","Klar","sk-primary","circle-check")}${btn("follow","Följ upp")}</div>` : ""}
    ${!analyst && ["assigned","live"].includes(item.state) ? btn("cancel","Avbryt uppdrag","sk-quiet") : ""}
    ${item.previous.slice().reverse().map(round => `<details><summary>Tidigare · ${when(round)}</summary>
      <p>${esc(round.question)}</p>${report({ ...round, analyst: item.analyst }, false)}</details>`).join("")}`;
}
export function view(vm) {
  const item = vm.items.find(x => x.id === vm.id);
  const editing = ["create","follow"].includes(vm.mode);
  const pick = vm.mode === "show" && vm.items.length;
  return `<header><h1>${getTopIconSvg("skunks")}Skunks</h1>
    ${vm.canAssign && pick ? btn("new","<span>Nytt uppdrag</span>","","plus",'title="Nytt uppdrag" aria-label="Nytt uppdrag"') : ""}</header>
    ${pick && vm.items.length > 1 ? `<select name="pick" aria-label="Dina uppdrag">
      ${vm.items.map(x => `<option value="${esc(x.id)}" ${x.id === vm.id ? "selected" : ""}>${privateTest(x) ? "Test · " : ""}${when(x)} · ${esc(x.exercise)} · ${stateText[x.state]} · ${esc(x.question)}</option>`).join("")}</select>` : ""}
    ${editing ? editor(vm, item) : item ? brief(vm, item) :
      vm.canAssign ? `<div class="sk-empty"><h2>Vad vill du veta efter träningen?</h2>
        ${btn("new","Nytt uppdrag","sk-primary","plus")}${btn("test","Testa båda rollerna privat","sk-quiet")}</div>` :
        '<p class="sk-muted">Inga uppdrag ännu.</p>'}`;
}
