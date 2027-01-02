import { videoAnalysisOutcomes } from "../constants/outcomes.js";
import { videoAnalysisPhases } from "../constants/phases.js";
import { videoAnalysisSubPhases } from "../constants/subPhases.js";
import { clipSituations, situationStats } from "./clipSituations.js";
import {
  clipAnalysisSearchText,
  normalizeClipAnalysisFact,
  normalizeClipAnalysisFacts,
} from "./clipAnalysisFactService.js";

export const clipAnalysisAxes = Object.freeze([
  { id: "phase", label: "Phase" },
  { id: "subPhase", label: "Sub-phase" },
  { id: "outcome", label: "Outcome" },
  { id: "miniGamePrinciple", label: "MG principle" },
  { id: "player", label: "Player" },
  { id: "unit", label: "Unit" },
  { id: "match", label: "Source" },
  { id: "eventType", label: "Match / training" },
  { id: "period", label: "Period" },
]);

export const clipAnalysisMetrics = Object.freeze([
  { id: "count", label: "Situations" },
  { id: "duration", label: "Video time" },
  { id: "positiveRate", label: "Positive rate" },
  { id: "averageDuration", label: "Avg. situation" },
]);

export const maxClipIntelligenceHandoff = 500;
export const defaultBreakdownAxis = "subPhase";

export function createInitialClipIntelligenceState() {
  return {
    status: "idle",
    active: false,
    analysisView: "overview",
    breakdownAxis: defaultBreakdownAxis,
    queryText: "",
    querySpec: { version: 1, operator: "and", filters: {}, sort: "newest" },
    interpretation: null,
    resultClipIds: [],
    resultsResolved: false,
    corpus: [],
    corpusCount: 0,
    corpusTruncated: false,
    sourceScope: "workspace",
    error: "",
  };
}

const modeAxes = Object.freeze({
  "phase-outcome": ["phase", "outcome"],
  "mg-principle-player": ["miniGamePrinciple", "player"],
  "mini-game-unit": ["miniGamePrinciple", "unit"],
});

const tagAxes = new Set(["player", "unit", "miniGamePrinciple"]);

function fold(value = "") {
  return String(value || "").trim().toLocaleLowerCase("sv-SE");
}

function unique(values = []) {
  return [...new Set(values.map((value) => String(value || "").trim()).filter(Boolean))];
}

function intersects(actual = [], expected = []) {
  if (!expected.length) return true;
  const values = new Set(actual.map(fold));
  return expected.some((value) => values.has(fold(value)));
}

function queryFilters(query = {}) {
  return query?.filters && typeof query.filters === "object" ? query.filters : {};
}

function latestMatchSet(clips = [], count = null) {
  if (!count) return null;
  const matches = new Map();
  for (const clip of clips) {
    const fact = normalizeClipAnalysisFact(clip);
    const key = fact.matchId || `${fact.matchDate}:${fact.matchTitle}`;
    const current = matches.get(key);
    if (!current || fact.matchDate > current.date) matches.set(key, { date: fact.matchDate, title: fact.matchTitle });
  }
  return new Set([...matches.entries()]
    .sort((a, b) => `${b[1].date}:${b[1].title}`.localeCompare(`${a[1].date}:${a[1].title}`))
    .slice(0, count)
    .map(([key]) => key));
}

export function clipMatchesAnalysisQuery(clip = {}, query = {}, latestMatches = null) {
  const fact = normalizeClipAnalysisFact(clip);
  const filters = queryFilters(query);
  const matchKey = fact.matchId || `${fact.matchDate}:${fact.matchTitle}`;
  if (latestMatches && !latestMatches.has(matchKey)) return false;
  if (!intersects([fact.phase], filters.phases || [])) return false;
  if (!intersects([fact.subPhase], filters.subPhases || [])) return false;
  if (!intersects([fact.outcome], filters.outcomes || [])) return false;
  if (!intersects(fact.players.map((player) => player.player_id), filters.playerIds || [])) return false;
  if (!intersects(fact.players.map((player) => player.player_label), filters.playerLabels || [])) return false;
  if (!intersects(fact.miniGamePrinciples.map((principle) => principle.id), filters.miniGamePrincipleIds || [])) return false;
  if (!intersects(fact.miniGamePrinciples.map((principle) => principle.label), filters.miniGamePrincipleLabels || [])) return false;
  if (!intersects(fact.units, filters.units || [])) return false;
  if (!intersects([fact.eventType], filters.eventTypes || [])) return false;
  if (!intersects([fact.period], filters.periods || [])) return false;
  if (!intersects([fact.matchTitle], filters.matchTitles || [])) return false;
  if (filters.dateFrom && (!fact.matchDate || fact.matchDate < filters.dateFrom)) return false;
  if (filters.dateTo && (!fact.matchDate || fact.matchDate > filters.dateTo)) return false;
  if (filters.minDurationMs != null && fact.durationMs < Number(filters.minDurationMs)) return false;
  if (filters.maxDurationMs != null && fact.durationMs > Number(filters.maxDurationMs)) return false;
  if (filters.searchTerms?.length) {
    const haystack = clipAnalysisSearchText(fact);
    if (filters.searchTerms.some(term => !haystack.includes(fold(term)))) return false;
  }
  return true;
}

