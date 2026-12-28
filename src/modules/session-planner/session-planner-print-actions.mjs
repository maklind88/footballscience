import { fitCoachSheet } from "./session-planner-print-fit.mjs";

export function createSessionPlannerPrintActions({ deps, goalkeeperPlan, local, renderSessionPlannerWorkspace }) {
  const {
    getElement, sessionPlannerPrintPaperOptions, sessionPlannerPrintRenderer,
    sessionPlannerPrintSectionOptions, win,
  } = deps;

  function syncSessionPlannerPrintModeClass() {
    document.body?.classList.toggle("is-session-printing", Boolean(local.sessionPlannerPrintOverlayOpen));
  }
  function setSessionPlannerPrintOverlayOpen(isOpen) {
    local.sessionPlannerPrintOverlayOpen = Boolean(isOpen);
    if (local.sessionPlannerPrintOverlayOpen) {
      local.sessionPlannerAddMenuOpen = false;
      local.sessionPlannerLibraryOpen = false;
      local.sessionPlannerVisualPreviewOpen = false;
      local.sessionPlannerTacticalboardOpen = false;
      local.sessionPlannerPlayerBoardOpen = false;
      local.sessionPlannerPlayerBoardAssistantOpen = false;
      ensureSessionPlannerPrintPageStyle();
    }
    syncSessionPlannerPrintModeClass();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }

  function updateSessionPlannerPrintPaper(value) {
    if (!sessionPlannerPrintPaperOptions[value]) {
      return;
    }
    local.sessionPlannerPrintPaper = value;
    ensureSessionPlannerPrintPageStyle();
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function updateSessionPlannerPrintSection(sectionKey, isEnabled) {
    if (sectionKey !== "singleSide" && !sessionPlannerPrintSectionOptions.some((option) => option.key === sectionKey)) {
      return;
    }
    local.sessionPlannerPrintSections = {
      ...local.sessionPlannerPrintSections,
      [sectionKey]: Boolean(isEnabled),
    };
    renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
  }
  function ensureSessionPlannerPrintPageStyle() {
    const paper = sessionPlannerPrintRenderer.getPaperOption(local.sessionPlannerPrintPaper);
    let styleElement = getElement("sessionPlannerPrintPageStyle");
    if (!styleElement) {
      styleElement = document.createElement("style");
      styleElement.id = "sessionPlannerPrintPageStyle";
      document.head.appendChild(styleElement);
    }
    const margin = goalkeeperPlan.getMode() === "gk" ? "12mm" : "0";
    styleElement.textContent = `
@page { size: ${paper.pageSize}; margin: ${margin}; }
@media print {
  body.is-session-printing .session-print-root,
  body.is-session-printing .session-print-root *,
  body.is-session-printing .session-print-document,
  body.is-session-printing .session-print-document * {
    visibility: visible !important;
  }
}`;
  }
  function removeSessionPlannerPrintRoot() {
    document.querySelectorAll("[data-session-print-root]").forEach((element) => element.remove());
    local.sessionPlannerPrintRootElement = null;
  }
  function prepareSessionPlannerPrintRoot() {
    removeSessionPlannerPrintRoot();
    const printDocument = document.querySelector("[data-session-print-document]");
    if (!printDocument) {
      return false;
    }
    const preview = printDocument.parentElement;
    const enlarged = preview.classList.contains("is-board-preview");
    if (enlarged) preview.classList.remove("is-board-preview");
    fitCoachSheet(preview);
    if (enlarged) preview.classList.add("is-board-preview");
    local.sessionPlannerPrintRootElement = document.createElement("div");
    local.sessionPlannerPrintRootElement.className = "session-print-root";
    local.sessionPlannerPrintRootElement.dataset.sessionPrintRoot = "";
    local.sessionPlannerPrintRootElement.appendChild(printDocument.cloneNode(true));
    document.body.appendChild(local.sessionPlannerPrintRootElement);
    return true;
  }
  function printSessionPlannerCurrentSession() {
    if (!local.sessionPlannerPrintOverlayOpen) {
      local.sessionPlannerPrintOverlayOpen = true;
      syncSessionPlannerPrintModeClass();
      renderSessionPlannerWorkspace({ preserveDateStripScroll: true });
    }
    syncSessionPlannerPrintModeClass();
    ensureSessionPlannerPrintPageStyle();
    win.requestAnimationFrame(() => {
      if (prepareSessionPlannerPrintRoot()) {
        win.print();
      }
    });
  }

  return {
    ensureSessionPlannerPrintPageStyle, prepareSessionPlannerPrintRoot, printSessionPlannerCurrentSession,
    removeSessionPlannerPrintRoot, setSessionPlannerPrintOverlayOpen, syncSessionPlannerPrintModeClass,
    updateSessionPlannerPrintPaper, updateSessionPlannerPrintSection,
  };
}
