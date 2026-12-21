import { canSelectCheckin, wasInSeason, canImportOriginal, originalsOf } from "./domain.mjs";
import { overviewActivity, nextAction, agenda, earlierOpen } from "./overview.mjs";
import { reflections } from "./search.mjs";
import { renderDocument } from "./document.mjs";
import { lastCheckin } from "./forms.mjs";
import { carryPlan } from "./carry.mjs";
import { renderSeasonSummary, savedSummary } from "./summary.mjs";
import { button, caption, displayDate, e, frequency, nextReview, originNote,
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
    "Select a season in Admin → Clubs & teams, then reopen Season Review." : "Set up a season in Admin → Clubs & teams, then reopen Season Review."}</p></section>`;
}

function returnLink({ model, season, homeSeasonId, returnTo }) {
  if (returnTo) return button("return", returnTo.page === "reflections" ? "Back to search" : "Back to follow-up", "", "sr-link");
  const home = model.seasons.find(s => s.id === homeSeasonId);
  return home && season && home.id !== season.id ? button("back", "Back to " + home.label, "", "sr-link") : "";
}

function carryAction({ model, season }) {
  const { target, candidates } = carryPlan(model, season.id);
  if (candidates.length) return button("carry", "Carry forward to " + target.label, "", "sr-link");
  if (target || !model.followUps.some(f => f.seasonId === season.id) &&
      !model.reflections.some(n => n.seasonId === season.id && !n.archivedAt)) return "";
  const ambiguous = model.seasons.some(s => s.startsOn > season.endsOn);
  const hint = ambiguous ? "Check the start dates of the next team seasons in Admin → Clubs & teams."
    : "Set up the next team season in Admin → Clubs & teams. Then select the points you want to carry forward and review the plan privately.";
  return `<details class="sr-carry-help"><summary>Carry forward</summary><small>${hint}</small></details>`;
}

function overview(state) {
  const { model, season } = state;
  const activity = overviewActivity(state, invitation(state)) + renderSeasonSummary(state, carryAction(state));
  if (state.parsed && model.document?.seasonId === season.id) return reader(state, activity);
  if (!canImportOriginal(model, season)) return activity;
  return activity + `<details class="sr-panel sr-import"><summary>Import season reflection</summary>
    <p>Choose a Markdown file for ${e(season.label)} with one # title and your reflection.
      If it contains a Part B heading, only that part is included.</p>
    <p>Preview it here before saving one read-only original. No one else can see it.</p>
    ${button("choose", "Choose file")}<input type="file" accept=".md,.markdown,text/markdown" aria-label="Season reflection file" hidden>
  </details>`;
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
      : "<span>No later season is available for all selected passages. Check existing follow-ups or add a season in Admin → Clubs & teams.</span>"}`;
}

