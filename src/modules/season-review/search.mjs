import { categories, sources, originalsOf, inReviewScope as inScope } from "./domain.mjs";
import { savedSummary } from "./summary.mjs";
import { areaLabel, areas, button, caption, displayDate, e, select, targetSeasons } from "./ui.mjs";

const pageSize = 10;
const noteFields = { text: "Reflection", decision: "Decision", rationale: "Why", lesson: "Lesson" };
const blockLabels = { heading: "Heading", check: "Checklist", table: "Table" };
const filterKeys = ["area", "category", "source"];

// Use only the verified, in-memory snapshot. No second index or search history.
function context({ model, season, parsed, parsedBySeason, filters }) {
  if (!model || !inScope(model, season)) return null;
  const seasons = new Map(model.seasons.filter(s => inScope(model, s)).map(s => [s.id, s]));
  if (!seasons.has(season.id)) return null;
  const originals = new Map();
  const query = (filters.search || "").trim().normalize().toLowerCase();
  let hasOriginal = false;
  for (const doc of originalsOf(model)) {
    if (!inScope(model, doc) || doc.archivedAt || !seasons.has(doc.seasonId)) continue;
    hasOriginal = true;
    if (!query) continue;
    const data = parsedBySeason ? parsedBySeason.get(doc.seasonId) : parsed;
    if (data) originals.set(doc.seasonId, data);
  }
  return {
    model, season, filters, seasons, originals, hasOriginal, query,
    visible: id => seasons.has(id) && (filters.allSeasons || id === season.id),
  };
}

export function reflections(state, empty) {
  const scope = context(state);
  if (!scope) return "";
  const { model, filters, seasons, season } = scope;
  const filtered = filterKeys.some(key => filters[key]) || filters.archive === "archived";
  const finding = !!(filters.search || filters.allSeasons || filtered);
  const searchable = !empty || model.reflections.some(n => inScope(model, n)) ||
    model.followUps.some(f => inScope(model, f)) || scope.hasOriginal;
  const legacy = model.reflections.some(note => inScope(model, note) && (note.area || note.category || note.source));
  return `<section class="sr-panel sr-search">
    <div class="sr-between sr-journal-head">
      <h2>${e(season.label)}</h2>
      ${searchable ? `<button type="button" class="sr-link" data-sr-action="find" aria-expanded="${finding}" aria-controls="sr-find">
        <svg viewBox="0 0 24 24" aria-hidden="true" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2">
        <circle cx="10.5" cy="10.5" r="7"></circle><path d="M16 16l5 5"></path></svg>Search</button>` : ""}
    </div>
    <div id="sr-find" data-sr-filters ${finding ? "" : "hidden"}>
      <div class="sr-search-bar">
        <label>Search<input name="search" type="search" autocomplete="off" spellcheck="false"
          value="${e(filters.search)}" placeholder="Reflections, decisions, follow-ups…"></label>
        ${seasons.size > 1 ? `<label class="sr-all-seasons">
          <input type="checkbox" name="allSeasons" ${filters.allSeasons ? "checked" : ""}> Search across seasons</label>` : ""}
      </div>
      <details ${filtered ? "open" : ""}>
        <summary>Filters</summary>
        <div class="sr-filters">
          ${legacy ? ` ${select("area", "Area", areas(), filters.area, "All areas")}
            ${select("category", "Category", categories, filters.category, "All categories")}
            ${select("source", "Source", sources, filters.source, "All sources")}` : ""}
          ${select("archive", "Show", [["active", "Active"], ["archived", "Archived"]], filters.archive)}
        </div>
      </details>
    </div>
    ${empty ? `<div class="sr-first-note">
      <svg viewBox="0 0 32 32" width="46" height="46" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.55" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 6V4H6a2 2 0 0 0-2 2v20a2 2 0 0 0 2 2h17a2 2 0 0 0 2-2v-9M9 4v24"/>
        <path d="M14 21l1-5L26 5a2.7 2.7 0 0 1 4 4L19 20zM24 7l4 4"/>
      </svg>
      <h3>What’s worth remembering?</h3>
      <p>Jot down a thought from training, a match or a conversation.</p>
      ${button("add", "Add Reflection", "", "sr-primary")}
    </div>` : ""}
    <div data-sr-results tabindex="-1" role="region" aria-label="Search results">${renderResults(scope)}</div>
  </section>`;
}

export function reflectionList(state) {
  const scope = context(state);
  return scope ? renderResults(scope) : "";
}

// Keep the match in view even when it falls near the end of a long passage.
function findMatch(fields, query) {
  for (const [label, value] of Object.entries(fields)) {
    if (!value) continue;
    const text = value.normalize();
    const start = text.toLowerCase().indexOf(query);
    if (start !== -1) return { label, text, start };
  }
}

