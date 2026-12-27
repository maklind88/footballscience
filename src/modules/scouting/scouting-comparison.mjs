import { expandComparisonSource, renderComparisonMetrics, renderComparisonPicker, setComparisonSource } from "./scouting-comparison-picker.mjs";
import { listIcon } from "./scouting-list-icons.mjs";

export function handleScoutingComparisonClick(event, deps = {}) {
  const target = event.target;
  if (target.closest("[data-open-scouting-comparison]")) {
    event.preventDefault();
    deps.openComparison?.();
    return true;
  }
  if (target.closest("[data-draft-scouting-comparison-report]")) {
    event.preventDefault();
    deps.openComparisonReportBuilder?.();
    return true;
  }
  const pick = target.closest("[data-scouting-compare-pick]");
  if (pick) {
    event.preventDefault();
    event.stopPropagation();
    deps.toggleComparisonPlayer?.(pick.dataset.scoutingComparePick, pick.dataset.scoutingCompareName);
    return true;
  }
  const root = deps.getWorkspaceRoot?.();
  const more = target.closest("[data-comparison-more]");
  if (more) {
    const index = root.querySelectorAll(".scouting-compare-favorites [data-add-scouting-comparison-player]").length;
    expandComparisonSource(deps.ensureState());
    deps.renderComparisonWorkspace({ preserveFocus: false });
    root.querySelectorAll(".scouting-compare-favorites [data-add-scouting-comparison-player]")[index]?.focus();
    return true;
  }
  const metricSummary = target.closest("[data-scouting-comparison-metric-summary], [data-compare-metrics-done]");
  if (metricSummary) {
    event.preventDefault();
    event.stopPropagation();
    const details = metricSummary.closest("[data-scouting-comparison-metric-details]");
    const open = !details?.hasAttribute("open");
    deps.setComparisonMetricMenuOpen(open);
    if (details) {
      if (open) {
        details.setAttribute("open", "");
        details.querySelector("input[type=search]")?.focus({ preventScroll: true });
      } else {
        details.removeAttribute("open");
        details.querySelector("summary")?.focus({ preventScroll: true });
      }
    }
    return true;
  }
  if (deps.getComparisonMetricMenuOpen() && !target.closest("[data-scouting-comparison-metric-details]")) {
    deps.setComparisonMetricMenuOpen(false);
    root?.querySelector("[data-scouting-comparison-metric-details]")?.removeAttribute("open");
  }
  const candidatesTrigger = target.closest("[data-toggle-scouting-comparison-candidates]");
  if (candidatesTrigger) {
    event.preventDefault();
    event.stopPropagation();
    const open = !deps.getComparisonCandidatesOpen();
    deps.setComparisonCandidatesOpen(open);
    if (open && deps.getComparisonPlayerSearchQuery()) {
      deps.queueComparisonPlayerSearch(deps.getComparisonPlayerSearchQuery());
      return true;
    }
    deps.renderComparisonWorkspace({ preserveFocus: true });
    return true;
  }
  const addPlayerTrigger = target.closest("[data-add-scouting-comparison-player]");
  if (addPlayerTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.addComparisonPlayer(addPlayerTrigger.dataset.addScoutingComparisonPlayer);
    return true;
  }
  const removePlayerTrigger = target.closest("[data-remove-scouting-comparison-player]");
  if (removePlayerTrigger) {
    event.preventDefault();
    event.stopPropagation();
    deps.removeComparisonPlayer(removePlayerTrigger.dataset.removeScoutingComparisonPlayer);
    return true;
  }
  const compareRecordTrigger = target.closest("[data-toggle-scouting-record-compare]");
  if (compareRecordTrigger) {
    event.stopPropagation();
    deps.toggleCompareRecord(compareRecordTrigger.dataset.toggleScoutingRecordCompare);
    return true;
  }
  const clearCompareTrigger = target.closest("[data-clear-scouting-compare-set]");
  if (clearCompareTrigger) {
    deps.clearCompareSet();
    return true;
  }
  const createCompareReportTrigger = target.closest("[data-create-scouting-compare-report]");
  if (createCompareReportTrigger) {
    deps.createCompareSetReport();
    return true;
  }
  return false;
}

