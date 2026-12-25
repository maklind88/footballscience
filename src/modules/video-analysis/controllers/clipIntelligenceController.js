import { eventElement } from "../video-analysis.dom-events.js";
import { clipMatchesActiveVideo, normalizeClipAnalysisFacts } from "../services/clipAnalysisFactService.js";
import {
  clipIntelligenceResultsInBrowseOrder,
  createInitialClipIntelligenceState,
  filterClipsByAnalysisQuery,
  filterClipsForBreakdown,
  filterClipsForMatrix,
  maxClipIntelligenceHandoff,
} from "../services/clipAnalyticsService.js";
import { parseClipQueryRequest } from "../services/clipQueryLanguageService.js";
import { createAnalysisReportPresentation } from "../services/analysisReportService.js";
import { presentationQueue } from "../services/presentationService.js";

const CORPUS_PAGE_SIZE = 500;
const CORPUS_MAX_CLIPS = 20000;

function currentClips(state = {}) {
  const intelligence = state.intelligence || {};
  return normalizeClipAnalysisFacts(intelligence.sourceScope === "team-corpus" || intelligence.corpus?.length
    ? intelligence.corpus : (state.allClips?.length ? state.allClips : state.clips || []));
}

function queryContext(state = {}, clips = []) {
  return { players: state.players || [], clips };
}

function queryLabel(request = "", fallback = "Cohort") {
  const chips = request && typeof request === "object" ? request.chips || [] : [];
  const canonical = [...new Set(chips.map((chip) => String(chip.label || "").trim()).filter(Boolean))].join(" / ");
  const label = canonical || String(request?.text || request || "").trim();
  return label ? label.slice(0, 120) : fallback;
}

function resultIds(clips = [], query = {}) {
  return filterClipsByAnalysisQuery(clips, query).map((clip) => clip.id);
}

function unionIds(values = []) {
  return [...new Set(values.flat().map(String).filter(Boolean))];
}

