import { categories } from "./domain.mjs";
import { areaLabel, button, caption, displayDate, e } from "./ui.mjs";

const count = (n, word) => n + " " + word + (n === 1 ? "" : "s");

function excerpt(text) {
  return text.length <= 180 ? text : Array.from(text).slice(0, 179).join("").trimEnd() + "…";
}

// Use the coach's own words. A check-in or a closed follow-up alone says nothing about its effect.
function highlight(notes) {
  const lesson = notes.find(n => n.lesson);
  if (lesson) return ["Latest lesson", lesson.lesson];
  const decision = notes.find(n => n.decision);
  if (decision) return ["Latest decision", decision.decision];
  const [recent] = notes;
  return [recent.source || "Reflection", recent.text];
}

function line(label, value) {
  return value ? `<dt>${e(label)}</dt><dd>${e(value)}</dd>` : "";
}

function followUp(item, seasons, idpEnabled) {
  const checks = item.history.map((entry, index) => {
    const season = seasons.get(entry.seasonId || item.seasonId);
    if (!season) return "";
    const decision = { keep: "Keep", adjust: "Adjust", close: "Close" }[entry.decision];
    return `<li>
      ${caption(displayDate(entry.date), season.label, decision)}
      <dl>${line("Action", entry.action)}${line("Effect", entry.effect || "Unknown")}</dl>
      ${idpEnabled && entry.link ? button("evidence", "Open IDP focus", item.id + "/" + index, "sr-link") : ""}
    </li>`;
  }).filter(Boolean);
  const next = item.status === "closed" ? "Closed" : "Next check-in " + displayDate(item.dueDate);
  return `<details class="sr-digest-follow">
    <summary>${e(seasons.get(item.seasonId).label)} · ${count(checks.length, "check-in")} · ${e(next)}</summary>
    <dl>${line("Agreement", item.agreement)}${line("With", item.contact)}</dl>
    ${checks.length ? `<ol>${checks.join("")}</ol>` : ""}
  </details>`;
}

function reflection(note, context) {
  const { parsed, linked, seasons, idpEnabled } = context;
  const followUps = linked.get(note.id) || [];
  return `<article class="sr-digest-note">
    <div class="sr-digest-source">
      <strong>${displayDate(note.date)}</strong>
      ${caption(note.source, areaLabel(parsed, note.area))}
      ${button("source-note", "View reflection", note.id, "sr-link")}
    </div>
    <div>
      <dl>
        ${line("Reflection", excerpt(note.text))}
        ${line("Decision", note.decision)}
        ${line("Why", note.rationale)}
        ${line("Lesson", note.lesson)}
      </dl>
      ${followUps.map(f => followUp(f, seasons, idpEnabled)).join("")}
    </div>
  </article>`;
}

function group(category, notes, context) {
  if (!notes.length) return "";
  const [label, text] = highlight(notes);
  return `<details class="sr-digest-group">
    <summary>
      <strong>${e(category || "Uncategorised")}</strong>
      <span class="sr-digest-lead"><span>${e(label)}</span> ${e(excerpt(text))}</span>
      <small>${count(notes.length, "reflection")}</small>
    </summary>
    ${notes.map(note => reflection(note, context)).join("")}
  </details>`;
}

// Rebuild from the verified workspace snapshot. Only explicit links can bring later results into this season.
export function renderSeasonSummary({ model, season, parsed }) {
  if (!model?.actorId || !model.clubId || !model.teamId || !season) return "";
  const seasons = new Map(model.seasons.map(s => [s.id, s]));
  if (!seasons.has(season.id)) return "";
  const notes = model.reflections.filter(note => !note.archivedAt && note.seasonId === season.id)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt || "").localeCompare(a.createdAt || ""));
  const linked = new Map();
  for (const item of model.followUps) {
    if (!item.reflectionId || item.sourceSeasonId !== season.id || !seasons.has(item.seasonId)) continue;
    if (!linked.has(item.reflectionId)) linked.set(item.reflectionId, []);
    linked.get(item.reflectionId).push(item);
  }
  const context = { linked, seasons, idpEnabled: model.idpEnabled,
    parsed: model.document?.seasonId === season.id ? parsed : null };
  const sections = [...categories, ""].map(category =>
    group(category, notes.filter(n => (n.category || "") === category), context)).join("");
  return `<section class="sr-panel sr-digest">
    <div class="sr-between">
      <h2>Season Summary</h2>
      ${caption(seasons.get(season.id).label, notes.length && count(notes.length, "reflection"))}
    </div>
    ${sections || `<p class="sr-empty">Start with one sentence in Add Reflection. As the season unfolds, record what you decided, why and what changed.</p>`}
  </section>`;
}