export function handleScoutingComparisonInput(event, deps = {}) {
  const target = event.target;
  const metricSearchInput = target.closest("[data-scouting-comparison-metric-search]");
  if (metricSearchInput) {
    const filter = deps.normalizeText(metricSearchInput.value, 80).toLowerCase();
    deps.setComparisonMetricFilterQuery(metricSearchInput.value);
    const menu = metricSearchInput.closest(".scouting-compare-menu");
    let visible = 0;
    for (const label of menu.querySelectorAll("label")) {
      const text = label.textContent + " " + label.querySelector("input").value;
      label.hidden = !text.toLowerCase().includes(filter);
      if (!label.hidden) visible += 1;
    }
    menu.querySelector("[role=status]").hidden = visible > 0;
    return true;
  }
  const playerSearchInput = target.closest("[data-scouting-comparison-player-search]");
  if (playerSearchInput) {
    const picker = playerSearchInput.closest(".scouting-compare-picker");
    const cache = deps.queueComparisonPlayerSearch(playerSearchInput.value);
    if (cache?.status === "pending") {
      picker.querySelector(".scouting-compare-options")?.setAttribute("inert", "");
    }
    return true;
  }
  return false;
}

export function handleScoutingComparisonChange(event, deps = {}) {
  if (event.target.matches?.("[data-save-comparison-list]")) {
    const result = deps.addComparedPlayers(event.target.value);
    if (result.changed) {
      const root = deps.getWorkspaceRoot();
      const status = root.querySelector("[data-scouting-compare-status]");
      if (status) status.textContent = `Added ${result.count} to list`;
      root.querySelector("[data-save-comparison-list]")?.focus({ preventScroll: true });
    }
    return true;
  }
  const target = event.target;
  if (target.matches("[data-comparison-source]")) {
    setComparisonSource(deps.ensureState(), target.value);
    deps.renderComparisonWorkspace({ preserveFocus: true });
    return true;
  }
  const metricChoice = target.closest("[data-scouting-comparison-metric-checkbox]");
  if (metricChoice) {
    if (!deps.canEdit()) {
      return true;
    }
    deps.setComparisonMetricMenuOpen(true);
    const metricId = deps.normalizeText(metricChoice.value, 120);
    const lab = deps.getComparisonLab();
    const metricIds = new Set((lab.metricIds || []).map((item) => deps.normalizeText(item, 120)).filter(Boolean));
    if (metricId) {
      if (metricChoice.checked) {
        metricIds.add(metricId);
      } else {
        metricIds.delete(metricId);
      }
    }
    const nextMetricIds = Array.from(metricIds);
    deps.setComparisonLab({
      metricId: nextMetricIds[0] || "",
      metricIds: nextMetricIds,
      playerIds: lab.playerIds,
    });
    deps.renderComparisonWorkspace({ preserveFocus: true });
    return true;
  }
  return false;
}

function renderPlayerHeading({ id, record, label }, deps, solo = false) {
  const { escapeHtml } = deps;
  const name = label;
  const identity = solo && record ? `<span class="scouting-compare-context">
    ${escapeHtml([deps.getRecordTeam(record), deps.getRecordLeague(record), deps.getRecordSeason(record)].filter(Boolean).join(" · "))}
    </span><span class="scouting-compare-role">${escapeHtml(deps.getRecordPosition(record))} ${deps.renderComparisonCountries(record)}</span>` : "";
  return `<div class="scouting-comparison-selected-player" ${solo ? "" : 'role="columnheader"'}>
    <button type="button" class="scouting-comparison-player-link" data-open-scouting-record="${escapeHtml(id)}"
      aria-label="${escapeHtml(name)}" title="Open ${escapeHtml(name)}">
      ${record ? deps.getRecordAvatar(record) : ""}
      <span class="scouting-compare-name"><strong>${escapeHtml(name)}</strong>${identity}</span>
    </button>
    ${deps.canEdit() ? `<button type="button" class="scouting-compare-remove" data-remove-scouting-comparison-player="${escapeHtml(id)}"
      aria-label="Remove ${escapeHtml(name)}" title="Remove ${escapeHtml(name)}">${listIcon("x")}</button>` : ""}
  </div>`;
}

