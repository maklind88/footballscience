import {
  groupCodingTemplateButtons, addCodingButtonGroupToTemplate, addCodingButtonToTemplate,
  findTemplateButton, duplicateCodingButtonInTemplate, removeCodingButtonFromTemplate,
  moveCodingGroupByStep, moveCodingButtonByStep, updateCodingButtonField,
} from "./services/codingTemplateService.js";
import {
  newlyAddedTemplateButton, codingTemplateBuilderPatch, selectedButtonFallback, firstButtonInGroup,
} from "./video-analysis.drag.js";
import { UNHANDLED_CLICK } from "./video-analysis.dom-events.js";
import { applyMomentAction, applyCodeButton, applyPlayerQuickTag } from "./video-analysis.tag-actions.js";
import {
  openUnitEditor, addUnitEditorDraftOption, removeUnitEditorDraftOption, saveUnitEditorOptions,
  createUnitTagFromCapture,
} from "./video-analysis.unit-tags.js";
import {
  closeUnitEditorState, closeUnitPickerState, closeMiniGamePrinciplePickerState,
} from "./services/tagPanelStateService.js";
import { runTagButtonAction } from "./services/tagButtonFeedbackService.js";
import {
  toggleMiniGamePrincipleForActiveClip, saveMiniGamePrinciplesForActiveClip,
} from "./video-analysis.principles.js";
import { currentPlayheadMs } from "./video-analysis.context.js";

