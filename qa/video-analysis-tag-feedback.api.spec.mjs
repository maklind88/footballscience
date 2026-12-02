import { expect, test } from "@playwright/test";
import { renderCodingTemplateBuilder } from "../src/modules/video-analysis/components/CodingTemplateBuilder.js";
import { renderUnitPicker } from "../src/modules/video-analysis/components/UnitOutcomeTags.js";
import { renderMiniGamePrinciplePicker } from "../src/modules/video-analysis/components/MiniGamePrinciplePicker.js";
import { renderTagButtonFeedback, runTagButtonAction, TAG_BUTTON_FEEDBACK_MS } from "../src/modules/video-analysis/services/tagButtonFeedbackService.js";
import { codingHotkeyFromEvent, formatCodingHotkey } from "../src/modules/video-analysis/services/codingHotkeys.js";
import { findButtonByHotkey, templateHotkeyIssues } from "../src/modules/video-analysis/services/codingTemplateService.js";
import { handleVideoAnalysisShortcut } from "../src/modules/video-analysis/services/keyboardShortcutService.js";

function createStore() {
  let state = {
    status: "ready", error: "", match: { id: "match" }, video: { id: "video" },
    draft: { subPhase: "Build Up", phase: "In Possession", outcome: "Neutral", playerId: "p1", unit: "Midfield" },
    codingSession: {
      activeButtonId: "build-up", lastPlayerTagId: "p1", lastUnitTag: "Midfield", lastOutcomeTag: "Development",
      miniGamePrincipleDraftIds: ["drive-past-press"],
    },
    players: [{ id: "p1", name: "Alex Morgan" }],
    template: { buttons: [{ id: "build-up", group: "Sub-phase", type: "subPhase", value: "Build Up", label: "Build Up" }] },
  };
  return { getState: () => state, update: fn => { state = fn(state); } };
}

test("tag panel does not select defaults or previously completed tags", () => {
  const html = renderCodingTemplateBuilder(createStore().getState());
  const buttons = html.match(/<button\b[^>]*>/g) || [];
  expect(buttons.filter(button => /is-active/.test(button))).toEqual([]);
  expect(html).toContain('video-analysis-code-button__label">MG Principle</span>');
  expect(html).toContain('video-analysis-code-button__label">Unit</span>');
  expect(html).not.toContain("selected</small>");
  expect(html).not.toContain("video-analysis-tag-feedback");
});

test("tag panel keeps only an unfinished duration recording active", () => {
  const state = createStore().getState();
  state.codingSession.openTag = { buttonId: "build-up", startMs: 1000 };
  expect(renderCodingTemplateBuilder(state)).toContain('class="video-analysis-code-button is-active"');
  state.codingSession.openTag = null;
  expect(renderCodingTemplateBuilder(state)).not.toContain('class="video-analysis-code-button is-active"');
});

test("shortcuts distinguish modifiers and reject visible duplicates and reserved keys", () => {
  const template = { buttons: [
    { id: "legacy", hotkey: "b", group: "Outcome" },
    { id: "plain", hotkey: "B", group: "Sub-phase" },
    { id: "mac", hotkey: "COMMAND + b", group: "Sub-phase" },
    { id: "ctrl", hotkey: "Ctrl+B", group: "Sub-phase" },
    { id: "browser", hotkey: "cmd+h", group: "Sub-phase" },
  ] };
  expect(formatCodingHotkey(" command + b ")).toBe("CMD+B");
  expect(codingHotkeyFromEvent({ key: "B", metaKey: true })).toBe("cmd+b");
  expect(codingHotkeyFromEvent({ key: "b", ctrlKey: true, metaKey: true })).toBe("");
  expect(codingHotkeyFromEvent({ key: "b", ctrlKey: true, shiftKey: true })).toBe("");
  expect(findButtonByHotkey(template, "b")?.id).toBe("plain");
  expect(findButtonByHotkey(template, "CMD+B")?.id).toBe("mac");
  expect(findButtonByHotkey(template, "CTRL+B")?.id).toBe("ctrl");
  expect(findButtonByHotkey(template, "CMD+H")).toBeNull();
  expect(templateHotkeyIssues(template, "plain")).toEqual([]);
  expect(templateHotkeyIssues(template, "browser")[0].type).toBe("reserved");
  template.buttons.push({ id: "duplicate", hotkey: "meta+b", group: "Sub-phase" });
  expect(templateHotkeyIssues(template, "mac")[0].type).toBe("duplicate");
  expect(findButtonByHotkey(template, "cmd+b")).toBeNull();
});

test("tag shortcuts ignore repeats, input fields and unrelated modifiers", () => {
  const target = {};
  const dispatched = [];
  const template = { buttons: [{ id: "transition", hotkey: "o" }, { id: "press", hotkey: "ctrl+b" }] };
  const env = {
    root: { contains: () => true },
    getState: () => ({ template }),
    applyCodeButton: id => dispatched.push(id),
    trimSelectedClipByKeyboard: () => dispatched.push("trim"),
  };
  const press = props => handleVideoAnalysisShortcut({ target, preventDefault() {}, ...props }, env);
  expect(press({ key: "b", ctrlKey: true })).toBe(true);
  expect(press({ key: "b", ctrlKey: true, repeat: true })).toBe(true);
  expect(press({ key: "b", ctrlKey: true, target: { tagName: "INPUT" } })).toBe(false);
  expect(press({ key: "b", altKey: true })).toBe(false);
  expect(press({ key: "b", metaKey: true })).toBe(false);
  expect(press({ key: "o" })).toBe(true);
  expect(press({ key: "o", ctrlKey: true })).toBe(true);
  expect(dispatched).toEqual(["press", "transition", "trim"]);
});

