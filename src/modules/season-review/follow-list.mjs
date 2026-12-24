import { canSelectCheckin, wasInSeason } from "./domain.mjs";
import { earlierOpen, nextAction, splitAgenda } from "./overview.mjs";
import { carryPlan } from "./carry.mjs";
import { savedSummary } from "./summary.mjs";
import { icon } from "./visuals.mjs";
import { button, caption, displayDate, e, frequency, nextReview, originNote, seasonLabel, sourceBlocks } from "./ui.mjs";

export function carryAction({ model, season }) {
  const { target, candidates } = carryPlan(model, season.id);
  if (candidates.length) return button("carry", "Carry forward to " + target.label, "", "sr-link");
  if (target || !model.followUps.some(f => f.seasonId === season.id) &&
      !model.reflections.some(n => n.seasonId === season.id && !n.archivedAt)) return "";
  const ambiguous = model.seasons.some(s => s.startsOn > season.endsOn);
  const hint = ambiguous ? "Check the start dates of the next team seasons in Admin → Clubs & teams."
    : "Set up the next team season in Admin → Clubs & teams. Then choose what to carry forward.";
  return `<details class="sr-carry-help"><summary>Carry forward</summary><small>${hint}</small></details>`;
}

function when(item, today, due) {
  if (item.status === "closed") return caption(displayDate(item.history.at(-1)?.date || item.updatedAt));
  if (item.cadence === "matches-5") return caption(due ? `Has match ${item.nextMatch} been played?` : nextReview(item));
  const late = item.dueDate < today;
  const prefix = late ? "Overdue · " : item.dueDate === today ? "Today · " : "";
  return `<small class="${late ? "sr-late" : "sr-date"}">${prefix}${displayDate(item.dueDate)}</small>`;
}

function originLinks(parsed, blocks, sourceId) {
  const links = new Map();
  blocks.forEach((block, i) => {
    const label = block.kind === "check" ? "Checklist" : block.section ? "§ " + block.section : "Source";
    links.set(block.id, label + (blocks.length > 1 ? " (" + (i + 1) + ")" : ""));
    for (const ref of block.references || []) {
      const target = parsed.headings.find(h => h.section === ref);
      if (target) links.set(target.id, "§ " + ref);
    }
  });
  return [...links].map(([id, label]) => button("original", label, sourceId + "/" + id, "sr-link")).join("");
}

function source({ model, parsedBySeason, parsed: current }, item) {
  const parsed = parsedBySeason ? parsedBySeason.get(item.sourceSeasonId) : current;
  const note = originNote(model, item);
  const prior = item.previousFollowId && model.followUps.find(row => row.id === item.previousFollowId);
  const links = originLinks(parsed, sourceBlocks(parsed, item.blockIds), item.sourceSeasonId);
  return `${caption(item.status === "closed" && frequency(item), item.contact && "With " + item.contact, item.category,
      (item.sourceSeasonId === item.seasonId ? "Added in " : "From ") + seasonLabel(model, item.sourceSeasonId))}
    ${item.focus ? `<p class="sr-prompt">${e(item.focus)}</p>` : ""}
    ${note || prior || links ? `<div class="sr-tools">
      ${note ? button("source-note", "View reflection", note.id, "sr-link") : ""}
      ${prior ? button("open-follow", "Previous follow-up · " + seasonLabel(model, prior.seasonId), prior.id, "sr-link") : ""}
      ${links}</div>` : ""}`;
}

function reschedules(model, item) {
  const moves = item.reschedules;
  if (!moves?.length) return "";
  return `<h4>Rescheduled (${moves.length})</h4>${moves.map(move => `<p>
    ${caption(seasonLabel(model, move.seasonId), move.scheduledMatch ? "Match " + move.scheduledMatch : displayDate(move.scheduledFor))}
    → ${caption(seasonLabel(model, move.nextSeasonId), move.nextMatch ? "Match " + move.nextMatch : displayDate(move.nextDate))}</p>`).reverse().join("")}`;
}

const decisions = { keep: "Keep", adjust: "Adjust", close: "Close" };

