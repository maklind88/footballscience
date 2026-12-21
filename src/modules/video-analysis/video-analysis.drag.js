import {
  groupCodingTemplateButtons, moveCodingTemplateGroup, moveCodingButtonInTemplate,
} from "./services/codingTemplateService.js";
import { ensureRuntime } from "./video-analysis.runtime.js";
import { eventElement } from "./video-analysis.dom-events.js";
import { movePresentationItemToSection } from "./services/presentationService.js";

function presentationDropTarget(target) {
  const itemTarget = target?.closest?.("[data-video-analysis-presentation-drop-item]");
  if (itemTarget) {
    const [sectionId, beforeItemId] = String(itemTarget.dataset.videoAnalysisPresentationDropItem || "").split(":");
    return { sectionId, beforeItemId };
  }
  const emptyTarget = target?.closest?.("[data-video-analysis-presentation-drop-empty]");
  if (emptyTarget) return { sectionId: emptyTarget.dataset.videoAnalysisPresentationDropEmpty || "", beforeItemId: "" };
  const sectionTarget = target?.closest?.("[data-video-analysis-presentation-drop-section]");
  if (sectionTarget) return { sectionId: sectionTarget.dataset.videoAnalysisPresentationDropSection || "", beforeItemId: "" };
  return null;
}

function templateDropTarget(target) {
  const groupTarget = target?.closest?.("[data-video-analysis-template-drop-group]");
  if (groupTarget) {
    return { type: "group", group: groupTarget.dataset.videoAnalysisTemplateDropGroup || "" };
  }
  const buttonTarget = target?.closest?.("[data-video-analysis-template-drop-button]");
  if (buttonTarget) {
    const [group, beforeButtonId] = String(buttonTarget.dataset.videoAnalysisTemplateDropButton || "").split(":");
    return { type: "button", group, beforeButtonId };
  }
  const emptyButtonTarget = target?.closest?.("[data-video-analysis-template-drop-button-empty]");
  if (emptyButtonTarget) {
    return { type: "button", group: emptyButtonTarget.dataset.videoAnalysisTemplateDropButtonEmpty || "", beforeButtonId: "" };
  }
  return null;
}

export function codingTemplateBuilderPatch(state = {}, patch = {}, dirty = false) {
  return {
    ...(state.codingSession || {}),
    ...(dirty ? { templateDirty: true } : {}),
    templateBuilder: {
      ...(state.codingSession?.templateBuilder || {}),
      ...patch,
    },
  };
}

export function firstButtonInGroup(template = {}, groupLabel = "") {
  const group = groupCodingTemplateButtons(template).find((item) => item.label === groupLabel);
  return group?.buttons?.[0] || null;
}

export function selectedButtonFallback(template = {}, preferredButtonId = "", preferredGroup = "") {
  const buttons = template.buttons || [];
  return buttons.find((item) => item.id === preferredButtonId)
    || firstButtonInGroup(template, preferredGroup)
    || buttons[0]
    || null;
}

export function newlyAddedTemplateButton(previous, template) {
  const previousIds = new Set((previous?.buttons || []).map(item => item.id));
  return template.buttons.find(item => !previousIds.has(item.id));
}

export function handleDragStart(event, context = {}) {
  ensureRuntime(context);
  const target = eventElement(event);
  const templateGroup = target?.closest?.("[data-video-analysis-template-drag-group]");
  if (templateGroup) {
    const groupLabel = templateGroup.dataset.videoAnalysisTemplateDragGroup || "";
    if (!groupLabel) return false;
    event.dataTransfer?.setData("text/plain", `video-analysis-template-group:${groupLabel}`);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    return true;
  }
  const templateButton = target?.closest?.("[data-video-analysis-template-drag-button]");
  if (templateButton) {
    const buttonId = templateButton.dataset.videoAnalysisTemplateDragButton || "";
    if (!buttonId) return false;
    event.dataTransfer?.setData("text/plain", `video-analysis-template-button:${buttonId}`);
    if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
    return true;
  }
  const item = target?.closest?.("[data-video-analysis-presentation-drag-item]");
  if (!item) return false;
  const itemId = item.dataset.videoAnalysisPresentationDragItem || "";
  if (!itemId) return false;
  event.dataTransfer?.setData("text/plain", itemId);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
  return true;
}

export function handleDragOver(event, context = {}) {
  ensureRuntime(context);
  const target = eventElement(event);
  if (!presentationDropTarget(target) && !templateDropTarget(target)) return false;
  event.preventDefault?.();
  if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
  return true;
}

export function handleDrop(event, context = {}) {
  const run = ensureRuntime(context);
  const target = eventElement(event);
  const templateTarget = templateDropTarget(target);
  const transfer = event.dataTransfer?.getData("text/plain") || "";
  if (templateTarget) {
    event.preventDefault?.();
    run.store.update((state) => {
      if (transfer.startsWith("video-analysis-template-group:") && templateTarget.type === "group") {
        const groupLabel = transfer.replace("video-analysis-template-group:", "");
        const template = moveCodingTemplateGroup(state.template || {}, groupLabel, templateTarget.group);
        return {
          ...state,
          template,
          codingSession: codingTemplateBuilderPatch(state, { selectedGroup: groupLabel }, true),
          message: "Tag group reordered.",
          error: "",
        };
      }
      if (transfer.startsWith("video-analysis-template-button:") && templateTarget.type === "group") {
        const buttonId = transfer.replace("video-analysis-template-button:", "");
        const template = moveCodingButtonInTemplate(state.template || {}, buttonId, templateTarget.group, "");
        return {
          ...state,
          template,
          codingSession: codingTemplateBuilderPatch(state, {
            selectedGroup: templateTarget.group,
            selectedButtonId: buttonId,
            newButtonGroup: templateTarget.group,
          }, true),
          message: "Tag button moved to group.",
          error: "",
        };
      }
      if (transfer.startsWith("video-analysis-template-button:") && templateTarget.type === "button") {
        const buttonId = transfer.replace("video-analysis-template-button:", "");
        const template = moveCodingButtonInTemplate(state.template || {}, buttonId, templateTarget.group, templateTarget.beforeButtonId);
        return {
          ...state,
          template,
          codingSession: codingTemplateBuilderPatch(state, {
            selectedGroup: templateTarget.group,
            selectedButtonId: buttonId,
          }, true),
          message: "Tag button reordered.",
          error: "",
        };
      }
      return state;
    });
    return true;
  }
  const dropTarget = presentationDropTarget(target);
  if (!dropTarget?.sectionId) return false;
  const itemId = transfer;
  if (!itemId || itemId === dropTarget.beforeItemId) return false;
  event.preventDefault?.();
  run.store.update((state) => {
    const targetSection = (state.presentation?.current?.sections || []).find((section) => section.id === dropTarget.sectionId);
    const beforeIndex = dropTarget.beforeItemId
      ? Math.max(0, (targetSection?.items || []).findIndex((item) => item.id === dropTarget.beforeItemId))
      : (targetSection?.items || []).length;
    return {
      ...state,
      presentation: {
        ...(state.presentation || {}),
        activeSectionId: dropTarget.sectionId,
        selectedItemId: itemId,
        current: movePresentationItemToSection(state.presentation?.current, itemId, dropTarget.sectionId, beforeIndex),
      },
    };
  });
  return true;
}
