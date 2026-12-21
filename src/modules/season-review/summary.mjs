import { categories, directions, inReviewScope, originalsOf, summaryTopics } from "./domain.mjs";
import { nextSeason } from "./carry.mjs";
import { areaLabel, button, caption, displayDate, e, nextReview } from "./ui.mjs";

const count = (n, word) => n + " " + word + (n === 1 ? "" : "s");
const savedTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

function excerpt(text) {
  return text.length <= 180 ? text : Array.from(text).slice(0, 179).join("").trimEnd() + "…";
}

function line(label, value) {
  return value ? `<dt>${e(label)}</dt><dd>${e(value)}</dd>` : "";
}

function reasoning(note, brief = false) {
  return `<dl>
    ${line("Thinking", brief ? excerpt(note.text) : note.text)}
    ${line("Decision", note.decision)}
    ${line("Why", note.rationale)}
  </dl>`;
}

function lesson(note) {
  return note.lesson ? `<dl class="sr-digest-lesson">${line("Lesson", note.lesson)}</dl>` : "";
}

// Snapshots stay in the private reflection dialog. The summary uses only the current version.
export function renderNoteHistory(note, parsed = null) {
  if (!note?.revisions?.length) return "";
  const versions = note.revisions.map((version, index) => {
    const saved = Date.parse(version.updatedAt || version.createdAt);
    return `<li tabindex="-1" data-sr-revision="${index}">
      <strong>${Number.isFinite(saved) ? "Saved " + e(savedTime.format(saved)) : "Version " + (index + 1)}</strong>
      ${caption(displayDate(version.date), version.direction, version.category, areaLabel(parsed, version.area), version.source)}
      ${reasoning(version)}${lesson(version)}
    </li>`;
  });
  return `<details class="sr-note-history">
    <summary>Previous versions (${versions.length})</summary>
    <ol>${versions.reverse().join("")}</ol>
  </details>`;
}

// The coach explicitly selects a topic. Neither the decision nor the result implies one.
export function savedSummary(model, entry) {
  if (!inReviewScope(model, entry) || entry.archivedAt) return;
  const summary = entry.summary;
  if (inReviewScope(model, summary) && summaryTopics.includes(summary.topic) &&
      typeof summary.text === "string" && summary.text.trim() && summary.text.length <= 2000) return summary;
}

// Preserve the original check-in index for links, even after a move to another season.
function checkIns(model, item, seasons) {
  return item.history.flatMap((entry, index) => {
    if (!inReviewScope(model, entry) || entry.archivedAt) return [];
    const season = seasons.get(entry.seasonId || item.seasonId);
    return season ? [{ entry, index, season, summary: item.id && savedSummary(model, entry) }] : [];
  });
}

function latestEffect(checks) {
  let latest;
  for (const { entry } of checks) {
    if (entry.effect && (!latest || entry.date >= latest.date)) latest = entry;
  }
  return latest;
}

// Keep changes to the schedule separate from observations. Neither moving a date nor closing implies an effect.
function timeline({ item, checks }, { model, seasons, idpEnabled }, showMoves) {
  const events = checks.map(({ entry, index, season }) => {
    const decision = { keep: "Keep", adjust: "Adjust", close: "Close" }[entry.decision];
    return { saved: entry.createdAt || entry.date, html: `<li>
      ${caption(displayDate(entry.date), season.label, entry.scheduledMatch && "Match " + entry.scheduledMatch, decision)}
      <dl>${line("Action", entry.action)}${line("Effect", entry.effect || "Unknown")}
        ${line("Why", entry.rationale)}${line("Next focus", entry.nextFocus)}</dl>
      ${idpEnabled && entry.link ? button("evidence", "Open IDP focus", item.id + "/" + index, "sr-link") : ""}
    </li>` };
  });
  if (showMoves) {
    for (const move of item.reschedules || []) {
      if (!inReviewScope(model, move) || !seasons.has(move.seasonId) || !seasons.has(move.nextSeasonId)) continue;
      const before = move.scheduledMatch ? "Match " + move.scheduledMatch : displayDate(move.scheduledFor);
      const after = move.nextMatch ? "Match " + move.nextMatch : displayDate(move.nextDate);
      events.push({ saved: move.createdAt, html: `<li class="sr-digest-move">
        ${caption(displayDate(move.createdAt), move.carried ? "Carried forward" : "Rescheduled", before + " → " + after)}
      </li>` });
    }
    events.sort((a, b) => a.saved.localeCompare(b.saved));
  }
  return events.length ? `<ol>${events.map(event => event.html).join("")}</ol>` : "";
}

