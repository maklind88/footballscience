import { createMedicalRtpExerciseCatalogRenderer } from "./medical-rtp-exercise-catalog-renderer.mjs";
import { stopMedicalExerciseVideos } from "./medical-exercise-video-controller.mjs";
import { MEDICAL_RTP_LIBRARY_PAGE_SIZE } from "./medical-rtp-library-renderer.mjs";
import { rankMedicalRtpClinicalCards } from "./medical-rtp-library-search.mjs";
import {
  getMedicalState, queryWorkspace, queryWorkspaceAll, escapeHtml,
} from "./medical-binding-helpers.mjs";

export function createMedicalLibraryFilters({
  state, win, workspaceElement, canEdit, getMedicalPlanById, closeMedicalRtpProfileModal,
  closeMedicalRtpGuideDraftModal,
}) {
  const filterMedicalRtpLibrary = ({ resetLimit = false } = {}) => {
    const library = queryWorkspace(workspaceElement, "[data-medical-rtp-library]");
    if (!library) return;
    const query = String(library.querySelector("[data-medical-rtp-library-search]")?.value || "").trim();
    const filters = Array.from(library.querySelectorAll("[data-medical-rtp-library-filter]")).reduce((acc, control) => {
      acc[control.dataset.medicalRtpLibraryFilter] = String(control.value || "all").toLowerCase();
      return acc;
    }, {});
    if (resetLimit) {
      if (library.dataset) {
        library.dataset.medicalRtpLibraryLimit = String(MEDICAL_RTP_LIBRARY_PAGE_SIZE);
      } else {
        library.setAttribute?.("data-medical-rtp-library-limit", String(MEDICAL_RTP_LIBRARY_PAGE_SIZE));
      }
    }
    const visibleLimit = Math.max(
      MEDICAL_RTP_LIBRARY_PAGE_SIZE,
      Number(library.dataset?.medicalRtpLibraryLimit) || MEDICAL_RTP_LIBRARY_PAGE_SIZE
    );
    const matchingCards = [];
    const allCards = Array.from(library.querySelectorAll("[data-medical-rtp-profile]"));
    allCards.forEach((card) => {
      card.hidden = true;
    });
    const rankedCards = rankMedicalRtpClinicalCards(allCards, query);
    const resultGrid = library.querySelector("[data-medical-rtp-library-results]");
    rankedCards.forEach(({ card }) => {
      const matchesQuery = true;
      const movementTerms = String(filters.movement || "")
        .split("|")
        .map((term) => term.trim())
        .filter(Boolean);
      const cardMovement = [
        card.dataset.movement,
        card.dataset.clinicalMovement,
        card.dataset.clinicalMechanism,
        card.dataset.clinicalPositionDemand,
        card.dataset.search,
      ].filter(Boolean).join(" ").toLowerCase();
      const matchesMovement =
        !movementTerms.length ||
        movementTerms.includes("all") ||
        movementTerms.some((term) => cardMovement.includes(term));
      const matchesPosition = !filters.position || filters.position === "all" || String(card.dataset.position || "").toLowerCase().includes(filters.position);
      const matchesSeason = !filters.season || filters.season === "all" || String(card.dataset.season || "").toLowerCase().includes(filters.season);
      const matchesSex = !filters.sex || filters.sex === "all" || String(card.dataset.sex || "").toLowerCase().includes(filters.sex);
      const matchesLevel = !filters.level || filters.level === "all" || String(card.dataset.level || "").toLowerCase().includes(filters.level);
      const matchesBody = !filters.body || filters.body === "all" || String(card.dataset.bodyGroup || "").split("|").includes(filters.body);
      const matches = matchesQuery && matchesBody && matchesMovement && matchesPosition && matchesSeason && matchesSex && matchesLevel;
      if (matches) matchingCards.push(card);
      resultGrid?.append?.(card);
    });
    matchingCards.slice(0, visibleLimit).forEach((card) => {
      card.hidden = false;
    });
    const shownCount = Math.min(visibleLimit, matchingCards.length);
    const count = library.querySelector("[data-medical-rtp-library-count]");
    if (count) count.textContent = String(matchingCards.length);
    const shown = library.querySelector("[data-medical-rtp-library-shown]");
    if (shown) shown.textContent = String(shownCount);
    const pageSummary = library.querySelector("[data-rehab-page-summary]");
    if (pageSummary) pageSummary.hidden = shownCount === matchingCards.length;
    const hasFilters = Boolean(query || Object.values(filters).some(value => value !== "all"));
    const matches = library.querySelector("[data-rehab-matches]");
    if (matches) matches.hidden = !hasFilters;
    const reset = library.querySelector("[data-medical-rtp-library-reset]");
    if (reset) reset.hidden = !hasFilters;
    const common = library.querySelector(".medical-rtp-common-guides");
    if (common) common.hidden = hasFilters;
    const empty = library.querySelector("[data-medical-rtp-library-empty]");
    if (empty) empty.hidden = matchingCards.length !== 0;
    const loadMore = library.querySelector("[data-medical-rtp-library-more]");
    if (loadMore) {
      const remaining = Math.max(0, matchingCards.length - shownCount);
      loadMore.hidden = remaining === 0;
      loadMore.textContent = `Load ${Math.min(MEDICAL_RTP_LIBRARY_PAGE_SIZE, remaining)} more`;
    }
  };

  const filterMedicalRtpExerciseCatalog = () => {
    const catalog = queryWorkspace(workspaceElement, "[data-medical-rtp-exercise-catalog]");
    if (!catalog) return;
    const scroller = catalog.closest?.("[data-medical-rtp-exercise-overlay-body]");
    if (scroller) scroller.scrollTop = 0;
    const normalize = value => String(value || "").toLowerCase().replace(/[-/]+/g, " ").trim();
    const query = catalog.querySelector("[data-medical-rtp-exercise-search]")?.value?.trim() || "";
    const terms = normalize(query).split(/\s+/);
    const filters = Array.from(catalog.querySelectorAll("[data-medical-rtp-exercise-filter]")).reduce((acc, control) => {
      if (control.type === "radio" && !control.checked) return acc;
      acc[control.dataset.medicalRtpExerciseFilter] = String(control.value || "all").toLowerCase();
      return acc;
    }, {});
    const formatCounts = { all: 0, video: 0, protocol: 0 };
    let visibleCount = 0;
    catalog.querySelectorAll("[data-medical-rtp-exercise]").forEach((card) => {
      const text = normalize(card.dataset.search);
      const matchesQuery = !query || terms.every(term => text.includes(term));
      const matchesPhase = !filters.phase || filters.phase === "all" || String(card.dataset.phase || "").toLowerCase().includes(filters.phase);
      const matchesTissue = !filters.tissue || filters.tissue === "all" || String(card.dataset.tissue || "").toLowerCase().includes(filters.tissue);
      const matchesRisk = !filters.risk || filters.risk === "all" || String(card.dataset.risk || "").toLowerCase() === filters.risk;
      const matchesBody = !filters.body || filters.body === "all" || String(card.dataset.body || "").split("|").includes(filters.body);
      const matchesMedia = !filters.media || filters.media === "all" || card.dataset.media === filters.media;
      const matchesFilters = matchesQuery && matchesPhase && matchesTissue && matchesRisk && matchesBody;
      if (matchesFilters) {
        formatCounts.all++;
        if (card.dataset.media === "video" || card.dataset.media === "protocol") formatCounts[card.dataset.media]++;
      }
      const isVisible = matchesFilters && matchesMedia;
      card.hidden = !isVisible;
      visibleCount += isVisible ? 1 : 0;
    });
    catalog.querySelectorAll("[data-exercise-format-count]").forEach(node => {
      node.textContent = String(formatCounts[node.dataset.exerciseFormatCount]);
    });
    const count = catalog.querySelector("[data-medical-rtp-exercise-count]");
    if (count) count.textContent = String(visibleCount);
    const reset = catalog.querySelector("[data-medical-rtp-exercise-reset]");
    if (reset) reset.hidden = !query && Object.values(filters).every(value => value === "all");
    const empty = catalog.querySelector("[data-medical-rtp-exercise-empty]");
    if (empty) empty.hidden = visibleCount !== 0;
  };

  const closeMedicalRtpExerciseOverlay = () => {
    stopMedicalExerciseVideos(workspaceElement);
    queryWorkspaceAll(workspaceElement, "[data-medical-rtp-exercise-overlay]").forEach((overlay) => {
      overlay.querySelectorAll?.("[data-medical-exercise-video]").forEach(video => video.remove());
      overlay.hidden = true;
      overlay.setAttribute?.("aria-hidden", "true");
    });
    win.document?.body?.classList?.remove?.("medical-rtp-exercise-overlay-open");
  };

  const openMedicalRtpExerciseOverlay = (selectedPlanId = "") => {
    const overlay = queryWorkspace(workspaceElement, "[data-medical-rtp-exercise-overlay]");
    if (!overlay) return;
    const body = overlay.querySelector?.("[data-medical-rtp-exercise-overlay-body]");
    if (body) {
      const current = getMedicalState(state);
      const targets = queryWorkspaceAll(workspaceElement, "[data-medical-rehab-program-panel]").map(panel => {
        const plan = getMedicalPlanById(panel.dataset.medicalRehabProgramPanel);
        const player = current.players.find(item => item.id === plan?.playerId);
        return plan && player ? { id: plan.id, label: `${player.name} / ${plan.injuryType || "Medical plan"}` } : null;
      }).filter(Boolean);
      body.innerHTML = createMedicalRtpExerciseCatalogRenderer({ escapeHtml }).renderExerciseCatalog({ targets, selectedPlanId, canEdit: canEdit() });
      body.dataset.medicalRtpExerciseLoaded = "true";
    }
    closeMedicalRtpGuideDraftModal();
    closeMedicalRtpProfileModal();
    overlay.hidden = false;
    overlay.removeAttribute?.("aria-hidden");
    win.document?.body?.classList?.add?.("medical-rtp-exercise-overlay-open");
    filterMedicalRtpExerciseCatalog();
    overlay.querySelector?.("[role='dialog']")?.focus?.();
  };

  return {
    filterMedicalRtpLibrary, filterMedicalRtpExerciseCatalog, closeMedicalRtpExerciseOverlay,
    openMedicalRtpExerciseOverlay,
  };
}
