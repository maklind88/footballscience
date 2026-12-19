import { wasInSeason, continuationSeasons } from "./domain.mjs";
import { reflections } from "./search.mjs";
import { renderDocument } from "./document.mjs";
import { renderSeasonSummary } from "./summary.mjs";
import { areaLabel, button, caption, displayDate, e, frequency, includesYear, nextReview, originNote,
  seasonDates, seasonLabel, sourceBlocks, targetSeasons } from "./ui.mjs";

const pages = { overview: "Overview", reflections: "Reflections", follow: "Follow-up" };

export function seasonSummary({ model, season }) {
  const team = model.teamName !== model.clubName && model.teamName;
  return `<span class="sr-private">
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"
        aria-hidden="true"><rect x="3" y="7" width="10" height="8" rx="2"/><path d="M5 7V5a3 3 0 0 1 6 0v2"/></svg>
      Only you</span>${caption(team, season && seasonDates(season))}`;
}

export function workspace(state) {
  const { model, page, season } = state;
  const reader = page === "overview" && season && model.document?.seasonId === season.id;
  const back = returnLink(state);
  return `<div class="sr-between sr-navigation">
    <nav aria-label="Season Review">${Object.entries(pages).map(([key, label]) =>
      `<button type="button" data-sr-action="page" data-ref="${key}" ${page === key ? 'aria-current="page"' : ""}>${label}</button>`
    ).join("")}</nav>
    ${season ? button("add", "Add Reflection", "", "sr-primary") : ""}
  </div>
  <p role="status" data-sr-message tabindex="-1"></p>
  <div class="sr-content" tabindex="-1">
    ${back && !reader ? `<div class="sr-return">${back}</div>` : ""}
    ${!season ? noSeason(model) : ({ overview, reflections, follow })[page](state)}</div>`;
}

function noSeason(model) {
  return `<section class="sr-panel"><h2>Choose a season</h2><p>${model.seasons.length ?
    "Select a season on Home, then reopen Season Review." : "Set up a season for this team on Home, then reopen Season Review."}</p></section>`;
}

function byNextReview(a, b) {
  if (a.cadence === "matches-5") return b.cadence === "matches-5" ? a.nextMatch - b.nextMatch : 1;
  if (b.cadence === "matches-5") return -1;
  return a.dueDate.localeCompare(b.dueDate);
}

function agenda({ model, season }) {
  return model.followUps.filter(item => item.seasonId === season.id && item.status === "open")
    .sort(byNextReview);
}

function returnLink({ model, season, homeSeasonId, returnTo }) {
  if (returnTo) return button("return", returnTo.page === "reflections" ? "Back to search" : "Back to follow-up", "", "sr-link");
  const home = model.seasons.find(s => s.id === homeSeasonId);
  return home && season && home.id !== season.id ? button("back", "Back to " + home.label, "", "sr-link") : "";
}

function earlierOpen({ model, season }) {
  const prior = new Set(model.seasons.filter(s => s.endsOn < season.startsOn).map(s => s.id));
  return model.followUps.filter(item => prior.has(item.seasonId) && item.status === "open")
    .sort(byNextReview);
}

function nextConversations(state) {
  const open = agenda(state);
  const older = earlierOpen(state);
  if (!open.length && !older.length) return "";
  // Reserve room for an older agreement without pushing this season off the overview.
  const current = open.slice(0, older.length ? 2 : 3);
  const milestone = open.find(f => f.cadence === "matches-5" && !current.includes(f));
  const active = [...current, ...older.slice(0, 3 - current.length)];
  return `<section class="sr-panel"><div class="sr-between">
    <h2>Next conversations</h2>${button("page", "All follow-ups", "follow", "sr-link")}</div>
    ${active.map(item => `<div class="sr-row sr-between"><div class="sr-grow">
      ${due(item, state.today)}<p class="sr-summary">${e(item.agreement)}</p>
      ${caption(item.seasonId !== state.season.id && seasonLabel(state.model, item.seasonId), item.contact)}</div>
      ${nextAction(state, item)}</div>`).join("")}
    ${milestone && !current.some(f => f.cadence === "matches-5")
      ? button("open-follow", nextReview(milestone) + " · View match follow-ups", milestone.id, "sr-link") : ""}
    </section>`;
}

function nextAction({ model, season }, item) {
  if (item.seasonId === season.id) return button("checkin", "Check in", item.id, "sr-primary");
  if (continuationSeasons(model, item).some(s => s.id === season.id)) return button("reschedule", "Reschedule", item.id);
  return button("open-follow", "Open " + seasonLabel(model, item.seasonId), item.id);
}