function followUp(follow, context) {
  const { item, checks } = follow;
  const next = item.status === "closed" ? "Closed" :
    item.cadence === "matches-5" ? nextReview(item) : "Next check-in " + displayDate(item.dueDate);
  return `<details class="sr-digest-follow">
    <summary>${e(context.seasons.get(item.seasonId).label)} · ${count(checks.length, "check-in")} · ${e(next)}</summary>
    <dl>${line("Agreement", item.agreement)}${line("With", item.contact)}</dl>
    ${timeline(follow, context, true)}
    ${item.id ? button("open-follow", "View follow-up", item.id, "sr-link") : ""}
  </details>`;
}

function reflection(note, context) {
  const followUps = context.linked.get(note.id);
  const start = follow => context.seasons.get(follow.item.seasonId).startsOn;
  followUps.sort((a, b) => start(a).localeCompare(start(b)));
  return `<article class="sr-digest-note">
    <div class="sr-digest-source">
      <strong>${displayDate(note.date)}</strong>
      ${caption(directions.includes(note.direction) && note.category, note.source, areaLabel(context.parsed, note.area))}
      ${button("source-note", "View reflection", note.id, "sr-link")}
    </div>
    <div>
      ${reasoning(note, true)}
      ${followUps.map(f => followUp(f, context)).join("")}
      ${lesson(note)}
    </div>
  </article>`;
}

function highlight(notes, linked) {
  const learned = notes.find(n => n.lesson);
  if (learned) return ["Latest lesson", learned.lesson];
  const effect = latestEffect(notes.flatMap(note => linked.get(note.id).flatMap(f => f.checks)));
  if (effect) return ["Recorded effect", effect.effect];
  const decision = notes.find(n => n.decision);
  if (decision) return ["Latest decision", decision.decision];
  return [notes[0].source || "Reflection", notes[0].text];
}

function lead([label, text]) {
  return `<span class="sr-digest-lead">${label ? `<span>${e(label)}</span> ` : ""}${e(excerpt(text))}</span>`;
}

function group(title, preview, total, body, topic = false) {
  return `<details class="sr-digest-section ${topic ? "sr-digest-topic" : "sr-digest-group"}">
    <summary>
      <strong>${e(title)}</strong>
      ${lead(preview)}
      <small>${total}</small>
    </summary>
    ${body}
  </details>`;
}

// A category describes the subject of a reflection. It doesn't decide what to do next.
function byCategory(notes, context) {
  const other = notes.filter(n => !directions.includes(n.direction));
  if (!other.length) return "";
  const groups = [...categories, ""].map(category => ({
    title: category || "Uncategorised",
    entries: other.filter(n => category ? n.category === category : !categories.includes(n.category)),
  })).filter(g => g.entries.length);
  const body = groups.map(({ title, entries }) => `
    <div class="sr-digest-category"><h3>${e(title)}</h3>${lead(highlight(entries, context.linked))}</div>
    ${entries.map(note => reflection(note, context)).join("")}`).join("");
  return group("Other reflections", ["", groups.map(g => g.title).join(" · ")], count(other.length, "reflection"), body);
}

const prompts = {
  Keep: "What worked well enough to repeat?",
  Improve: "What could we do better?",
  Stop: "What should we leave behind?",
  Start: "What should we try for the first time?",
  "Lessons learned": "What did this season teach you?",
  "Next season": "What do you want to carry forward?",
};

function emptyTopic(title) {
  const hint = title === "Lessons learned" ? "Add a lesson in a reflection or choose “Lessons learned” at check-in."
    : `Choose “${title}” in a reflection or at check-in.`;
  return group(title, ["", prompts[title]], "", `<p class="sr-digest-hint">${hint}</p>`, true);
}

// A short index links back to the full decision and its timeline.
function savedLesson(note) {
  return `<article class="sr-digest-note">
    <div class="sr-digest-source"><strong>${displayDate(note.date)}</strong>
      ${button("search-note", "View reflection", note.id, "sr-link")}</div>
    <p>${e(excerpt(note.lesson))}</p></article>`;
}