export function createClipIntelligenceController(options = {}) {
  const getRuntime = options.getRuntime || (() => null);
  const getWindow = options.getWindow || (() => globalThis.window);
  const loadPresentationSources = options.loadPresentationSources || (() => {});
  const previewClip = options.previewClip;
  let queryRequest = 0;

  async function loadCorpus({ force = false } = {}) {
    const run = getRuntime();
    if (!run) return [];
    const initial = run.store.getState();
    if (!force && initial.intelligence?.sourceScope === "team-corpus") return initial.intelligence.corpus;
    run.store.update((state) => ({
      ...state,
      intelligence: { ...(state.intelligence || {}), status: "loading", error: "" },
      message: "",
    }));
    const byId = new Map();
    let offset = 0;
    let hasMore = true;
    try {
      while (hasMore && byId.size < CORPUS_MAX_CLIPS) {
        const payload = await run.intelligence.listFacts({ limit: CORPUS_PAGE_SIZE, offset });
        const page = normalizeClipAnalysisFacts(payload.facts || []);
        for (const clip of page) byId.set(clip.id, clip);
        hasMore = payload.hasMore === true;
        const nextOffset = Number(payload.nextOffset);
        if (!hasMore || !Number.isFinite(nextOffset) || nextOffset <= offset) break;
        offset = nextOffset;
      }
      const corpus = [...byId.values()].slice(0, CORPUS_MAX_CLIPS);
      run.store.update((state) => ({
        ...state,
        intelligence: {
          ...(state.intelligence || {}),
          status: "ready",
          corpus,
          corpusCount: corpus.length,
          corpusTruncated: hasMore || byId.size > CORPUS_MAX_CLIPS,
          sourceScope: "team-corpus",
          error: "",
        },
      }));
      return corpus;
    } catch {
      const fallback = normalizeClipAnalysisFacts(initial.allClips?.length ? initial.allClips : initial.clips || []);
      run.store.update((state) => ({
        ...state,
        intelligence: {
          ...(state.intelligence || {}),
          status: "fallback",
          corpus: fallback,
          corpusCount: fallback.length,
          corpusTruncated: false,
          sourceScope: "workspace",
          error: "Team clips are unavailable. Showing clips from Clip Library.",
        },
      }));
      return fallback;
    }
  }

  async function runQuery({ text, force = false } = {}) {
    const run = getRuntime();
    if (!run) return;
    const search = String(text ?? run.store.getState().intelligence?.queryText ?? "").trim();
    if (!search) return;
    const requestId = ++queryRequest;
    const corpus = await loadCorpus({ force });
    if (requestId !== queryRequest || run !== getRuntime()) return;
    const state = run.store.getState();
    const request = parseClipQueryRequest(search, queryContext(state, corpus));
    if (request.mode === "comparison") {
      const cohortA = { label: queryLabel(request.cohortA, "Cohort A"), query: request.cohortA.query };
      const cohortB = { label: queryLabel(request.cohortB, "Cohort B"), query: request.cohortB.query };
      const ids = unionIds([resultIds(corpus, cohortA.query), resultIds(corpus, cohortB.query)]);
      run.store.update((current) => ({
        ...current,
        intelligence: {
          ...(current.intelligence || {}),
          active: true,
          advancedOpen: true,
          analysisView: "compare",
          queryText: search,
          querySpec: { version: 1, operator: "and", filters: {}, sort: "newest" },
          interpretation: request,
          resultClipIds: ids,
          resultsResolved: true,
          cohortA,
          cohortB,
        },
        matrix: { ...(current.matrix || {}), selectedRow: "", selectedColumn: "" },
        message: "",
      }));
      return;
    }
    const ids = request.recognized ? resultIds(corpus, request.query) : [];
    run.store.update((current) => ({
      ...current,
      intelligence: {
        ...(current.intelligence || {}),
        active: true,
        analysisView: current.intelligence?.analysisView === "compare" && !force ? "overview" : current.intelligence?.analysisView,
        cohortA: null,
        cohortB: null,
        querySpec: request.query,
        interpretation: request,
        resultClipIds: ids,
        resultsResolved: true,
      },
      matrix: { ...(current.matrix || {}), selectedRow: "", selectedColumn: "" },
      message: "",
    }));
  }

  function clearQuery() {
    const run = getRuntime();
    if (!run) return;
    queryRequest += 1;
    run.store.update((state) => ({
      ...state,
      intelligence: {
        ...createInitialClipIntelligenceState(),
        advancedOpen: state.intelligence?.advancedOpen === true,
        analysisView: state.intelligence?.analysisView,
        breakdownAxis: state.intelligence?.breakdownAxis,
        status: state.intelligence?.corpus?.length ? "ready" : "idle",
        corpus: state.intelligence?.corpus || [],
        corpusCount: state.intelligence?.corpusCount || 0,
        corpusTruncated: state.intelligence?.corpusTruncated === true,
        sourceScope: state.intelligence?.sourceScope || "workspace",
      },
      matrix: { ...(state.matrix || {}), selectedRow: "", selectedColumn: "" },
      message: "",
    }));
  }

  function selectResults({ clipId = "", useMatrix = false, breakdown = "" } = {}) {
    const run = getRuntime();
    if (!run) return;
    run.store.update((state) => {
      const clips = clipIntelligenceResultsInBrowseOrder(state);
      const axis = state.intelligence?.breakdownAxis || "phase";
      let matches = clips;
      if (clipId) matches = clips.filter(clip => clip.id === clipId);
      else if (breakdown) matches = filterClipsForBreakdown(clips, axis, breakdown);
      else if (useMatrix) matches = filterClipsForMatrix(clips, state.matrix, state.matrix?.selectedRow, state.matrix?.selectedColumn);
      const results = matches.slice(0, maxClipIntelligenceHandoff);
      if (!results.length) return { ...state, message: "No analysis clips to select." };
      const next = {
        ...state,
        activeAnalysisRoomTab: "match-report",
        ...(useMatrix ? { intelligence: { ...state.intelligence, advancedOpen: false } } : {}),
        clipLibrary: {
          ...state.clipLibrary,
          analysisOpen: false,
          analysisResults: results,
          analysisLabel: breakdown === "Uncoded" ? (axis === "subPhase" ? "No sub-phase" : "No phase") : breakdown,
          analysisTruncated: matches.length > results.length,
          selectionAnchor: null,
          selectedClipIds: results.map(clip => clip.id),
          previewClipId: "",
          previewQueueIds: [],
          previewActiveIndex: 0,
          outputMode: "",
        },
        message: `${results.length} analysis clips selected.`,
      };
      return clipId && previewClip && clipMatchesActiveVideo(results[0], state)
        ? { ...next, ...previewClip(next, [clipId]) } : next;
    });
  }

  function buildReport() {
    const run = getRuntime();
    if (!run) return;
    const state = run.store.getState();
    const output = createAnalysisReportPresentation({ ...state, clipLibrary: {} }, currentClips(state));
    const firstItem = presentationQueue(output.current)[0];
    run.store.update((current) => ({
      ...current,
      activeAnalysisRoomTab: "presentation",
      selectedClipId: firstItem?.clipId || current.selectedClipId || "",
      presentation: {
        ...(current.presentation || {}),
        current: output.current,
        mode: "builder",
        activeSectionId: output.activeSectionId,
        selectedItemId: firstItem?.id || "",
        selectedClipId: firstItem?.clipId || "",
      },
      message: "Analysis report created.",
    }));
    loadPresentationSources(null, { silent: true });
  }

  function printReport() {
    const win = getWindow();
    const body = win?.document?.body;
    if (!body || typeof win.print !== "function") return;
    const cleanup = () => body.classList.remove("is-printing-analysis-report");
    body.classList.add("is-printing-analysis-report");
    win.addEventListener?.("afterprint", cleanup, { once: true });
    win.setTimeout?.(cleanup, 30000);
    win.print();
  }

  function updateMatrix(field = "", value = "") {
    const run = getRuntime();
    if (!run || !["rowAxis", "columnAxis", "metric"].includes(field)) return;
    run.store.update((state) => {
      const matrix = { ...(state.matrix || {}), [field]: value, selectedRow: "", selectedColumn: "" };
      if (matrix.rowAxis === matrix.columnAxis) {
        if (field === "rowAxis") matrix.columnAxis = value === "outcome" ? "phase" : "outcome";
        else matrix.rowAxis = value === "phase" ? "outcome" : "phase";
      }
      matrix.mode = `${matrix.rowAxis}-${matrix.columnAxis}`;
      return { ...state, matrix };
    });
  }

  function handleInput(event) {
    const target = eventElement(event)?.closest?.("[data-video-analysis-intelligence-query]");
    if (!target) return false;
    const run = getRuntime();
    run?.store.update((state) => ({
      ...state,
      intelligence: { ...(state.intelligence || {}), queryText: target.value },
    }));
    return true;
  }

  function handleChange(event) {
    const target = eventElement(event)?.closest?.("[data-video-analysis-matrix-config]");
    if (!target) return false;
    updateMatrix(target.dataset.videoAnalysisMatrixConfig, target.value);
    return true;
  }

  function handleSubmit(event) {
    const form = eventElement(event)?.closest?.("[data-video-analysis-intelligence-search]");
    if (!form) return false;
    event.preventDefault();
    if (getRuntime()?.store.getState().intelligence?.status === "loading") return true;
    const first = form.elements.namedItem("first");
    if (first) {
      const second = form.elements.namedItem("second");
      if (!first.value.trim() || !second.value.trim()) return true;
      void runQuery({ text: `Compare ${first.value.trim()} versus ${second.value.trim()}` });
    } else void runQuery({ text: form.querySelector("[data-video-analysis-intelligence-query]")?.value });
    return true;
  }

  function handleClick(event) {
    const target = eventElement(event);
    if (!target?.closest) return false;
    if (target.closest("[data-video-analysis-report-print]")) {
      printReport();
      return true;
    }
    const quickSearch = target.closest("[data-video-analysis-intelligence-quick-search]");
    if (quickSearch) {
      const text = quickSearch.dataset.videoAnalysisIntelligenceQuickSearch;
      getRuntime()?.store.update((state) => ({ ...state, intelligence: { ...state.intelligence, queryText: text } }));
      void runQuery({ text });
      return true;
    }
    const result = target.closest("[data-video-analysis-intelligence-open-clip]");
    if (result) {
      selectResults({ clipId: result.dataset.videoAnalysisIntelligenceOpenClip });
      return true;
    }
    const actionButton = target.closest("[data-video-analysis-intelligence-action]");
    if (!actionButton) return false;
    const action = actionButton.dataset.videoAnalysisIntelligenceAction;
    if (action === "clear") clearQuery();
    else if (action === "open-analysis" || action === "close-analysis") {
      const run = getRuntime();
      const open = action === "open-analysis";
      run.store.update(state => ({
        ...state,
        clipLibrary: { ...state.clipLibrary, analysisOpen: open },
        message: "",
      }));
      const intelligence = run.store.getState().intelligence;
      if (open && intelligence.status !== "loading" && intelligence.sourceScope !== "team-corpus") void loadCorpus();
      const focus = open ? ".video-analysis-intelligence-query input" : '[data-video-analysis-intelligence-action="open-analysis"]';
      actionButton.ownerDocument.querySelector(focus)?.focus({ preventScroll: true });
    } else if (action === "toggle-advanced") {
      const run = getRuntime();
      const intelligence = run?.store.getState().intelligence;
      const open = !intelligence?.advancedOpen;
      run?.store.update((state) => ({
        ...state,
        intelligence: { ...state.intelligence, advancedOpen: open },
      }));
      if (open && intelligence?.status !== "loading" && intelligence?.sourceScope !== "team-corpus") void loadCorpus();
      actionButton.ownerDocument.querySelector('[data-video-analysis-intelligence-action="toggle-advanced"]')?.focus({ preventScroll: true });
    } else if (action === "load") {
      const text = getRuntime()?.store.getState().intelligence?.interpretation?.text;
      if (text) void runQuery({ text, force: true });
      else void loadCorpus({ force: true });
    } else if (action === "view" || action === "axis") {
      const field = action === "view" ? "analysisView" : "breakdownAxis";
      getRuntime()?.store.update(state => ({
        ...state,
        intelligence: { ...state.intelligence, [field]: actionButton.value },
        matrix: { ...state.matrix, selectedRow: "", selectedColumn: "" },
      }));
      actionButton.ownerDocument.querySelector(`[data-video-analysis-intelligence-action="${action}"][aria-pressed="true"]`)?.focus({ preventScroll: true });
    } else if (["open-results", "select-results", "breakdown"].includes(action)) {
      selectResults({ useMatrix: action === "select-results", breakdown: action === "breakdown" ? actionButton.value : "" });
      actionButton.ownerDocument.querySelector("[data-video-analysis-clip-library-clear-analysis]")?.focus();
    }
    else if (action === "report") buildReport();
    return true;
  }

  return { handleChange, handleClick, handleInput, handleSubmit, loadCorpus, runQuery };
}