test("new Unit choice is empty while an open MG selection keeps its checked choices", () => {
  const state = createStore().getState();
  state.codingSession.unitPickerOpen = true;
  expect(renderUnitPicker(state)).not.toContain("is-active");
  state.codingSession.miniGamePrinciplePickerOpen = true;
  expect(renderMiniGamePrinciplePicker(state)).toContain('class="video-analysis-mg-principle-chip is-active"');
});

test("success feedback expires across repaints without modifying coding data", async () => {
  const store = createStore();
  const draft = structuredClone(store.getState().draft);
  expect(await runTagButtonAction(store, "code:build-up", async () => true, () => 100)).toBe(true);
  expect(renderTagButtonFeedback(store.getState(), "code:build-up", 100)).toContain("animation-delay:-0ms");
  expect(renderTagButtonFeedback(store.getState(), "code:build-up", 650)).toContain("animation-delay:-550ms");
  expect(renderTagButtonFeedback(store.getState(), "code:build-up", 100 + TAG_BUTTON_FEEDBACK_MS)).toBe("");
  expect(renderTagButtonFeedback(store.getState(), "code:build-up", 90)).toBe("");
  expect(store.getState().draft).toEqual(draft);
});

test("quick tags have independent feedback and repeat tagging restarts only its button", async () => {
  const store = createStore();
  await runTagButtonAction(store, "player:p1", async () => true, () => 100);
  await runTagButtonAction(store, "outcome", async () => true, () => 200);
  await runTagButtonAction(store, "player:p1", async () => true, () => 500);
  expect(renderTagButtonFeedback(store.getState(), "player:p1", 600)).toContain("animation-delay:-100ms");
  expect(renderTagButtonFeedback(store.getState(), "outcome", 600)).toContain("animation-delay:-400ms");
  await runTagButtonAction(store, "unit", async () => true, () => 500 + TAG_BUTTON_FEEDBACK_MS);
  expect(Object.keys(store.getState().codingSession.tagButtonFeedback)).toEqual(["unit"]);
});

test("pending feedback blocks only the same button until the action settles", async () => {
  const store = createStore();
  let finish;
  const save = new Promise(resolve => { finish = resolve; });
  let attempts = 0;
  const action = () => { attempts++; return save; };
  const first = runTagButtonAction(store, "code:build-up", action, () => 200);
  expect(renderTagButtonFeedback(store.getState(), "code:build-up", 100)).toContain('data-feedback-state="pending"');
  expect(await runTagButtonAction(store, "code:build-up", action, () => 150)).toBe(false);
  expect(await runTagButtonAction(store, "player:p1", async () => true, () => 150)).toBe(true);
  expect(renderTagButtonFeedback(store.getState(), "code:build-up", 150)).toContain('data-feedback-state="pending"');
  finish(true);
  expect(await first).toBe(true);
  expect(attempts).toBe(1);
  expect(renderTagButtonFeedback(store.getState(), "code:build-up", 200)).toContain('data-feedback-state="confirmed"');
});

test("a late result from the previous video cannot clear a pending action in the new video", async () => {
  const store = createStore();
  let finishPrevious;
  let finishCurrent;
  const previous = new Promise(resolve => { finishPrevious = resolve; });
  const current = new Promise(resolve => { finishCurrent = resolve; });
  const first = runTagButtonAction(store, "code:build-up", () => previous, () => 150);
  store.update(state => ({ ...state, video: { id: "other" } }));
  expect(renderTagButtonFeedback(store.getState(), "code:build-up", 100)).toBe("");
  const second = runTagButtonAction(store, "code:build-up", () => current, () => 200);
  finishPrevious(true);
  await first;
  expect(renderTagButtonFeedback(store.getState(), "code:build-up", 150)).toContain('data-feedback-state="pending"');
  finishCurrent(true);
  await second;
  expect(renderTagButtonFeedback(store.getState(), "code:build-up", 200)).toContain('data-feedback-state="confirmed"');
});

test("failed actions and actions completed in another video never show success", async () => {
  for (const mode of ["false", "error", "pending", "recording", "changed-video"]) {
    const store = createStore();
    await runTagButtonAction(store, "code:build-up", async () => {
      if (mode === "error") store.update(state => ({ ...state, error: "Save failed" }));
      if (mode === "pending") store.update(state => ({ ...state, status: "saving-clip" }));
      if (mode === "recording") store.getState().codingSession.openTag = { buttonId: "build-up" };
      if (mode === "changed-video") store.update(state => ({ ...state, video: { id: "other" } }));
      return mode !== "false";
    }, () => 100);
    expect(renderTagButtonFeedback(store.getState(), "code:build-up", 150), mode).toBe("");
  }
});

test("retrying a button clears previous success feedback even when the retry fails", async () => {
  const store = createStore();
  await runTagButtonAction(store, "player:p1", async () => true, () => 100);
  expect(renderTagButtonFeedback(store.getState(), "player:p1", 150)).not.toBe("");
  await runTagButtonAction(store, "player:p1", async () => false, () => 200);
  expect(renderTagButtonFeedback(store.getState(), "player:p1", 250)).toBe("");
});

test("unexpected errors also clear pending feedback so the coach can retry", async () => {
  const store = createStore();
  await expect(runTagButtonAction(store, "player:p1", () => { throw new Error("Test error"); })).rejects.toThrow("Test error");
  expect(renderTagButtonFeedback(store.getState(), "player:p1")).toBe("");
  expect(await runTagButtonAction(store, "player:p1", async () => true)).toBe(true);
});