function latest({ model, season, parsed }) {
  const notes = model.reflections.filter(n => !n.archivedAt && n.seasonId === season.id)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || "").localeCompare(a.createdAt || "")).slice(0, 3);
  if (!notes.length) return "";
  const areas = model.document?.seasonId === season.id ? parsed : null;
  return `<section class="sr-panel"><div class="sr-between">
    <h2>Latest reflections</h2>${button("page", "View all", "reflections", "sr-link")}</div>
    ${notes.map(n => `<button type="button" class="sr-row sr-note" data-sr-action="note" data-ref="${e(n.id)}">
      ${caption(displayDate(n.date), n.category, areaLabel(areas, n.area))}<span class="sr-summary">${e(n.text)}</span>
    </button>`).join("")}</section>`;
}

function overview(state) {
  const { model, season, parsed } = state;
  const showDocument = parsed && model.document.seasonId === season.id;
  const next = nextConversations(state);
  const notes = latest(state);
  const prior = invitation(state);
  const start = !showDocument && !next && !notes ? `<section class="sr-panel sr-start">
    <h2>What’s worth remembering?</h2>
    <p>Use <strong>Add Reflection</strong> to capture one thought from training, a match or a conversation.</p>
    </section>` : "";
  const activity = next + prior + (notes || start) + renderSeasonSummary(state);
  return showDocument ? reader(state, activity) : activity;
}

function reader(state, activity) {
  const { parsed, selected, selecting } = state;
  const mode = selecting ? "Read" : "Select for follow-up" + (selected.size ? " (" + selected.size + ")" : "");
  return `<div class="sr-between sr-reader-tools">
      ${returnLink(state) || button("jump", "Contents", "index", "sr-link")}
      <div class="sr-tools">${parsed.checklist.length ? button("jump", "Go to checklist", parsed.checklist[0].id, "sr-link") : ""}
        ${button("select-mode", mode, "", selecting ? "sr-primary" : "")}</div>
    </div>
    ${activity}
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
      : "<span>No later season is available for all selected passages. Check existing follow-ups or add a season on Home.</span>"}`;
}

function invitation({ model, season, parsed }) {
  if (!model.document && season.id === model.importSeasonId && includesYear(season, "2026")) {
    return `<section class="sr-panel sr-import"><div class="sr-between"><div class="sr-grow">
    <h2>Preview your 2026 reflection</h2>
    <p>Choose the Markdown file. Only Part B will appear, and it stays on this device until you confirm.</p>
    </div>${button("choose", "Choose file")}<input type="file" accept=".md,text/markdown" aria-label="Season reflection file" hidden></div></section>`;
  }
  const originalSeason = model.document?.seasonId || model.importSeasonId;
  const previous = model.seasons.filter(s => s.endsOn < season.startsOn && (
    s.id === originalSeason || model.reflections.some(n => n.seasonId === s.id && !n.archivedAt) ||
    model.followUps.some(f => wasInSeason(f, s.id))
  )).sort((a, b) => b.endsOn.localeCompare(a.endsOn))[0];
  if (!previous) return "";
  const saved = model.document?.seasonId === previous.id;
  const count = model.reflections.filter(n => n.seasonId === previous.id && !n.archivedAt).length;
  const skipped = model.seasons.some(s => s.endsOn > previous.endsOn && s.endsOn < season.startsOn);
  return `<section class="sr-panel sr-between sr-prior">
    <div class="sr-grow"><h2>${skipped ? "From an earlier season" : "From last season"}</h2>
      ${caption(seasonDates(previous), saved && "Original reflection", count && count + (count === 1 ? " reflection" : " reflections"))}
    </div><div class="sr-tools">${button("open-season", "Open " + previous.label, previous.id)}
      ${saved && parsed?.checklist.length ? button("original", "Go to checklist", parsed.checklist[0].id, "sr-link") : ""}
    </div></section>`;
}

function empty(message) {
  return `<p class="sr-empty">${message}</p>`;
}

function due(item, today) {
  const cadence = frequency(item);
  const repeat = cadence ? " · " + cadence : "";
  if (item.cadence === "matches-5") return `<small class="sr-date">${e(nextReview(item) + repeat)}</small>`;
  const late = item.dueDate < today;
  return `<small class="${late ? "sr-late" : "sr-date"}">${late ? "Overdue · " : item.dueDate === today ? "Today · " : ""}${displayDate(item.dueDate)}${e(repeat)}</small>`;
}

