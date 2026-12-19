import { categories, sources } from "./domain.mjs";
import { renderDocument } from "./document.mjs";
import { areaLabel, areas, button, caption, displayDate, e, includesYear, originNote,
  seasonDates, seasonLabel, select, sourceBlocks, targetSeasons } from "./ui.mjs";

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
  const home = model.seasons.find(s => s.id === state.homeSeasonId);
  return `<div class="sr-between sr-navigation">
    <nav aria-label="Season Review">${Object.entries(pages).map(([key, label]) =>
      `<button type="button" data-sr-action="page" data-ref="${key}" ${page === key ? 'aria-current="page"' : ""}>${label}</button>`
    ).join("")}</nav>
    ${season ? button("add", "Add Reflection", "", "sr-primary") : ""}
  </div>
  <p role="status" data-sr-message tabindex="-1"></p>
  <div class="sr-content" tabindex="-1">
    ${home && season && home.id !== season.id ? `<div>${button("back", "Back to " + home.label, "", "sr-link")}</div>` : ""}
    ${!season ? noSeason(model) : ({ overview, reflections, follow })[page](state)}</div>`;
}

function noSeason(model) {
  return `<section class="sr-panel"><h2>Choose a season</h2><p>${model.seasons.length ?
    "Select a season on Home, then reopen Season Review." : "Set up a season for this team on Home, then reopen Season Review."}</p></section>`;
}

function agenda({ model, season }) {
  return model.followUps.filter(item => item.seasonId === season.id && item.status === "open")
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

function overview(state) {
  const { model, season, parsed, selected } = state;
  const active = agenda(state).slice(0, 3);
  const notes = model.reflections.filter(n => !n.archivedAt && n.seasonId === season.id)
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 3);
  const showDocument = parsed && model.document.seasonId === season.id;
  return `<div class="sr-grid">
    <section class="sr-panel"><div class="sr-between">
      <h2>Next conversations</h2>${button("page", "All follow-ups", "follow", "sr-link")}</div>
      ${active.map(item => `<div class="sr-row sr-between"><div class="sr-grow">
        ${due(item, state.today)}<p class="sr-summary">${e(item.agreement)}</p>${caption(item.contact)}</div>
        ${button("checkin", "Check in", item.id)}</div>`).join("") || empty("No check-ins scheduled.")}</section>
    <section class="sr-panel"><div class="sr-between">
      <h2>Latest reflections</h2>${button("page", "View all", "reflections", "sr-link")}</div>
      ${notes.map(n => `<button type="button" class="sr-row sr-note" data-sr-action="note" data-ref="${e(n.id)}">
        ${caption(displayDate(n.date), n.category, areaLabel(parsed, n.area))}<span class="sr-summary">${e(n.text)}</span>
      </button>`).join("") || empty("Add a short note while it’s fresh. You can organise it later.")}</section>
    </div>
    ${showDocument ? `<section class="sr-panel sr-original"><div class="sr-between">
      <div><h2>Season reflection</h2>${caption("Original", displayDate(model.document.createdAt), "Read only")}</div>
      ${button("jump", "Go to checklist", parsed.checklist[0]?.id, "sr-link")}</div>
      <p class="sr-help">Select passages or checklist items to plan a follow-up. Only confirmed items carry over.</p>
      ${renderDocument(parsed, { selectable: true, selected: [...selected] })}
      </section><div class="sr-selection" data-sr-selection ${selected.size ? "" : "hidden"}>${selectionBar(state)}</div>`
      : invitation(model, season)}`;
}

export function selectionBar({ model, selected }) {
  return `<strong>${selected.size} selected</strong>${button("clear", "Clear")}
    ${targetSeasons(model).length ? button("activate", "Follow up in 2027", "", "sr-primary")
      : "<span>Add the 2027 season on Home first.</span>"}`;
}

function invitation(model, season) {
  if (model.document) return `<div class="sr-panel sr-between"><h2>Previous season reflection</h2>
    ${button("original", "Open " + seasonLabel(model, model.document.seasonId))}</div>`;
  if (!includesYear(season, "2026")) return `<div class="sr-panel"><h2>2026 reflection</h2>
    ${empty("Choose the 2026 season on Home to preview your original reflection.")}</div>`;
  return `<section class="sr-panel sr-import"><div class="sr-between"><div class="sr-grow">
    <h2>Preview your 2026 reflection</h2>
    <p>Choose the Markdown file. Only Part B will appear, and it stays on this device until you confirm.</p>
    </div>${button("choose", "Choose file")}<input type="file" accept=".md,text/markdown" aria-label="Season reflection file" hidden></div></section>`;
}