const bookingDate = item => item.cadence === "matches-5" ? "Match " + item.nextMatch : displayDate(item.dueDate);

function selectedCheckIn({ item, entry, index, summary }, booking) {
  return `<article class="sr-digest-note">
    <div class="sr-digest-source">
      <strong>${displayDate(entry.date)}</strong>
      ${booking ? caption("Booked " + bookingDate(booking)) : ""}
      ${button("open-follow", "View check-in", item.id + "/" + index, "sr-link")}
    </div>
    <div>${item.agreement && item.agreement !== summary.text ? caption(excerpt(item.agreement)) : ""}
      <p class="sr-digest-takeaway">${e(summary.text)}</p>
    </div>
  </article>`;
}

// Only show a confirmed booking that is still current and belongs to the immediately following season.
function nextBookings({ seasons, scheduled, season, nextNotes }) {
  const next = nextSeason([...seasons.values()], season);
  if (!next) return [];
  return scheduled.filter(item => {
    if (!item.id || item.status !== "open" || item.seasonId !== next.id || nextNotes.has(item.reflectionId)) return false;
    const carried = item.carriedFromSeasonId === season.id;
    if (item.cadence === "matches-5") {
      return carried && Number.isSafeInteger(item.nextMatch) && item.nextMatch > 0 && item.nextMatch % 5 === 0;
    }
    const last = item.history.at(-1);
    const booked = last?.seasonId === season.id && last.nextSeasonId === next.id &&
      ["keep", "adjust"].includes(last.decision) && last.nextDate === item.dueDate;
    return (carried || booked) && item.dueDate >= next.startsOn && item.dueDate <= next.endsOn;
  }).sort((a, b) => {
    if (a.cadence === "matches-5") return b.cadence === "matches-5" ? a.nextMatch - b.nextMatch : 1;
    return b.cadence === "matches-5" ? -1 : a.dueDate.localeCompare(b.dueDate);
  });
}

function topic(title, notes, context) {
  const lessons = title === "Lessons learned";
  const entries = notes.filter(note => lessons ? note.lesson : note.direction === title);
  const checks = context.selected.filter(check => check.summary.topic === title);
  const bookings = title === "Next season" ? [...context.bookings] : [];
  if (!entries.length && !bookings.length && !checks.length) return emptyTopic(title);
  const rows = entries.map(note => ({
    date: note.date, preview: lessons ? ["Latest lesson", note.lesson]
      : note.decision ? ["Decision", note.decision] : ["Reflection", note.text],
    html: lessons ? savedLesson(note) : reflection(note, context),
  }));
  // Show a confirmed booking once, alongside its most recent selected check-in.
  for (const check of checks) {
    const index = bookings.findIndex(item => item === check.item || item.previousFollowId === check.item.id);
    const booking = index < 0 ? null : bookings.splice(index, 1)[0];
    rows.push({ date: check.entry.date, preview: [lessons ? "Latest lesson" : "Check-in", check.summary.text],
      html: selectedCheckIn(check, booking) });
  }
  rows.sort((a, b) => b.date.localeCompare(a.date));
  const preview = rows[0]?.preview || ["Booked " + bookingDate(bookings[0]), bookings[0].agreement];
  const totals = lessons ? [count(rows.length, "lesson")] : [
    entries.length && count(entries.length, "reflection"), checks.length && count(checks.length, "check-in"),
    bookings.length && count(bookings.length, "follow-up"),
  ];
  const booked = bookings.map(item => `<article class="sr-digest-note">
    <div class="sr-digest-source"><strong>${e(bookingDate(item))}</strong>
      ${button("open-follow", "View follow-up", item.id, "sr-link")}</div>
    <p>${e(item.agreement)}</p></article>`).join("");
  return group(title, preview, totals.filter(Boolean).join(" · "), rows.map(row => row.html).join("") + booked, true);
}