function follow(state) {
  const { model, season } = state;
  const continued = model.followUps.filter(f => f.seasonId !== season.id &&
    (f.sourceSeasonId === season.id || wasInSeason(f, season.id)));
  const closed = model.followUps.filter(f => f.seasonId === season.id && f.status === "closed")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const section = (title, items) => items.length ? `<section class="sr-panel"><h2>${title}</h2>
    ${items.map(f => followRow(state, f)).join("")}</section>` : "";
  const open = agenda(state);
  return section("Next conversations", open.filter(f => f.cadence !== "matches-5"))
    + section("Match follow-ups", open.filter(f => f.cadence === "matches-5"))
    + section("Still open from earlier seasons", earlierOpen(state))
    + section("Continued in later seasons", continued) + section("Closed", closed)
    || `<section class="sr-panel"><h2>Next conversations</h2>
      ${empty("Nothing scheduled. Choose Follow up on a reflection, or plan a follow-up when you save a new one.")}
      <div class="sr-tools">
        ${model.reflections.some(n => n.seasonId === season.id && !n.archivedAt) ? button("page", "View reflections", "reflections") : ""}
        ${state.parsed?.checklist.length && targetSeasons(model).some(s => s.id === season.id)
          ? button("original", "Go to checklist", state.parsed.checklist[0].id, "sr-link") : ""}
      </div></section>`;
}

function originLinks(parsed, blocks) {
  const links = new Map();
  blocks.forEach((block, i) => {
    const isCheck = block.kind === "check";
    const label = isCheck ? "Checklist" : block.section ? "§ " + block.section : "Source";
    links.set(block.id, label + (blocks.length > 1 ? " (" + (i + 1) + ")" : ""));
    for (const ref of block.references || []) {
      const target = parsed.headings.find(h => h.section === ref);
      if (target) links.set(target.id, "§ " + ref);
    }
  });
  return [...links].map(([id, label]) => button("original", label, id, "sr-link")).join("");
}

function followRow({ model, parsed, today, season }, item) {
  const note = originNote(model, item);
  const blocks = sourceBlocks(parsed, item.blockIds);
  const open = item.status === "open";
  const last = item.history.at(-1);
  const earlier = model.seasons.some(s => s.id === item.seasonId && s.endsOn < season.startsOn);
  const actions = item.seasonId !== season.id && !earlier ? nextAction({ model, season }, item)
    : open ? `<div class="sr-tools">${due(item, today)}${nextAction({ model, season }, item)}</div>` : "";
  return `<article class="sr-row sr-follow" data-sr-item="${e(item.id)}" tabindex="-1">
    <div class="sr-between"><div class="sr-grow">
      ${caption(item.category, (item.sourceSeasonId === item.seasonId ? "Added in " : "From ") + seasonLabel(model, item.sourceSeasonId))}
      <h3>${e(item.agreement)}</h3>${item.contact ? caption("With", item.contact) : ""}
    </div>${actions}</div>
    ${item.focus ? `<p class="sr-prompt">${e(item.focus)}</p>` : ""}
    <div class="sr-tools">${note ? button("source-note", "View reflection", note.id, "sr-link") : ""}
      ${originLinks(parsed, blocks)}
    </div>
    ${item.reschedules?.length ? `<details><summary>Rescheduled (${item.reschedules.length})</summary>
      ${item.reschedules.map(move => `<p>${caption(seasonLabel(model, move.seasonId), displayDate(move.scheduledFor))}
        → ${caption(seasonLabel(model, move.nextSeasonId), displayDate(move.nextDate))}</p>`).reverse().join("")}
    </details>` : ""}
    ${last ? `<p class="sr-summary"><strong>Latest effect</strong> · ${e(last.effect || "Unknown")}</p>
      <details><summary>Check-in history (${item.history.length})</summary>
        ${item.history.map((entry, i) => `<div class="sr-row" data-sr-entry="${i}" tabindex="-1">
          ${caption(seasonLabel(model, entry.seasonId || item.seasonId), displayDate(entry.date), { keep: "Keep", adjust: "Adjust", close: "Close" }[entry.decision],
            entry.scheduledMatch && "Match " + entry.scheduledMatch,
            entry.nextDate && "Next check-in " + displayDate(entry.nextDate))}
          <p><strong>Action</strong> · ${e(entry.action)}</p><p><strong>Effect</strong> · ${e(entry.effect || "Unknown")}</p>
          ${model.idpEnabled && entry.link ? button("evidence", "Open IDP focus", item.id + "/" + i, "sr-link") : ""}
        </div>`).reverse().join("")}
      </details>` : ""}
  </article>`;
}
