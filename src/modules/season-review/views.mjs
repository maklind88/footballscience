import { canImportOriginal, inReviewScope } from "./domain.mjs";
import { splitAgenda } from "./overview.mjs";
import { reflections } from "./search.mjs";
import { renderDocument } from "./document.mjs";
import { carryAction, follow } from "./follow-list.mjs";
import { renderSeasonSummary } from "./summary.mjs";
import { button, caption, displayDate, e, seasonDates, targetSeasons } from "./ui.mjs";
import { icon } from "./visuals.mjs";

const pages = { reflections: "Reflections", follow: "Follow-up", summary: "Summary", coaches: "Coaches" };

export function seasonSummary({ model, season, page }) {
  const team = model.teamName !== model.clubName && model.teamName;
  if (page === "coaches") return `<span class="sr-private">${icon("coaches")}Read only</span>${caption(team, season && seasonDates(season))}`;
  return `<span class="sr-private">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"
        aria-hidden="true"><rect x="3" y="7" width="10" height="8" rx="2"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>
      Only you</span>${caption(team, season && seasonDates(season))}`;
}

export function workspace(state) {
  const { model, page, season } = state;
  const reading = page === "reader" && season && model.document?.seasonId === season.id;
  const active = reading ? "summary" : page;
  const back = returnLink(state);
  const due = season ? splitAgenda(state).due.length : 0;
  const empty = active === "reflections" && !model.reflections.some(n =>
    inReviewScope(model, n) && !n.archivedAt && n.seasonId === season?.id);
  return `<div class="sr-between sr-navigation">
    <nav aria-label="Season Review">${Object.entries(pages).map(([key, label]) =>
      `<button type="button" data-sr-action="page" data-ref="${key}" ${active === key ? 'aria-current="page"' : ""}>${icon(key)}${label}${
        key === "follow" && due ? `<span class="sr-due-count" aria-hidden="true" title="${due} due">${due}</span>` : ""}</button>`
    ).join("")}</nav>
    ${season && !reading && !empty && active !== "coaches" ? button("add", "Add Reflection", "", "sr-primary") : ""}
  </div>
  <p role="status" data-sr-message tabindex="-1"></p>
  <div class="sr-content" tabindex="-1">
    ${back && !reading ? `<div class="sr-return">${back}</div>` : ""}
    ${!season ? noSeason(model) : active === "coaches" ? '<section class="sr-coaches" aria-label="Training reflections"></section>' : reading ? reader(state) :
      active === "summary" ? summary(state) : active === "follow" ? follow(state) : reflections(state, empty)}</div>`;
}

function noSeason(model) {
  return `<section class="sr-panel"><h2>Choose a season</h2><p>${model.seasons.length ?
    "Select a season in Admin → Clubs & teams, then reopen Season Review." : "Set up a season in Admin → Clubs & teams, then reopen Season Review."}</p></section>`;
}

function returnLink({ model, season, homeSeasonId, returnTo }) {
  if (returnTo) return button("return", { reflections: "Back to search", follow: "Back to follow-up", summary: "Back to summary" }[returnTo.page], "", "sr-link");
  const home = model.seasons.find(s => s.id === homeSeasonId);
  return home && season && home.id !== season.id ? button("back", "Back to " + home.label, "", "sr-link") : "";
}

// A season document is an optional source. Opening Summary never loads its reader.
function documents(state) {
  const { model, season } = state;
  if (state.parsed && model.document?.seasonId === season.id) {
    return `<section class="sr-panel sr-between sr-library">
      <div class="sr-grow"><div class="sr-library-label">${icon("summary")}Season document</div>
        <h3>${e(state.parsed.headings[0]?.text || season.label)}</h3></div>
      <div class="sr-tools">${button("original", "Open document", season.id + "/index")}<small>Read only</small></div>
    </section>`;
  }
  if (!canImportOriginal(model, season)) return "";
  const general = Array.isArray(model.additionalOriginals);
  return `<details class="sr-panel sr-import"><summary>${icon("import")}Import season reflection</summary>
    <p>Choose ${general ? "a text (.txt) or Markdown (.md) file" : "the original Markdown file"} for ${e(season.label)}.
      Preview it before saving a private, read-only copy.</p>
    ${button("choose", "Choose file")}<input type="file" accept=".md,.markdown,text/markdown${general ? ",.txt,text/plain" : ""}" aria-label="Season reflection file" hidden>
  </details>`;
}

function previousSeasons({ model, season }) {
  const previous = model.seasons.filter(s => inReviewScope(model, s) && s.endsOn < season.startsOn)
    .sort((a, b) => b.endsOn.localeCompare(a.endsOn));
  if (!previous.length) return "";
  return `<section class="sr-panel sr-library sr-between"><h3 class="sr-library-label">${icon("previous")}Previous seasons</h3>
    <div class="sr-tools">${previous.map(s => button("open-season", "Open " + s.label, s.id, "sr-link")).join("")}</div>
  </section>`;
}

function summary(state) {
  const output = renderSeasonSummary(state, carryAction(state));
  const document = documents(state);
  const previous = previousSeasons(state);
  const empty = `<section class="sr-panel sr-summary-empty">
    ${icon("summary")}<h2>Season Summary</h2>
    <p>Your first reflection will appear here. You can also include lessons from your check-ins.</p></section>`;
  const documentOnly = !output && state.parsed;
  const main = documentOnly ? document : output || empty;
  const library = (documentOnly ? "" : document) + previous;
  return `<div class="sr-summary-layout">${main}${library
    ? `<aside aria-label="Season documents and history">${library}</aside>` : ""}</div>`;
}

function reader(state) {
  const { parsed, selected, selecting } = state;
  const mode = selecting ? "Read" : "Select for follow-up" + (selected.size ? " (" + selected.size + ")" : "");
  return `<div class="sr-between sr-reader-tools">
      ${returnLink(state) || button("page", "Back to summary", "summary", "sr-link")}
      <div class="sr-tools">${parsed.checklist.length ? button("jump", "Go to checklist", parsed.checklist[0].id, "sr-link") : ""}
        ${button("select-mode", mode, "", selecting ? "sr-primary" : "")}</div>
    </div>
    <section class="sr-panel sr-original">
    <div class="sr-reader-title"><h2>Season reflection</h2>
      ${caption("Original", displayDate(state.model.document.createdAt), "Read only")}</div>
    ${renderDocument(parsed, { selectable: selecting, selected: [...selected] })}
    </section><div class="sr-selection" data-sr-selection ${selecting && selected.size ? "" : "hidden"}>${selectionBar(state)}</div>`;
}

export function selectionBar({ model, selected }) {
  const targets = targetSeasons(model, null, [...selected]);
  const title = targets.length === 1 ? "Follow up in " + targets[0].label : "Plan follow-up";
  return `<strong>${selected.size} selected</strong>${button("clear", "Clear")}
    ${targets.length ? button("activate", title, "", "sr-primary")
      : "<span>No later season is available for all selected passages. Check existing follow-ups or add a season in Admin → Clubs & teams.</span>"}`;
}