export function filterClipsByAnalysisQuery(clips = [], query = {}) {
  const source = normalizeClipAnalysisFacts(clips);
  const { phases, subPhases, outcomes, ...filters } = queryFilters(query);
  const latestMatches = latestMatchSet(source, filters.latestMatches);
  // Classify the complete moment before narrowing the evidence to individual players or notes.
  const matching = phases?.length || subPhases?.length || outcomes?.length
    ? matchingSituationTags(source, item =>
      (!phases?.length || intersects(situationAxisValues(item, "phase"), phases))
      && (!subPhases?.length || intersects(situationAxisValues(item, "subPhase"), subPhases))
      && intersects([item.outcome], outcomes || []))
    : source;
  return matching.filter(clip => clipMatchesAnalysisQuery(clip, { filters }, latestMatches));
}

export function resolveMatrixConfig(value = "phase-outcome") {
  const config = value && typeof value === "object" ? value : { mode: value };
  const axes = modeAxes[config.mode] || [];
  const rowAxis = clipAnalysisAxes.some((axis) => axis.id === config.rowAxis) ? config.rowAxis : axes[0] || "phase";
  let columnAxis = clipAnalysisAxes.some((axis) => axis.id === config.columnAxis) ? config.columnAxis : axes[1] || "outcome";
  if (columnAxis === rowAxis) columnAxis = rowAxis === "outcome" ? "phase" : "outcome";
  const metric = clipAnalysisMetrics.some((entry) => entry.id === config.metric) ? config.metric : "count";
  const pairedTags = tagAxes.has(rowAxis) && tagAxes.has(columnAxis);
  return { rowAxis, columnAxis, metric, includeMissing: config.includeMissing ?? !pairedTags };
}

function factAxisValues(fact, axis) {
  if (axis === "player") return unique(fact.players.map((player) => player.player_label || player.player_id)).length
    ? unique(fact.players.map((player) => player.player_label || player.player_id)) : ["No player"];
  if (axis === "unit") return fact.units.length ? unique(fact.units) : ["No unit"];
  if (axis === "miniGamePrinciple") {
    const principles = unique(fact.miniGamePrinciples.map((principle) => principle.label || principle.id));
    return principles.length ? principles : ["No MG principle"];
  }
  if (axis === "match") return [fact.matchTitle || "Source not linked"];
  if (axis === "eventType") return [fact.eventType === "training" ? "Training" : "Match"];
  if (axis === "subPhase") return [fact.subPhase || "Uncoded"];
  return [String(fact[axis] || "Uncoded")];
}

function axisOrder(axis = "") {
  const values = axis === "phase" ? videoAnalysisPhases
    : axis === "subPhase" ? videoAnalysisSubPhases
      : axis === "outcome" ? videoAnalysisOutcomes
        : axis === "eventType" ? ["Match", "Training"]
          : [];
  return new Map(values.map((value, index) => [value, index]));
}

function sortAxisValues(values = [], axis = "") {
  const order = axisOrder(axis);
  return [...values].sort((a, b) => {
    if (placeholders.has(a) !== placeholders.has(b)) return placeholders.has(a) ? 1 : -1;
    const aOrder = order.has(a) ? order.get(a) : Number.MAX_SAFE_INTEGER;
    const bOrder = order.has(b) ? order.get(b) : Number.MAX_SAFE_INTEGER;
    return aOrder === bOrder ? a.localeCompare(b) : aOrder - bOrder;
  });
}

function analysisSituations(clips) {
  return clipSituations(clips).map(situation => ({
    ...situation, facts: normalizeClipAnalysisFacts(situation.tags),
  }));
}

const placeholders = new Set(["Uncoded", "No player", "No unit", "No MG principle", "Source not linked"]);