function excerpt({ text, start }, query) {
  const from = Math.max(0, start - 75);
  const end = start + query.length;
  const to = Math.max(from + 200, end + 50);
  return (from ? "…" : "") + e(text.slice(from, start)) +
    "<mark>" + e(text.slice(start, end)) + "</mark>" +
    e(text.slice(end, to)) + (to < text.length ? "…" : "");
}

function noteHits(scope, note, hits) {
  const { query, filters, seasons, model } = scope;
  if (!scope.visible(note.seasonId) || Boolean(note.archivedAt) !== (filters.archive === "archived")) return;
  const seen = new Set();
  function add(version, revision) {
    if (!inScope(model, version) || filterKeys.some(k => filters[k] && filters[k] !== version[k])) return;
    let match;
    if (query) {
      const fields = Object.fromEntries(Object.entries(noteFields).map(([key, label]) => [label, version[key]]));
      match = findMatch({ ...fields, Direction: version.direction, Category: version.category, Source: version.source,
        Area: areaLabel(version.area), Season: seasons.get(note.seasonId).label }, query);
      if (!match || seen.has(match.text)) return;
      seen.add(match.text);
    }
    hits.push({ note, version, revision, match, seasonId: note.seasonId,
      date: revision === undefined ? note.date : (version.updatedAt || version.date).slice(0, 10), saved: version.createdAt });
  }
  add(note);
  // Skip unchanged matches repeated by unrelated edits, keeping the latest matching version.
  if (query && note.revisions) {
    for (let i = note.revisions.length - 1; i >= 0; i--) add(note.revisions[i], i);
  }
}

function originalHits(scope, hits) {
  for (const [id, original] of scope.originals) collectBlocks(scope, id, original, hits);
}

function collectBlocks(scope, documentId, original, hits) {
  const { query, filters } = scope;
  if (!original || !scope.visible(documentId) || filters.source || filters.category) return;
  const area = filters.area && original.areas[Number(filters.area) - 1];
  if (filters.area && !area) return;
  for (const block of original.blocks) {
    if (area && area !== block.area) continue;
    const match = findMatch({ [blockLabels[block.kind] || "Passage"]: block.text }, query);
    if (match) hits.push({ block, match, seasonId: documentId });
  }
}

function followHits(scope, item, notes, hits) {
  const { seasons, visible, query, model, filters } = scope;
  const original = scope.originals.get(item.sourceSeasonId);
  if (!inScope(model, item) || item.archivedAt || !seasons.has(item.seasonId) || !seasons.has(item.sourceSeasonId)) return;
  const note = notes.get(item.reflectionId);
  if (item.reflectionId && (!note || note.archivedAt || note.seasonId !== item.sourceSeasonId)) return;
  if (!item.reflectionId && (!original || !item.blockIds?.length)) return;
  if (filters.source && filters.source !== note?.source) return;
  if (filters.category && filters.category !== (item.category || note?.category)) return;
  if (filters.area && (note ? filters.area !== note.area : !original.blocks.some(block =>
    item.blockIds.includes(block.id) && block.area && block.area === original.areas[Number(filters.area) - 1]))) return;

  const agreement = findMatch({ Agreement: item.agreement, Focus: item.focus, With: item.contact }, query);
  const current = visible(item.seasonId);
  if (current && agreement) {
    hits.push({ item, seasonId: item.seasonId, match: agreement, date: item.dueDate || item.history.at(-1)?.date });
  }
  let earlier = !current && agreement;
  item.history.forEach((record, index) => {
    const seasonId = record.seasonId || item.seasonId;
    if (!inScope(model, record) || record.archivedAt || !visible(seasonId)) return;
    // A continued agreement remains discoverable in the season it was checked in.
    if (earlier) {
      hits.push({ item, index, seasonId, match: agreement, date: record.scheduledFor || record.date });
      earlier = false;
    }
    const summary = savedSummary(model, record);
    const match = findMatch({
      ...(summary && { [summary.topic]: summary.text, "Season Summary": summary.topic }),
      Action: record.action, Effect: record.effect, Why: record.rationale, "Next time": record.nextFocus,
      Decision: record.decision,
    }, query);
    if (match) hits.push({ item, index, seasonId, match, date: record.date });
  });
  if (earlier) {
    const move = item.reschedules?.find(r => inScope(model, r) && visible(r.seasonId));
    if (move) hits.push({ item, seasonId: move.seasonId, match: agreement, date: move.scheduledFor });
  }
}

function collect(scope) {
  const { model, query, filters, seasons } = scope;
  const notes = new Map(model.reflections.filter(n => inScope(model, n)).map(n => [n.id, n]));
  const hits = [];
  for (const note of notes.values()) noteHits(scope, note, hits);
  if (query && filters.archive !== "archived") {
    originalHits(scope, hits);
    for (const item of model.followUps) followHits(scope, item, notes, hits);
  }
  return hits.sort((a, b) => seasons.get(b.seasonId).startsOn.localeCompare(seasons.get(a.seasonId).startsOn)
    || (b.date || "").localeCompare(a.date || "") || (b.saved || "").localeCompare(a.saved || ""));
}