export function handleTemplateClick({ target, run }) {
  const panelModeButton = target.closest("[data-video-analysis-panel-mode]");
  if (panelModeButton) {
    if (run.store.getState().status === "archiving-template") return true;
    if (panelModeButton.dataset.videoAnalysisPanelMode === "use" && run.store.getState().codingSession?.templateDraftBaseId) {
      void run.tagPanels.changePanel("close");
      return true;
    }
    run.store.update((state) => ({
      ...state,
      codingSession: {
        ...(state.codingSession || {}),
        panelMode: panelModeButton.dataset.videoAnalysisPanelMode || "use",
        templateBuilder: {
          ...(state.codingSession?.templateBuilder || {}),
          selectedGroup: state.codingSession?.templateBuilder?.selectedGroup || groupCodingTemplateButtons(state.template || {})[0]?.label || "Custom",
          selectedButtonId: state.codingSession?.templateBuilder?.selectedButtonId
            || groupCodingTemplateButtons(state.template || {})[0]?.buttons?.[0]?.id
            || "",
        },
      },
    }));
    return true;
  }
  const createTagPanel = target.closest("[data-video-analysis-create-tag-panel]");
  if (createTagPanel) {
    createTagPanel.focus({ preventScroll: true });
    void run.tagPanels.changePanel(createTagPanel.dataset.videoAnalysisCreateTagPanel);
    return true;
  }
  if (target.closest("[data-video-analysis-archive-tag-panel]")) {
    void run.tagPanels.archive();
    return true;
  }
  if (target.closest("[data-video-analysis-save-template]")) {
    void run.tagPanels.save();
    return true;
  }
  const addTemplateGroup = target.closest("[data-video-analysis-add-button-group]");
  if (addTemplateGroup) {
    addTemplateGroup.focus({ preventScroll: true });
    run.store.update((state) => {
      const groupName = state.codingSession?.templateBuilder?.newGroupName || "Custom";
      const template = addCodingButtonGroupToTemplate(state.template || {}, groupName);
      const selectedButton = newlyAddedTemplateButton(state.template, template);
      return {
        ...state,
        template,
        codingSession: codingTemplateBuilderPatch(state, {
          newGroupName: "",
          newButtonGroup: groupName,
          selectedGroup: selectedButton?.group || groupName,
          selectedButtonId: selectedButton?.id || "",
        }, true),
        message: "Tag group added.",
        error: "",
      };
    });
    return true;
  }
  const groupAddButton = target.closest("[data-video-analysis-add-code-button-group]");
  if (groupAddButton) {
    groupAddButton.focus({ preventScroll: true });
    const groupName = groupAddButton.dataset.videoAnalysisAddCodeButtonGroup || "Custom";
    run.store.update((state) => {
      const template = addCodingButtonToTemplate(state.template || {}, { group: groupName });
      const selectedButton = newlyAddedTemplateButton(state.template, template);
      return {
        ...state,
        template,
        codingSession: codingTemplateBuilderPatch(state, {
          newButtonGroup: groupName,
          selectedGroup: selectedButton?.group || groupName,
          selectedButtonId: selectedButton?.id || "",
        }, true),
        message: "Tag button added.",
        error: "",
      };
    });
    return true;
  }
  if (target.closest("[data-video-analysis-add-code-button]")) {
    run.store.update((state) => {
      const groups = (state.template?.buttons || []).map((button) => button.group || "Custom");
      const groupName = state.codingSession?.templateBuilder?.newButtonGroup || groups[0] || "Custom";
      const template = addCodingButtonToTemplate(state.template || {}, { group: groupName });
      const selectedButton = selectedButtonFallback(template, "", groupName);
      return {
        ...state,
        template,
        codingSession: codingTemplateBuilderPatch(state, {
          newButtonGroup: groupName,
          selectedGroup: groupName,
          selectedButtonId: selectedButton?.id || "",
        }, true),
        message: "Tag button added.",
        error: "",
      };
    });
    return true;
  }
  const duplicateCodeButton = target.closest("[data-video-analysis-duplicate-code-button]");
  if (duplicateCodeButton) {
    duplicateCodeButton.focus({ preventScroll: true });
    run.store.update((state) => {
      const source = findTemplateButton(state.template || {}, duplicateCodeButton.dataset.videoAnalysisDuplicateCodeButton);
      const template = duplicateCodingButtonInTemplate(state.template || {}, duplicateCodeButton.dataset.videoAnalysisDuplicateCodeButton);
      const selectedButton = newlyAddedTemplateButton(state.template, template);
      return {
        ...state,
        template,
        codingSession: codingTemplateBuilderPatch(state, {
          selectedGroup: selectedButton?.group || source?.group || state.codingSession?.templateBuilder?.selectedGroup || "Custom",
          selectedButtonId: selectedButton?.id || "",
        }, true),
        message: "Tag button duplicated.",
        error: "",
      };
    });
    return true;
  }
  const removeCodeButton = target.closest("[data-video-analysis-remove-code-button]");
  if (removeCodeButton) {
    removeCodeButton.focus({ preventScroll: true });
    run.store.update((state) => {
      const removed = findTemplateButton(state.template || {}, removeCodeButton.dataset.videoAnalysisRemoveCodeButton);
      const template = removeCodingButtonFromTemplate(state.template || {}, removeCodeButton.dataset.videoAnalysisRemoveCodeButton);
      const selectedButton = selectedButtonFallback(template, "", removed?.group || state.codingSession?.templateBuilder?.selectedGroup || "");
      return {
        ...state,
        template,
        codingSession: codingTemplateBuilderPatch(state, {
          selectedGroup: selectedButton?.group || removed?.group || state.codingSession?.templateBuilder?.selectedGroup || "Custom",
          selectedButtonId: selectedButton?.id || "",
        }, true),
        message: "Tag button archived from this panel.",
        error: "",
      };
    });
    return true;
  }
  const selectTemplateGroup = target.closest("[data-video-analysis-template-select-group]");
  if (selectTemplateGroup) {
    selectTemplateGroup.focus({ preventScroll: true });
    const selectedGroup = selectTemplateGroup.dataset.videoAnalysisTemplateSelectGroup || "Custom";
    const selectedButton = firstButtonInGroup(run.store.getState().template || {}, selectedGroup);
    run.store.update((state) => ({
      ...state,
      codingSession: codingTemplateBuilderPatch(state, {
        selectedGroup,
        selectedButtonId: selectedButton?.id || "",
        newButtonGroup: selectedGroup,
      }),
    }));
    return true;
  }
  const selectTemplateButton = target.closest("[data-video-analysis-template-select-button], [data-panel-preview-id]");
  if (selectTemplateButton) {
    selectTemplateButton.focus({ preventScroll: true });
    const buttonId = selectTemplateButton.dataset.videoAnalysisTemplateSelectButton || selectTemplateButton.dataset.panelPreviewId || "";
    const button = findTemplateButton(run.store.getState().template || {}, buttonId);
    run.store.update((state) => ({
      ...state,
      codingSession: codingTemplateBuilderPatch(state, {
        selectedButtonId: buttonId,
        selectedGroup: button?.group || state.codingSession?.templateBuilder?.selectedGroup || "Custom",
        newButtonGroup: button?.group || state.codingSession?.templateBuilder?.newButtonGroup || "Custom",
      }),
    }));
    return true;
  }
  const moveTemplateGroup = target.closest("[data-video-analysis-template-move-group]");
  if (moveTemplateGroup) {
    const [groupLabel, direction] = String(moveTemplateGroup.dataset.videoAnalysisTemplateMoveGroup || "").split(":");
    run.store.update((state) => ({
      ...state,
      template: moveCodingGroupByStep(state.template || {}, groupLabel, Number(direction || 0)),
      codingSession: codingTemplateBuilderPatch(state, { selectedGroup: groupLabel }, true),
      message: "Tag group reordered.",
      error: "",
    }));
    return true;
  }
  const moveTemplateButton = target.closest("[data-video-analysis-template-move-button]");
  if (moveTemplateButton) {
    const [buttonId, direction] = String(moveTemplateButton.dataset.videoAnalysisTemplateMoveButton || "").split(":");
    const button = findTemplateButton(run.store.getState().template || {}, buttonId);
    run.store.update((state) => ({
      ...state,
      template: moveCodingButtonByStep(state.template || {}, buttonId, Number(direction || 0)),
      codingSession: codingTemplateBuilderPatch(state, {
        selectedGroup: button?.group || state.codingSession?.templateBuilder?.selectedGroup || "Custom",
        selectedButtonId: buttonId,
      }, true),
      message: "Tag button reordered.",
      error: "",
    }));
    return true;
  }
  const colorPreset = target.closest("[data-video-analysis-button-color-preset]");
  if (colorPreset) {
    const [buttonId, color] = String(colorPreset.dataset.videoAnalysisButtonColorPreset || "").split(":");
    run.store.update((state) => ({
      ...state,
      template: updateCodingButtonField(state.template || {}, buttonId, "color", color),
      codingSession: codingTemplateBuilderPatch(state, { selectedButtonId: buttonId }, true),
      message: "Button color updated.",
      error: "",
    }));
    return true;
  }
  return UNHANDLED_CLICK;
}