function invitation(state) {
  const { model, season, parsed } = state;
  const originalIds = new Set(originalsOf(model).map(d => d.seasonId));
  const previous = model.seasons.filter(s => s.endsOn < season.startsOn && (
    originalIds.has(s.id) || model.reflections.some(n => n.seasonId === s.id && !n.archivedAt) ||
    model.followUps.some(f => wasInSeason(f, s.id))
  )).sort((a, b) => b.endsOn.localeCompare(a.endsOn))[0];
  if (!previous) return "";
  const saved = originalIds.has(previous.id);
  const checklist = state.parsedBySeason?.get(previous.id)?.checklist || (saved && !state.parsedBySeason && parsed?.checklist);
  const count = model.reflections.filter(n => n.seasonId === previous.id && !n.archivedAt).length;
  const skipped = model.seasons.some(s => s.endsOn > previous.endsOn && s.endsOn < season.startsOn);
  return `<section class="sr-panel sr-between sr-prior">
    <div class="sr-grow"><h2>${skipped ? "From an earlier season" : "From last season"}</h2>
      ${caption(seasonDates(previous), saved && "Original reflection", count && count + (count === 1 ? " reflection" : " reflections"))}
    </div><div class="sr-tools">${button("open-season", "Open " + previous.label, previous.id)}
      ${saved && checklist?.length ? button("original", parsed?.checklist?.length ? "Checklist · " + previous.label : "Go to checklist", previous.id + "/" + checklist[0].id, "sr-link") : ""}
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
  const checklist = model.seasons.filter(s => s.endsOn < season.startsOn && state.parsedBySeason?.get(s.id)?.checklist.length)
    .sort((a,b) => b.endsOn.localeCompare(a.endsOn))[0];
  const carry = carryAction(state);
  const transfer = carry ? `<div class="sr-tools sr-transfer">${carry}</div>` : "";
  return (section("Next conversations", open.filter(f => f.cadence !== "matches-5"))
    + section("Match follow-ups", open.filter(f => f.cadence === "matches-5"))
    + section("Still open from earlier seasons", earlierOpen(state))
    + section("Continued in later seasons", continued) + section("Closed", closed)
    || `<section class="sr-panel"><h2>Next conversations</h2>
      ${empty("Nothing scheduled. Choose Follow up on a reflection, or plan a follow-up when you save a new one.")}
      <div class="sr-tools">
        ${model.reflections.some(n => n.seasonId === season.id && !n.archivedAt) ? button("page", "View reflections", "reflections") : ""}
        ${checklist
          ? button("original", "Go to checklist", checklist.id + "/" + state.parsedBySeason.get(checklist.id).checklist[0].id, "sr-link") : ""}
      </div></section>`) + transfer;
}

function originLinks(parsed, blocks, sourceId) {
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
  return [...links].map(([id, label]) => button("original", label, sourceId + "/" + id, "sr-link")).join("");
}

function followRow({ model, parsedBySeason, parsed: current, today, season }, item) {
  const parsed = parsedBySeason ? parsedBySeason.get(item.sourceSeasonId) : current;
  const note = originNote(model, item);
  const blocks = sourceBlocks(parsed, item.blockIds);
  const open = item.status === "open";
  const last = item.history.at(-1);
  const prior = item.previousFollowId && model.followUps.find(row => row.id === item.previousFollowId);
  const earlier = model.seasons.some(s => s.id === item.seasonId && s.endsOn < season.startsOn);
  const actions = item.seasonId !== season.id && !earlier ? nextAction({ model, season, today }, item)
    : open ? `<div class="sr-tools">${due(item, today)}${nextAction({ model, season, today }, item)}</div>` : "";
  return `<article class="sr-row sr-follow" data-sr-item="${e(item.id)}" tabindex="-1">
    <div class="sr-between"><div class="sr-grow">
      ${caption(item.category, (item.sourceSeasonId === item.seasonId ? "Added in " : "From ") + seasonLabel(model, item.sourceSeasonId))}
      <h3>${e(item.agreement)}</h3>${item.contact ? caption("With", item.contact) : ""}
    </div>${actions}</div>
    ${item.focus ? `<p class="sr-prompt">${e(item.focus)}</p>` : ""}
    <div class="sr-tools">${note ? button("source-note", "View reflection", note.id, "sr-link") : ""}
      ${prior ? button("open-follow", "Previous follow-up · " + seasonLabel(model, prior.seasonId), prior.id, "sr-link") : ""}
      ${originLinks(parsed, blocks, item.sourceSeasonId)}
    </div>
    ${item.reschedules?.length ? `<details><summary>Rescheduled (${item.reschedules.length})</summary>
      ${item.reschedules.map(move => `<p>${caption(seasonLabel(model, move.seasonId), move.scheduledMatch ? "Match " + move.scheduledMatch : displayDate(move.scheduledFor))}
        → ${caption(seasonLabel(model, move.nextSeasonId), move.nextMatch ? "Match " + move.nextMatch : displayDate(move.nextDate))}</p>`).reverse().join("")}
    </details>` : ""}
    ${last ? `${lastCheckin(item)}
      <details><summary>Check-in history (${item.history.length})</summary>
        ${item.history.map((entry, i) => `<div class="sr-row" data-sr-entry="${i}" tabindex="-1">
          ${caption(seasonLabel(model, entry.seasonId || item.seasonId), displayDate(entry.date), { keep: "Keep", adjust: "Adjust", close: "Close" }[entry.decision],
            entry.scheduledMatch && "Match " + entry.scheduledMatch,
            entry.nextDate && "Next check-in " + displayDate(entry.nextDate))}
          <p><strong>Action</strong> · ${e(entry.action)}</p><p><strong>Effect</strong> · ${e(entry.effect || "Unknown")}</p>
          ${entry.rationale ? `<p><strong>Why</strong> · ${e(entry.rationale)}</p>` : ""}
          ${entry.nextFocus ? `<p><strong>Next time</strong> · ${e(entry.nextFocus)}</p>` : ""}
          ${savedSummary(model, entry) ? `<p><strong>${e(entry.summary.topic)}</strong> · ${e(entry.summary.text)}</p>` : ""}
          ${canSelectCheckin(model, item, entry) ? button("checkin-summary",
            savedSummary(model, entry) ? "Edit Season Summary" : "Include in Season Summary",
            item.id + "/" + entry.id, "sr-link") : ""}
          ${model.idpEnabled && entry.link ? button("evidence", "Open IDP focus", item.id + "/" + i, "sr-link") : ""}
        </div>`).reverse().join("")}
      </details>` : ""}
  </article>`;
}