const facts = [["age", "Age"], ["matches", "Matches"], ["minutes", "Minutes"]];

function displayFact(record, id, deps) {
  const value = record && deps.getComparisonFact(record, id);
  return Number.isFinite(value) && (id !== "age" || value > 0) ? deps.escapeHtml(deps.formatNumber(value)) : "n/a";
}

function renderFacts(players, metrics, deps) {
  const { escapeHtml } = deps;
  const columns = [
    ["Position", deps.getRecordPosition], ["Club", deps.getRecordTeam],
    ["League", deps.getRecordLeague], ["Season", deps.getRecordSeason],
    ["Country", deps.renderComparisonCountries],
  ];
  const rows = columns.map(([label, read]) => {
    const values = players.map(({ record }) => record ? read(record) : "");
    if (!values.some(Boolean)) return "";
    return renderRow(label, values.map((value) => value ? (label === "Country" ? value : escapeHtml(value)) : "n/a"));
  });
  for (const [id, label] of facts) {
    if (metrics.some((metric) => metric.id === id || (id === "matches" && /^matches[-_]played$/.test(metric.id)))) continue;
    rows.push(renderRow(label, players.map(({ record }) => displayFact(record, id, deps))));
  }
  return rows.join("");
}

function renderRow(label, cells, note = "") {
  return `<div class="scouting-comparison-table-row" role="row">
    <strong role="rowheader">${label}${note ? `<small>${note}</small>` : ""}</strong>
    ${cells.map((cell) => `<span role="cell">${cell}</span>`).join("")}
  </div>`;
}

// Keep every selected player in the same column, including unavailable records.
// A partial or tied sample never names a leader.
function buildMetrics(players, metrics, deps) {
  const { escapeHtml } = deps;
  const totals = players.map(() => 0);
  let coverage = 0;
  const rows = metrics.map(({ id, label }) => {
    const values = players.map(({ record }, index) => {
      const core = ["age", "minutes", "matches"].includes(id);
      const raw = record && (core ? deps.getComparisonFact(record, id) : deps.getMetricValue(record, id));
      const valid = Number.isFinite(raw) && (id !== "age" || raw > 0);
      const percentile = valid ? deps.getComparisonPercentile(record, id) : null;
      if (Number.isFinite(percentile)) {
        totals[index] += percentile;
        coverage++;
      }
      return { raw: valid ? escapeHtml(deps.formatNumber(raw)) : "n/a", percentile };
    });
    const ranks = values.map((entry) => entry.percentile);
    const complete = ranks.every(Number.isFinite);
    const best = complete ? Math.max(...ranks) : null;
    const tied = complete && ranks.indexOf(best) !== ranks.lastIndexOf(best);
    const cells = values.map(({ raw, percentile }) => {
      if (!Number.isFinite(percentile)) return `${raw}<em>No data</em>`;
      const leading = players.length > 1 && complete && !tied && percentile === best;
      return `${raw}<em>${leading ? "Highest · " : ""}P${percentile}</em>
        <progress aria-hidden="true" max="100" value="${percentile}"></progress>`;
    });
    const note = players.length < 2 ? "" : !complete ? "Incomplete" : tied ? "Tied" : "";
    return renderRow(`<span>${escapeHtml(label)}</span>`, cells, note);
  });
  const total = metrics.length * players.length;
  let summary = "";
  if (players.length >= 2 && metrics.length) {
    const scores = totals.map((sum, index) => ({ index, mean: Math.round(sum / metrics.length) }))
      .sort((a, b) => b.mean - a.mean);
    const gap = scores[0].mean - scores[1].mean;
    const leader = coverage === total && gap > 0;
    const headline = leader ? players[scores[0].index].label : "No clear leader";
    const detail = leader ? `+${gap} average percentile points` : coverage === total ? "Top scores are tied" : "Incomplete percentile data";
    summary = `<div class="scouting-comparison-evidence">
      <div><strong>${escapeHtml(headline)}</strong><span>${detail}</span></div>
      <small aria-label="Percentile data coverage">${coverage}/${total} data points</small>
    </div>`;
  }
  return { rows: rows.join(""), summary };
}