export function handleTagClick({ target, context, run }) {
  if (target.closest("[data-video-analysis-unit-open]")) {
    return applyMomentAction("unit", context);
  }
  if (target.closest("[data-video-analysis-unit-edit-open]")) {
    return openUnitEditor(context);
  }
  if (target.closest("[data-video-analysis-unit-editor-close]")) {
    run.store.update((state) => closeUnitEditorState(state));
    return true;
  }
  if (target.closest("[data-video-analysis-unit-editor-add]")) {
    return addUnitEditorDraftOption(context);
  }
  const unitEditorRemove = target.closest("[data-video-analysis-unit-editor-remove]");
  if (unitEditorRemove) {
    return removeUnitEditorDraftOption(unitEditorRemove.dataset.videoAnalysisUnitEditorRemove, context);
  }
  if (target.closest("[data-video-analysis-unit-editor-save]")) {
    return saveUnitEditorOptions(context);
  }
  if (target.closest("[data-video-analysis-unit-close]")) {
    run.store.update((state) => closeUnitPickerState(state));
    return true;
  }
  const unitTagButton = target.closest("[data-video-analysis-unit-tag]");
  if (unitTagButton) {
    runTagButtonAction(run.store, "unit", () => createUnitTagFromCapture(unitTagButton.dataset.videoAnalysisUnitTag, context));
    return true;
  }
  const outcomeTagButton = target.closest("[data-video-analysis-outcome-tag]");
  if (outcomeTagButton) {
    applyMomentAction(outcomeTagButton.dataset.videoAnalysisOutcomeTag, context);
    return true;
  }
  if (target.closest("[data-video-analysis-mg-principles-open]")) {
    return applyMomentAction("mg", context);
  }
  if (target.closest("[data-video-analysis-mg-principles-close]")) {
    run.store.update((state) => closeMiniGamePrinciplePickerState(state));
    return true;
  }
  const miniGameToggle = target.closest("[data-video-analysis-mg-principle-toggle]");
  if (miniGameToggle) {
    const id = miniGameToggle.dataset.videoAnalysisMgPrincipleToggle;
    runTagButtonAction(run.store, "mg", () => toggleMiniGamePrincipleForActiveClip(id, context));
    return true;
  }
  if (target.closest("[data-video-analysis-mg-principles-clear]")) {
    run.store.update((state) => ({
      ...state,
      codingSession: {
        ...(state.codingSession || {}),
        miniGamePrincipleDraftIds: [],
        miniGamePrinciplePickerOpen: true,
        miniGamePrincipleSearch: "",
      },
    }));
    return true;
  }
  if (target.closest("[data-video-analysis-mg-principles-apply]")) {
    saveMiniGamePrinciplesForActiveClip(context);
    return true;
  }
  const codeButton = target.closest("[data-video-analysis-code-button]");
  if (codeButton) {
    const id = codeButton.dataset.videoAnalysisCodeButton;
    runTagButtonAction(run.store, `code:${id}`, () => applyCodeButton(id, context));
    return true;
  }
  const playerTagButton = target.closest("[data-video-analysis-player-tag]");
  if (playerTagButton) {
    const id = playerTagButton.dataset.videoAnalysisPlayerTag;
    runTagButtonAction(run.store, `player:${id}`, () => applyPlayerQuickTag(id, context));
    return true;
  }
  const descriptorButton = target.closest("[data-video-analysis-descriptor-button]");
  if (descriptorButton) {
    const [key, ...valueParts] = String(descriptorButton.dataset.videoAnalysisDescriptorButton || "").split(":");
    run.store.update((state) => ({
      ...state,
      draft: { ...state.draft, [key]: valueParts.join(":") },
      message: valueParts.join(":") ? "Descriptor applied." : "Descriptor cleared.",
      error: "",
    }));
    return true;
  }
  const markButton = target.closest("[data-video-analysis-mark]");
  if (markButton) {
    const currentMs = currentPlayheadMs(context, run.store.getState());
    run.store.update((state) => ({
      ...state,
      draft: {
        ...state.draft,
        [markButton.dataset.videoAnalysisMark === "start" ? "startMs" : "endMs"]: currentMs,
      },
      codingSession: {
        ...(state.codingSession || {}),
        manualInMs: markButton.dataset.videoAnalysisMark === "start" ? currentMs : state.codingSession?.manualInMs,
      },
    }));
    return true;
  }
  return UNHANDLED_CLICK;
}
