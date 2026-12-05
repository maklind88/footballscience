import { codingHotkeyFromEvent, codingHotkeyIssue, formatCodingHotkey } from "../services/codingHotkeys.js";

const editor = ".video-analysis-template-overlay__panel";
const pressedButton = '[data-video-analysis-template-select-button][aria-pressed="true"]';
const closeButton = ".video-analysis-template-close";

const activeButtonId = panel => panel?.querySelector(pressedButton)?.dataset.videoAnalysisTemplateSelectButton;

function revealInList(item) {
  const list = item.closest(".video-analysis-builder-list");
  const row = item.getBoundingClientRect();
  const bounds = list.getBoundingClientRect();
  if (row.top < bounds.top) list.scrollTop -= bounds.top - row.top;
  else if (row.bottom > bounds.bottom) list.scrollTop += row.bottom - bounds.bottom;
}

export function preserveTagPanelEditor(root) {
  const previous = root.querySelector(editor);
  const active = root.ownerDocument.activeElement;
  const focusKey = previous?.contains(active) ? active.dataset.tagEditorFocus : "";
  const startingPanel = ["new-panel", "duplicate-panel"].includes(focusKey);
  const previousId = activeButtonId(previous);
  const addingButton = previous?.contains(active) && active.matches(
    "[data-video-analysis-add-code-button-group], [data-video-analysis-add-button-group], [data-video-analysis-duplicate-code-button]",
  );
  const scroll = new Map(Array.from(previous?.querySelectorAll("[data-tag-editor-scroll]") || [],
    element => [element.dataset.tagEditorScroll, element.scrollTop]));

  return () => {
    const panel = root.querySelector(editor);
    if (!panel) {
      if (previous) root.querySelector('[data-video-analysis-panel-mode="edit"]')?.focus({ preventScroll: true });
      return;
    }
    for (const element of panel.querySelectorAll("[data-tag-editor-scroll]")) {
      element.scrollTop = scroll.get(element.dataset.tagEditorScroll) || 0;
    }
    if (!previous) {
      panel.focus({ preventScroll: true });
      return;
    }
    if (panel.contains(root.ownerDocument.activeElement)) return;
    if (startingPanel && panel.querySelector("[data-video-analysis-template-dirty]")) {
      const name = panel.querySelector('[data-video-analysis-template-field="title"]');
      name?.focus({ preventScroll: true });
      name?.select();
      return;
    }

    const selected = panel.querySelector(pressedButton);
    const newSelection = previousId !== activeButtonId(panel);
    const target = focusKey && !focusKey.startsWith("remove-code-button:")
      ? [...panel.querySelectorAll("[data-tag-editor-focus]:not(:disabled)")].find(item => item.dataset.tagEditorFocus === focusKey)
      : null;
    if (newSelection && selected) revealInList(selected);
    if (addingButton && newSelection) {
      panel.querySelector('[data-video-analysis-button-field$=":label"]')?.focus();
      return;
    }
    if (focusKey?.startsWith("button:") && panel.ownerDocument.defaultView.matchMedia("(max-width: 760px)").matches) {
      const body = panel.querySelector(".video-analysis-template-overlay__body");
      const heading = panel.querySelector(".video-analysis-panel-builder-inspector .video-analysis-builder-column-head");
      if (!heading) return;
      body.scrollTop += heading.getBoundingClientRect().top - body.getBoundingClientRect().top;
      heading.focus({ preventScroll: true });
      return;
    }
    (target || (focusKey && selected) || panel).focus({ preventScroll: true });
  };
}

export function handleTagPanelEditorKeydown(event, panel) {
  if (event.isComposing) return false;
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    panel.querySelector(closeButton)?.click();
    return true;
  }
  if ((event.metaKey || event.ctrlKey) && event.target.matches?.('[data-video-analysis-button-field$=":hotkey"], [data-video-analysis-moment-hotkey]')) {
    const hotkey = codingHotkeyFromEvent(event);
    if (!hotkey || codingHotkeyIssue(hotkey)) return false;
    event.preventDefault();
    event.stopPropagation();
    if (!event.repeat) {
      event.target.value = formatCodingHotkey(hotkey);
      event.target.dispatchEvent(new Event("input", { bubbles: true }));
    }
    return true;
  }
  if (event.key === "Enter" && event.target.matches?.('[data-video-analysis-template-builder-field="newGroupName"]')) {
    const add = panel.querySelector("[data-video-analysis-add-button-group]:not(:disabled)");
    if (!add) return false;
    event.preventDefault();
    add.focus();
    add.click();
    return true;
  }
  if (event.key !== "Tab") return false;
  const focusable = [...panel.querySelectorAll("button, input, select")]
    .filter(item => !item.disabled && !item.closest("[inert]") && item.getClientRects().length);
  if (focusable.length && (!focusable.includes(event.target)
    || (event.shiftKey ? event.target === focusable[0] : event.target === focusable.at(-1)))) {
    event.preventDefault();
    (event.shiftKey ? focusable.at(-1) : focusable[0]).focus();
  }
  return true;
}