function history(model, item) {
  if (!item.history.length) return "";
  // Keep original indexes so search, summaries and IDP bookmarks still resolve exactly.
  const rows = item.history.map((entry, i) => {
    const summary = savedSummary(model, entry);
    const planned = entry.decision === "adjust" && entry.nextFocus;
    return `<div class="${i === item.history.length - 1 ? "sr-last-checkin" : "sr-previous-checkin"}" data-sr-entry="${i}" tabindex="-1">
      ${caption(seasonLabel(model, entry.seasonId || item.seasonId), displayDate(entry.date), decisions[entry.decision],
        entry.scheduledMatch && "Match " + entry.scheduledMatch,
        entry.nextDate && "Next check-in " + displayDate(entry.nextDate))}
      ${planned ? `<p><strong>Planned change</strong> · ${e(planned)}</p>` : ""}
      <p><strong>Action</strong> · ${e(entry.action)}</p><p><strong>Effect</strong> · ${e(entry.effect || "Unknown")}</p>
      ${entry.rationale ? `<p><strong>Why</strong> · ${e(entry.rationale)}</p>` : ""}
      ${!planned && entry.nextFocus ? `<p><strong>Next time</strong> · ${e(entry.nextFocus)}</p>` : ""}
      ${summary ? `<p><strong>${e(summary.topic)}</strong> · ${e(summary.text)}</p>` : ""}
      <div class="sr-tools">
        ${canSelectCheckin(model, item, entry) ? button("checkin-summary",
          summary ? "Edit Season Summary" : "Include in Season Summary", item.id + "/" + entry.id, "sr-link") : ""}
        ${model.idpEnabled && entry.link ? button("evidence", "Open IDP focus", item.id + "/" + i, "sr-link") : ""}
      </div>
    </div>`;
  });
  return `<h4>Check-in history (${rows.length})</h4>${rows.reverse().join("")}`;
}

function followRow(state, item, due = false) {
  const { model, season, today } = state;
  const actions = item.status === "open" || item.seasonId !== season.id ? nextAction(state, item) : "";
  const repeat = item.status === "open" && frequency(item);
  return `<article class="sr-row sr-follow" data-sr-item="${e(item.id)}" tabindex="-1">
    <details class="sr-follow-detail">
      <summary>${when(item, today, due)}<span class="sr-follow-title">${e(item.agreement)}</span>
        ${repeat ? `<small class="sr-repeat">${icon("repeat")}${e(repeat)}</small>` : ""}</summary>
      <div class="sr-follow-body">${source(state, item)}${reschedules(model, item)}${history(model, item)}</div>
    </details>
    ${actions ? `<div class="sr-follow-actions">${actions}</div>` : ""}
  </article>`;
}

function groupHeading(title, count, level = "h2") {
  return `<div class="sr-tools sr-group-title"><${level}>${title}</${level}><span>${count}</span></div>`;
}

function dueNow(state, due) {
  if (!due.length) return "";
  const expanded = Boolean(state.showAllDue);
  const toggle = due.length > 3 ? `<button type="button" class="sr-link" data-sr-action="toggle-due"
    aria-expanded="${expanded}" aria-controls="sr-due-rows">${expanded ? "Show less" : "Show all " + due.length}</button>` : "";
  return `<section class="sr-agenda-due">
    <div class="sr-between">${groupHeading("Due now", due.length, "h3")}${toggle}</div>
    <div id="sr-due-rows">${(expanded ? due : due.slice(0, 3)).map(item => followRow(state, item, true)).join("")}</div>
  </section>`;
}

export function follow(state) {
  const { model, season } = state;
  const { due, upcoming } = splitAgenda(state);
  const earlier = earlierOpen(state);
  const earlierIds = new Set(earlier.map(item => item.id));
  const continued = model.followUps.filter(f => f.seasonId !== season.id && !earlierIds.has(f.id) &&
    (f.sourceSeasonId === season.id || wasInSeason(f, season.id)));
  const closed = model.followUps.filter(f => f.seasonId === season.id && f.status === "closed")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const section = (title, items, name = "") => items.length ? `<section class="sr-follow-group ${name}">${groupHeading(title, items.length)}
    ${items.map(item => followRow(state, item)).join("")}</section>` : "";
  const groups = dueNow(state, due)
    + section("Upcoming", upcoming.filter(f => f.cadence !== "matches-5"), "sr-agenda-upcoming")
    + section("Match follow-ups", upcoming.filter(f => f.cadence === "matches-5"))
    + section("Still open from earlier seasons", earlier)
    + section("Continued in later seasons", continued) + section("Closed", closed);
  const empty = `<div class="sr-follow-empty">${icon("follow")}<h2>No follow-ups yet</h2>
    <p class="sr-empty">Open a reflection and choose Follow up to set a date.</p>
    ${button("page", "View reflections", "reflections", "sr-link")}</div>`;
  const carry = carryAction(state);
  return `<section class="sr-panel sr-follow-list">${groups || empty}</section>
    ${carry ? `<div class="sr-tools sr-transfer">${carry}</div>` : ""}`;
}