function noteActions({ model, season, seasons, query }, { note, revision }) {
  if (revision !== undefined) {
    return `<button type="button" data-sr-action="search-note" data-ref="${e(note.id)}"
      data-revision="${revision}">Open reflection</button>`;
  }
  const open = query ? button("search-note", "Open reflection", note.id) : "";
  const focus = model.idpEnabled && note.idp ? button("idp", "Open IDP focus", note.id, "sr-link") : "";
  if (note.seasonId !== season.id) {
    return open + (query ? "" : button("open-season", "Open " + seasons.get(note.seasonId).label, note.seasonId)) + focus;
  }
  if (note.archivedAt) return open + focus;
  return open + button("note", "Edit", note.id) +
    (targetSeasons(model, note).length ? button("from-note", "Follow up", note.id) : "") +
    button("archive", "Archive", note.id, "sr-link") + focus;
}

function preview(text) {
  const plain = text.replace(/\s+/g, " ");
  return `<p class="sr-summary">${e(plain.length > 200 ? Array.from(plain).slice(0, 199).join("") + "…" : plain)}</p>`;
}

function contents({ version, item, match }, query) {
  const lead = version ? version.text : item?.agreement;
  const context = lead && !["Reflection", "Agreement"].includes(match.label) ? preview(lead) : "";
  return context + `<p><strong>${e(match.label)}</strong> · ${excerpt(match, query)}</p>`;
}

function renderRow(scope, hit) {
  const { note, version, revision, item, index, block, date, seasonId, match } = hit;
  const seasonLabel = scope.filters.allSeasons && scope.seasons.get(seasonId).label;
  let metadata, actions;
  if (note) {
    metadata = caption(seasonLabel, revision !== undefined && "Earlier version", displayDate(date),
      areaLabel(version.area), version.direction, version.category, version.source, note.archivedAt && "Archived");
    actions = noteActions(scope, hit);
  } else if (block) {
    metadata = caption(seasonLabel, "Original reflection", block.kind !== "heading" && block.area);
    actions = button("search-block", "Open original", scope.model.documents ? seasonId + "/" + block.id : block.id);
  } else {
    metadata = caption(seasonLabel, "Follow-up", displayDate(date), item.category);
    actions = button("search-follow", "Open follow-up", index === undefined ? item.id : item.id + "/" + index);
  }
  if (note && !scope.query) {
    const extra = ["decision", "rationale", "lesson"].map(key => note[key] ?
      `<p><strong>${noteFields[key]}</strong> · ${e(note[key])}</p>` : "").join("");
    return `<article class="sr-row sr-journal-note"><details>
      <summary><span class="sr-note-date">${caption(seasonLabel, displayDate(date))}</span>
        <span class="sr-entry-text">${e(note.text)}</span></summary>
      <div class="sr-note-body">
        ${note.direction || note.category || note.source || note.area || note.archivedAt
          ? caption(note.direction, note.category, note.source, areaLabel(note.area), note.archivedAt && "Archived") : ""}
        ${extra}${actions ? `<div class="sr-tools">${actions}</div>` : ""}
      </div></details></article>`;
  }
  return `<article class="sr-row">${metadata}${contents(hit, scope.query)}
    ${actions ? `<div class="sr-tools">${actions}</div>` : ""}</article>`;
}

function renderResults(scope) {
  const { query, filters, seasons } = scope;
  const hits = collect(scope);
  const pages = Math.ceil(hits.length / pageSize);
  const page = Math.max(1, Math.min(Number(filters.page) || 1, pages));
  const start = (page - 1) * pageSize;
  const noun = query ? "match" + (hits.length === 1 ? "" : "es") : "reflection" + (hits.length === 1 ? "" : "s");
  const hint = query && !filters.allSeasons && seasons.size > 1 ? " Turn on Search across seasons to look further back." : "";
  if (!hits.length && !query && !filters.allSeasons && !filterKeys.some(k => filters[k]) && filters.archive !== "archived") return "";
  const count = hits.length ? hits.length + " " + noun : "No " + noun + "." + hint;
  const active = [areaLabel(filters.area), filters.category, filters.source,
    filters.archive === "archived" && "Archived"];
  const showCount = query || filters.allSeasons || active.some(Boolean) || pages > 1;
  return `${showCount ? `<p role="status">${caption(count, ...active)}</p>` : ""}
    ${hits.slice(start, start + pageSize).map(hit => renderRow(scope, hit)).join("")}
    ${pages > 1 ? `<nav class="sr-between sr-search-pages" aria-label="Result pages">
      ${page > 1 ? button("search-page", "Previous", page - 1) : ""}
      ${caption("Page " + page + " of " + pages)}
      ${page < pages ? button("search-page", "Next", page + 1) : ""}
    </nav>` : ""}`;
}