export function renderScoutingComparisonWorkspace(deps = {}) {
  const state = deps.ensureState();
  const lab = deps.getComparisonLab(state);
  const selected = new Set(lab.playerIds.filter(Boolean).slice(0, 4));
  const players = Array.from(selected, (id) => {
    const record = deps.getRecordById(id) || deps.getComparisonCachedRecordById(id);
    const name = record ? deps.getRecordName(record) : "Saved player";
    return { id, record, name, label: name };
  });
  for (const player of players) {
    const sameName = players.filter((item) => item.name === player.name);
    if (sameName.length < 2 || !player.record) continue;
    const season = deps.getRecordSeason(player.record);
    const sameSeason = sameName.some((item) => item !== player && item.record && deps.getRecordSeason(item.record) === season);
    player.label = [player.name, sameSeason && deps.getRecordTeam(player.record), season].filter(Boolean).join(" · ");
  }
  const options = [...new Map(deps.getMetricOptions().map((item) => [item.id, item])).values()];
  const metrics = lab.metricIds.map((id) => options.find((item) => item.id === id)).filter(Boolean);
  const visibleMetrics = players.length > 1 ? metrics : metrics.filter((item) => !facts.some(([id]) => item.id === id));
  const { rows, summary } = buildMetrics(players, visibleMetrics, deps);
  const canEdit = deps.canEdit();
  const solo = players.length === 1;
  const destinations = canEdit && players.length >= 2 ? (state.lists || []).map((list) => ({
    ...list, complete: players.every((player) => list.recordIds.includes(player.id)),
  })) : [];
  const table = players.length ? `
    <div class="scouting-compare-results">
      ${solo ? `<section class="scouting-compare-preview" aria-label="Selected player">
        ${renderPlayerHeading(players[0], deps, true)}
        <dl>${facts.map(([id, label]) => `<div><dt>${label}</dt><dd>${displayFact(players[0].record, id, deps)}</dd></div>`).join("")}</dl>
      </section>` : ""}
      ${!solo || rows ? `<div class="scouting-compare-scroll" role="region" aria-label="Player metrics" tabindex="0">
        <div class="scouting-compare-matrix" role="table" aria-label="Player comparison" style="--compare-count:${players.length}">
          ${solo ? "" : `<div class="scouting-compare-headings" role="row">
            <strong role="columnheader">Player</strong>
            ${players.map((entry) => renderPlayerHeading(entry, deps)).join("")}
          </div>`}
          ${rows}
          ${solo ? "" : renderFacts(players, metrics, deps)}
        </div>
      </div>` : ""}
      ${summary}
      ${players.length >= 2 && metrics.length >= 3 ? deps.renderComparisonRadarOverlay(players, metrics) : ""}
    </div>` : "";
  return `<section class="scouting-comparison-lab scouting-comparison-studio">
    <header class="scouting-compare-heading">
      <h2>Compare players <small aria-label="${players.length} of 4 players">${players.length} / 4</small></h2>
      ${renderComparisonMetrics(options, lab.metricIds, deps)}
      ${destinations.length ? `<select data-save-comparison-list aria-label="Add compared players to list" ${destinations.every((list) => list.complete) ? "disabled" : ""}>
        <option value="" selected disabled>${destinations.every((list) => list.complete) ? "In all lists" : "Add to list"}</option>
        ${destinations.map((list) => `<option value="${deps.escapeHtml(list.id)}" ${list.complete ? "disabled" : ""}>${deps.escapeHtml(list.name)}${list.complete ? " (saved)" : ""}</option>`).join("")}
      </select>` : ""}
      ${players.length >= 2 && canEdit ? '<button type="button" class="scouting-secondary-button" data-draft-scouting-comparison-report>Draft report</button>' : ""}
    </header>
    <div class="scouting-compare-workspace${!players.length || !canEdit ? " is-single" : ""}">
      ${canEdit ? renderComparisonPicker(state, selected, deps) : ""}
      ${table || (!canEdit ? '<p class="scouting-muted">No players selected</p>' : "")}
    </div>
  </section>`;
}