function agreements(items, context) {
  if (!items.length) return "";
  items.sort((a, b) => b.checks.at(-1).entry.date.localeCompare(a.checks.at(-1).entry.date));
  const effect = latestEffect(items.flatMap(f => f.checks));
  const lead = effect ? ["Recorded effect", effect.effect] : ["Action", items[0].checks.at(-1).entry.action];
  const rows = items.map(f => `<article class="sr-digest-note">
    <div class="sr-digest-source">
      <strong>${e(f.item.category || "Agreement")}</strong>
      ${caption(context.seasons.get(f.item.sourceSeasonId).label, f.item.contact)}
      ${button("open-follow", "View follow-up", f.item.id + "/" + f.checks.at(-1).index, "sr-link")}
    </div>
    <div><strong>${e(f.item.agreement)}</strong>${timeline(f, context, false)}</div>
  </article>`);
  return group("From season reflection", lead, count(items.length, "agreement"), rows.join(""));
}

// A note keeps its full timeline. Explicit takeaways belong to the season of
// the check-in, even if the original or the next appointment is in another year.
function collectFollowUps(model, season, seasons, originals, active, linked) {
  const confirmed = [], selected = [], scheduled = [];
  for (const item of model.followUps) {
    if (!inReviewScope(model, item) || item.archivedAt || !seasons.has(item.seasonId) || !seasons.has(item.sourceSeasonId)) continue;
    if (item.reflectionId) {
      if (active.get(item.reflectionId)?.seasonId !== item.sourceSeasonId) continue;
    } else if (!item.blockIds?.length || !originals.has(item.sourceSeasonId)) continue;
    const checks = checkIns(model, item, seasons);
    const current = checks.filter(check => check.season.id === season.id);
    const chosen = current.filter(check => check.summary);
    for (const check of chosen) selected.push({ ...check, item });
    if (item.reflectionId) {
      linked.get(item.reflectionId)?.push({ item, checks });
      if (!linked.has(item.reflectionId) && !chosen.length && item.carriedFromSeasonId !== season.id) continue;
    } else {
      // Tagged entries already link to the full check-in. Keep untagged results in their usual group.
      const remaining = current.filter(check => !check.summary);
      if (remaining.length) confirmed.push({ item, checks: remaining });
    }
    if (item.carriedFromSeasonId === season.id || current.at(-1)?.index === item.history.length - 1) scheduled.push(item);
  }
  selected.sort((a, b) => b.entry.date.localeCompare(a.entry.date) ||
    (b.entry.createdAt || "").localeCompare(a.entry.createdAt || "") || b.index - a.index);
  return { confirmed, selected, scheduled };
}

export function renderSeasonSummary({ model, season, parsed }, actions = "") {
  if (!model || !inReviewScope(model, season)) return "";
  const seasons = new Map(model.seasons.filter(s => inReviewScope(model, s)).map(s => [s.id, s]));
  if (!seasons.has(season.id)) return "";
  const active = new Map(model.reflections.filter(n => inReviewScope(model, n) && !n.archivedAt).map(n => [n.id, n]));
  const notes = [...active.values()].filter(note => note.seasonId === season.id)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || "").localeCompare(a.createdAt || ""));
  const linked = new Map(notes.map(note => [note.id, []]));
  const originals = new Set(originalsOf(model).filter(doc => inReviewScope(model, doc) && !doc.archivedAt).map(doc => doc.seasonId));
  const { confirmed, selected, scheduled } = collectFollowUps(model, season, seasons, originals, active, linked);
  const nextNotes = new Set(notes.filter(n => n.direction === "Next season").map(n => n.id));
  const bookings = nextBookings({ seasons, scheduled, season: seasons.get(season.id), nextNotes });
  if (!notes.length && !confirmed.length && !selected.length && !bookings.length) return "";
  const context = { model, linked, seasons, selected, bookings, idpEnabled: model.idpEnabled,
    parsed: originals.has(season.id) && (!model.document || model.document.seasonId === season.id) ? parsed : null };
  const sections = summaryTopics.map(title => topic(title, notes, context)).join("");
  return `<section class="sr-panel sr-digest">
    <div class="sr-between">
      <h2>Season Summary</h2>
      ${caption(seasons.get(season.id).label, notes.length && count(notes.length, "reflection"),
        selected.length && count(selected.length, "selected check-in"))}
      ${actions}
    </div>
    ${sections}${byCategory(notes, context)}${agreements(confirmed, context)}
  </section>`;
}