function empty(message) {
  return `<p class="sr-empty">${message}</p>`;
}

function reflections(state) {
  const { parsed, filters } = state;
  return `<section class="sr-panel">
    <div class="sr-filters" data-sr-filters>
      <label>Search<input name="search" type="search" autocomplete="off" value="${e(filters.search)}" placeholder="Find a reflection"></label>
      ${select("area", "Area", areas(parsed), filters.area, "All areas")}
      ${select("category", "Category", categories, filters.category, "All categories")}
      ${select("source", "Source", sources, filters.source, "All sources")}
      ${select("archive", "Show", [["active", "Active"], ["archived", "Archived"]], filters.archive)}
    </div>
    <div data-sr-results>${reflectionList(state)}</div></section>`;
}

export function reflectionList({ model, season, parsed, filters }) {
  const query = (filters.search || "").trim().toLowerCase();
  const notes = model.reflections.filter(n => n.seasonId === season.id &&
    !!n.archivedAt === (filters.archive === "archived") && ["area", "category", "source"].every(k => !filters[k] || filters[k] === n[k]) &&
    [n.text, n.source, n.category, areaLabel(parsed, n.area)].join(" ").toLowerCase().includes(query)
  ).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  return notes.map(n => `<article class="sr-row">${caption(displayDate(n.date), areaLabel(parsed, n.area), n.category, n.source)}
    <p>${e(n.text)}</p>
    <div class="sr-tools">${n.idp ? button("idp", "Open IDP focus", n.id, "sr-link") : ""}
    ${n.archivedAt ? "" : button("note", "Edit", n.id) + button("from-note", "Follow up", n.id) +
      button("archive", "Archive", n.id, "sr-link")}</div>
  </article>`).join("") || empty("No reflections to show.");
}

function due(item, today) {
  const late = item.dueDate < today;
  return `<small class="${late ? "sr-late" : "sr-date"}">${late ? "Overdue · " : item.dueDate === today ? "Today · " : ""}${displayDate(item.dueDate)}</small>`;
}

function follow(state) {
  const open = agenda(state);
  const closed = state.model.followUps.filter(f => f.seasonId === state.season.id && f.status === "closed")
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return `<section class="sr-panel"><h2>Next conversations</h2>
      ${open.map(f => followRow(state, f)).join("") || empty("Nothing scheduled. Choose a point from the season reflection or a note.")}
    </section>
    <section class="sr-panel"><h2>Closed</h2>
      ${closed.map(f => followRow(state, f)).join("") || empty("No closed follow-ups.")}</section>`;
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

function followRow({ model, parsed, today }, item) {
  const note = originNote(model, item);
  const blocks = sourceBlocks(parsed, item.blockIds);
  const open = item.status === "open";
  const last = item.history.at(-1);
  return `<article class="sr-row sr-follow">
    <div class="sr-between"><div class="sr-grow">
      ${caption(item.category, (item.sourceSeasonId === item.seasonId ? "Added in " : "From ") + seasonLabel(model, item.sourceSeasonId))}
      <h3>${e(item.agreement)}</h3>${item.contact ? caption("With", item.contact) : ""}
    </div>${open ? `<div class="sr-tools">${due(item, today)}${button("checkin", "Check in", item.id, "sr-primary")}</div>` : ""}</div>
    <div class="sr-tools">${note ? button("source-note", "View reflection", note.id, "sr-link") : ""}
      ${originLinks(parsed, blocks)}
    </div>
    ${last ? `<p class="sr-summary"><strong>Latest effect</strong> · ${e(last.effect || "Unknown")}</p>
      <details><summary>Check-in history (${item.history.length})</summary>
        ${item.history.map((entry, i) => `<div class="sr-row">
          ${caption(displayDate(entry.date), { keep: "Keep", adjust: "Adjust", close: "Close" }[entry.decision],
            entry.nextDate && "Next check-in " + displayDate(entry.nextDate))}
          <p><strong>Action</strong> · ${e(entry.action)}</p><p><strong>Effect</strong> · ${e(entry.effect || "Unknown")}</p>
          ${entry.link ? button("evidence", "Open IDP focus", item.id + "/" + i, "sr-link") : ""}
        </div>`).reverse().join("")}
      </details>` : ""}
  </article>`;
}