function situationAxisValues(situation, axis) {
  if (axis === "outcome") return [situation.outcome];
  const values = unique(situation.facts.flatMap(fact => {
    if (axis === "phase" || axis === "subPhase") {
      const kind = fact.metadata?.clipKind || fact.metadata?.clip_kind;
      if (["player", "unit", "miniGamePrinciple", "outcome", "observation"].includes(kind)
        || ["Player", "Unit", "MG Principle", "Outcome", "Observation"].includes(fact.phase)
        || (axis === "subPhase" && kind === "phase")) return ["Uncoded"];
    }
    return factAxisValues(fact, axis);
  }));
  const coded = values.filter(value => !placeholders.has(value));
  return coded.length ? coded : values;
}

function matrixPairs(situation, { rowAxis, columnAxis }) {
  const rows = situationAxisValues(situation, rowAxis);
  const columns = situationAxisValues(situation, columnAxis);
  // Preserve explicit associations instead of assigning every principle to every player.
  if (tagAxes.has(rowAxis) && tagAxes.has(columnAxis)) {
    const links = new Map();
    for (const fact of situation.facts) {
      for (const row of factAxisValues(fact, rowAxis)) {
        for (const column of factAxisValues(fact, columnAxis)) {
          if (placeholders.has(row) && placeholders.has(column)) continue;
          links.set(JSON.stringify([row, column]), [row, column]);
        }
      }
    }
    if (links.size) return [...links.values()];
  }
  return rows.flatMap(row => columns.map(column => [row, column]));
}

function visiblePairs(pairs, config) {
  return config.includeMissing ? pairs : pairs.filter(([row, column]) => !placeholders.has(row) && !placeholders.has(column));
}

function matchesSelection([row, column], selectedRow, selectedColumn) {
  return (!selectedRow || row === selectedRow) && (!selectedColumn || column === selectedColumn);
}

function metricValue(cell = {}, metric = "count") {
  if (metric === "duration") return cell.durationMs;
  if (metric === "positiveRate") return cell.count ? cell.positiveCount / cell.count : 0;
  if (metric === "averageDuration") return cell.averageDurationMs;
  return cell.count;
}

function matrixCell(situations, metric) {
  const cell = { ...situationStats(situations), count: situations.length,
    positiveCount: situations.filter(item => item.outcome === "Positive").length };
  cell.value = metricValue(cell, metric);
  return cell;
}

export function buildClipMatrix(clips = [], configValue = "phase-outcome") {
  const config = resolveMatrixConfig(configValue);
  const { selectedRow, selectedColumn } = configValue || {};
  const situations = analysisSituations(clips);
  const rows = new Map();
  const columns = new Map();
  const rowTotals = new Map();
  const visible = [];
  const selection = [];
  let hasMissing = false;
  for (const situation of situations) {
    const pairs = matrixPairs(situation, config);
    hasMissing ||= pairs.some(([row, column]) => placeholders.has(row) || placeholders.has(column));
    const shown = visiblePairs(pairs, config);
    if (!shown.length) continue;
    visible.push(situation);
    if (shown.some(pair => matchesSelection(pair, selectedRow, selectedColumn))) selection.push(situation);
    for (const [row, column] of shown) {
      // A single situation can span multiple players or principles. Never sum its cells for totals.
      if (!rowTotals.has(row)) rowTotals.set(row, new Set());
      if (!columns.has(column)) columns.set(column, new Set());
      rowTotals.get(row).add(situation);
      columns.get(column).add(situation);
      if (!rows.has(row)) rows.set(row, new Map());
      const cells = rows.get(row);
      if (!cells.has(column)) cells.set(column, []);
      cells.get(column).push(situation);
    }
  }
  const sortedColumns = sortAxisValues(columns.keys(), config.columnAxis);
  const sortedRows = sortAxisValues(rows.keys(), config.rowAxis);
  let maximum = 0;
  for (const cells of rows.values()) {
    for (const [column, situations] of cells) {
      const cell = matrixCell(situations, config.metric);
      cells.set(column, cell);
      maximum = Math.max(maximum, cell.value);
    }
  }
  return {
    ...config,
    hasMissing,
    situationCount: situations.length,
    total: matrixCell(visible, config.metric),
    selection: metricsForSituations(selection),
    columnTotals: new Map(sortedColumns.map(label => [label, matrixCell([...columns.get(label)], config.metric)])),
    rowAxis: clipAnalysisAxes.find((axis) => axis.id === config.rowAxis)?.label || config.rowAxis,
    columnAxis: clipAnalysisAxes.find((axis) => axis.id === config.columnAxis)?.label || config.columnAxis,
    rowAxisId: config.rowAxis,
    columnAxisId: config.columnAxis,
    columns: sortedColumns,
    rows: sortedRows.map((label) => {
      const cells = rows.get(label);
      for (const cell of cells.values()) cell.intensity = maximum ? cell.value / maximum : 0;
      return {
        label,
        total: matrixCell([...rowTotals.get(label)], config.metric),
        counts: new Map([...cells].map(([column, cell]) => [column, cell.count])),
        cells,
      };
    }),
    maximum,
  };
}

