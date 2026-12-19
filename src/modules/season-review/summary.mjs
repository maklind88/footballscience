import { categories, directions, originalsOf } from "./domain.mjs";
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

// Keep the original check-in index for IDP evidence, even when only one season is shown.
function checkIns(item, seasons, selectedId) {
  return item.history.map((entry, index) => ({ entry, index, season: seasons.get(entry.seasonId || item.seasonId) }))
    .filter(({ season }) => season && (!selectedId || season.id === selectedId));
}

function latestEffect(checks) {
  let latest;
  for (const { entry } of checks) {
    if (entry.effect && (!latest || entry.date >= latest.date)) latest = entry;
  }
  return latest;
}

// Keep changes to the schedule separate from observations. Neither moving a date nor closing implies an effect.
function timeline({ item, checks }, { seasons, idpEnabled }, showMoves) {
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
      if (!seasons.has(move.seasonId) || !seasons.has(move.nextSeasonId)) continue;
      events.push({ saved: move.createdAt, html: `<li class="sr-digest-move">
        ${caption(displayDate(move.createdAt), "Rescheduled", displayDate(move.scheduledFor) + " → " + displayDate(move.nextDate))}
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
  const hint = title === "Lessons learned" ? "Record what you learned in a reflection to see it here."
    : `Choose “${title}” when writing or editing a reflection.`;
  return group(title, ["", prompts[title]], "", `<p class="sr-digest-hint">${hint}</p>`, true);
}

// Lessons are a short index. The complete decision and its timeline stay together in one place.
function lessons(notes) {
  const entries = notes.filter(note => note.lesson);
  if (!entries.length) return emptyTopic("Lessons learned");
  const body = entries.map(note => `<article class="sr-digest-note">
    <div class="sr-digest-source"><strong>${displayDate(note.date)}</strong>
      ${button("search-note", "View reflection", note.id, "sr-link")}</div>
    <p>${e(excerpt(note.lesson))}</p></article>`).join("");
  return group("Lessons learned", ["Latest lesson", entries[0].lesson], count(entries.length, "lesson"), body, true);
}

// Only show a confirmed booking that is still current and belongs to the immediately following season.
function nextBookings({ seasons, linked, confirmed, season, nextNotes }) {
  const future = [...seasons.values()].filter(s => s.startsOn > season.endsOn)
    .sort((a, b) => a.startsOn.localeCompare(b.startsOn));
  const next = future[0];
  if (!next || future[1]?.startsOn === next.startsOn) return [];
  return [...confirmed, ...[...linked.values()].flat()].filter(({ item }) => {
    const last = item.history.at(-1);
    return item.id && item.status === "open" && item.seasonId === next.id && last?.seasonId === season.id &&
      last.nextSeasonId === next.id && ["keep", "adjust"].includes(last.decision) && last.nextDate === item.dueDate &&
      item.dueDate >= next.startsOn && item.dueDate <= next.endsOn && !nextNotes.has(item.reflectionId);
  }).map(({ item }) => item).sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

function topic(title, notes, context) {
  if (title === "Lessons learned") return lessons(notes);
  const entries = notes.filter(note => note.direction === title);
  const bookings = title === "Next season"
    ? nextBookings({ ...context, nextNotes: new Set(entries.map(n => n.id)) }) : [];
  if (!entries.length && !bookings.length) return emptyTopic(title);
  const first = entries[0];
  const preview = first ? (first.decision ? ["Decision", first.decision] : ["Reflection", first.text])
    : ["Booked " + displayDate(bookings[0].dueDate), bookings[0].agreement];
  const totals = [entries.length && count(entries.length, "reflection"), bookings.length && count(bookings.length, "follow-up")];
  const booked = bookings.map(item => `<article class="sr-digest-note">
    <div class="sr-digest-source"><strong>${displayDate(item.dueDate)}</strong>
      ${button("open-follow", "View follow-up", item.id, "sr-link")}</div>
    <p>${e(item.agreement)}</p></article>`).join("");
  return group(title, preview, totals.filter(Boolean).join(" · "),
    entries.map(note => reflection(note, context)).join("") + booked, true);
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

// Only an explicit link to an active reflection can bring later results into its original season.
// Document agreements contribute check-ins from the selected season only, never the original passages.
export function renderSeasonSummary({ model, season, parsed }) {
  if (!model?.actorId || !model.clubId || !model.teamId || !season) return "";
  const seasons = new Map(model.seasons.map(s => [s.id, s]));
  if (!seasons.has(season.id)) return "";
  const notes = model.reflections.filter(note => !note.archivedAt && note.seasonId === season.id)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || "").localeCompare(a.createdAt || ""));
  const linked = new Map(notes.map(note => [note.id, []]));
  const originals = new Set(originalsOf(model).map(doc => doc.seasonId));
  const confirmed = [];
  for (const item of model.followUps) {
    if (item.archivedAt || !seasons.has(item.seasonId) || !seasons.has(item.sourceSeasonId)) continue;
    if (item.reflectionId) {
      if (item.sourceSeasonId === season.id && linked.has(item.reflectionId)) {
        linked.get(item.reflectionId).push({ item, checks: checkIns(item, seasons) });
      }
    } else if (item.blockIds?.length && originals.has(item.sourceSeasonId)) {
      const checks = checkIns(item, seasons, season.id);
      if (checks.length) confirmed.push({ item, checks });
    }
  }
  if (!notes.length && !confirmed.length) return "";
  const context = { linked, seasons, season: seasons.get(season.id), confirmed, idpEnabled: model.idpEnabled,
    parsed: originals.has(season.id) && (!model.document || model.document.seasonId === season.id) ? parsed : null };
  const sections = Object.keys(prompts).map(title => topic(title, notes, context)).join("");
  return `<section class="sr-panel sr-digest">
    <div class="sr-between">
      <h2>Season Summary</h2>
      ${caption(seasons.get(season.id).label, notes.length && count(notes.length, "reflection"))}
    </div>
    ${sections}${byCategory(notes, context)}${agreements(confirmed, context)}
  </section>`;
}