export function filterClipsForMatrix(clips = [], configValue = "", row = "", column = "") {
  const config = resolveMatrixConfig(configValue);
  if (!row && !column && config.includeMissing) return clips;
  const matches = new Set(analysisSituations(clips)
    .filter(item => visiblePairs(matrixPairs(item, config), config).some(pair => matchesSelection(pair, row, column)))
    .flatMap(item => item.tags));
  return clips.filter(clip => matches.has(clip));
}

function distribution(situations, axis, limit = 8) {
  const counts = new Map();
  for (const situation of situations) {
    for (const value of situationAxisValues(situation, axis)) counts.set(value, (counts.get(value) || 0) + 1);
  }
  return [...counts.entries()]
    .map(([label, count]) => ({ label, count, rate: count / situations.length }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, limit);
}

export function buildSituationBreakdown(clips, axis = defaultBreakdownAxis) {
  const situations = analysisSituations(clips);
  return { ...situationStats(situations), rows: distribution(situations, axis, Infinity) };
}

function matchingSituationTags(clips, matchesSituation) {
  const matches = new Set(analysisSituations(clips).filter(matchesSituation).flatMap(item => item.tags));
  return clips.filter(clip => matches.has(clip));
}

export function filterClipsForBreakdown(clips, axis, label) {
  return matchingSituationTags(clips, item => situationAxisValues(item, axis).includes(label));
}

function metricsForSituations(situations) {
  const stats = situationStats(situations);
  const outcomes = Object.fromEntries([...videoAnalysisOutcomes, "Mixed"].map(outcome => [outcome, 0]));
  for (const item of situations) outcomes[item.outcome] += 1;
  const matches = unique(situations.map(({ facts: [clip] }) => clip.matchId || clip.videoId || `${clip.matchDate}:${clip.matchTitle}`));
  const denominator = stats.situationCount || 1;
  return {
    ...stats,
    clipCount: stats.tagCount,
    matchCount: matches.length,
    positiveRate: outcomes.Positive / denominator,
    developmentRate: outcomes.Development / denominator,
    neutralRate: outcomes.Neutral / denominator,
    mixedRate: outcomes.Mixed / denominator,
    outcomes,
  };
}

export function buildCohortMetrics(clips = []) {
  const situations = analysisSituations(clips);
  return {
    ...metricsForSituations(situations),
    distributions: {
      phases: distribution(situations, "phase"),
      subPhases: distribution(situations, "subPhase"),
      principles: distribution(situations, "miniGamePrinciple"),
      players: distribution(situations, "player"),
      matches: distribution(situations, "match"),
    },
  };
}

export function buildMatrixDrilldown(clips = [], config = {}) {
  const selected = filterClipsForMatrix(clips, config, config.selectedRow, config.selectedColumn);
  const metrics = buildCohortMetrics(selected);
  return {
    ...metrics,
    title: [config.selectedRow, config.selectedColumn].filter(Boolean).join(" / ") || "All situations",
    clipIds: selected.map((clip) => clip.id),
  };
}

export function clipsForIntelligenceState(state = {}) {
  const intelligence = state.intelligence || {};
  const base = intelligence.sourceScope === "team-corpus" || (intelligence.active && intelligence.corpus?.length)
    ? intelligence.corpus
    : (state.allClips?.length ? state.allClips : state.clips || []);
  if (!intelligence.active) return normalizeClipAnalysisFacts(base);
  if (intelligence.resultsResolved && Array.isArray(intelligence.resultClipIds)) {
    const ids = new Set(intelligence.resultClipIds.map(String));
    return normalizeClipAnalysisFacts(base).filter((clip) => ids.has(String(clip.id)));
  }
  return filterClipsByAnalysisQuery(base, intelligence.querySpec);
}

export function clipIntelligenceResultsInBrowseOrder(state) {
  return clipsForIntelligenceState(state).sort((a, b) => b.matchDate.localeCompare(a.matchDate)
    || a.matchTitle.localeCompare(b.matchTitle) || a.startMs - b.startMs || a.id.localeCompare(b.id));
}
