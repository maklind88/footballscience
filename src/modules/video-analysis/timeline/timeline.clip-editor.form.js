import { clipTimingInMs, clipTimingIssue, formatClipSeconds, formatClipTiming } from "./timeline.clip-timing.js";
import { readClipEditorDraft, formatClipSourceRange } from "./timeline.clip-review.js";
import { restoreClipPrinciples, updateClipPrincipleCount } from "./timeline.clip-principles.js";
import { updateReviewPlaylistStatus } from "./timeline.playlist.controller.js";
import { clipEditorSubPhaseOptions } from "./timeline.clip-editor.renderer.js";
import { clipSourceDuration } from "./timeline.clip-source.js";
import { clipEditorClassificationIssue, clipEditorClassificationEdits } from "./timeline.clip-classification.js";
import { playlistClipVersion } from "./timeline.playlist-clips.js";

export function createClipEditorForm(editor) {
  const { getState, contextKey, canEditClip } = editor;
  let baseline = null;
  let principlesAtOpen = null;

  const field = name => editor.dialog?.querySelector(`[data-video-analysis-timeline-edit-field="${name}"]`);

  const readTiming = (originalClip = editor.activeClip) => clipTimingInMs({
    startMs: field("startMs").value,
    endMs: field("endMs").value,
    duration: field("duration").value,
  }, originalClip);
  const previewTiming = () => {
    const timing = readTiming();
    return clipTimingIssue(timing) ? { startMs: NaN, endMs: NaN } : timing;
  };

  function showError(message = "") {
    for (const error of editor.dialog?.querySelectorAll(".video-analysis-clip-editor__edit-dialog > [role=alert]") || []) {
      const visible = error.closest("dialog").open;
      error.textContent = visible ? message : "";
      error.hidden = !visible || !message;
    }
  }

  const editDialog = () => editor.dialog?.querySelector("#video-analysis-clip-edit-dialog");
  const principlesDialog = () => editor.dialog?.querySelector("#video-analysis-clip-principles-dialog");
  const editorOpen = () => editDialog()?.open || principlesDialog()?.open;

  function setEditingOpen(open, focus = false, principles = false) {
    const button = editor.dialog?.querySelector(principles ? "[data-clip-principles-open]" : "[data-clip-edit-open], [data-clip-details-open]");
    if (!button || editor.pending) return;
    const panel = principles ? principlesDialog() : editDialog();
    button.setAttribute("aria-expanded", String(open));
    if (open) {
      if (principles ? editDialog().open : principlesDialog().open) setEditingOpen(false, false, !principles);
      editor.drawing?.dismiss();
      editor.preview?.setBusy(true);
      editor.dialog.querySelector("[data-clip-review-close-confirm]").hidden = true;
      if (!panel.open) {
        if (principles) principlesAtOpen = readClipEditorDraft(editor.dialog).principles;
        panel.showModal();
      }
    } else {
      if (principles && principlesAtOpen) {
        restoreClipPrinciples(editor.dialog, principlesAtOpen);
        principlesAtOpen = null;
      }
      panel.close();
      editor.preview?.setBusy(false);
    }
    const focusTarget = principles ? panel.querySelector("[data-clip-principles-search]")
      : canEditClip() ? field("startMs") : panel.querySelector("[data-clip-edit-back]");
    if (focus) (open ? focusTarget : button).focus({ preventScroll: !open });
  }

  function rememberDraft() {
    editor.dialog.querySelector("[data-fs-side-list]")?.setAttribute("aria-pressed", String(editor.dialog.classList.contains("fs-side-list")));
    const draft = readClipEditorDraft(editor.dialog);
    const dirty = JSON.stringify(draft) !== JSON.stringify(baseline);
    editor.review?.remember(editor.activeClip.id, draft, baseline);
    if (editor.playlist) updateReviewPlaylistStatus(editor.dialog, editor.review, editor.playlist);
    const range = editor.dialog.querySelector("[data-clip-review-range]");
    if (range) {
      const { startMs, endMs } = previewTiming();
      range.textContent = formatClipSourceRange(startMs, endMs);
    }
    const button = [...editor.dialog.querySelectorAll("[data-clip-review-select]")].find(item => item.dataset.clipReviewSelect === editor.activeClip.id);
    if (button) {
      button.querySelector("[data-clip-review-dirty]").hidden = !dirty;
      button.setAttribute("aria-description", dirty ? "Unsaved changes" : "");
    }
  }

  function restoreDraft(draft) {
    if (!draft) return;
    field("subPhase").innerHTML = clipEditorSubPhaseOptions(draft.fields.phase, draft.fields.subPhase, editor.activeClip);
    for (const [name, value] of Object.entries(draft.fields)) if (field(name)) field(name).value = value;
    restoreClipPrinciples(editor.dialog, draft.principles);
  }

  function timingChanged(event) {
    const name = event.target.dataset.videoAnalysisTimelineEditField;
    if (event.target.hasAttribute("data-video-analysis-timeline-edit-principle")) {
      updateClipPrincipleCount(editor.dialog);
      return;
    }
    if (!name) return;
    if (["startMs", "endMs", "duration"].includes(name)) {
      const { startMs, endMs, durationMs } = readTiming(null);
      if (name === "duration") {
        if (durationMs > 0 && Number.isSafeInteger(startMs + durationMs)) field("endMs").value = formatClipSeconds(startMs + durationMs);
      } else {
        const span = endMs - startMs;
        field("duration").value = span > 0 ? formatClipSeconds(span) : "";
      }
      editor.preview?.updateRange();
    }
    if (name === "phase") {
      const current = field("subPhase").value;
      field("subPhase").innerHTML = clipEditorSubPhaseOptions(field("phase").value, current, editor.activeClip);
    }
    rememberDraft();
    showError();
  }

  function validateActiveClip() {
    const timing = readTiming();
    const state = getState();
    if (contextKey() !== editor.originalContext) throw new Error("The selected video has changed. Reopen this clip.");
    const totalMs = clipSourceDuration(state, editor.activeClip);
    const issue = clipTimingIssue(timing, totalMs);
    if (issue) {
      setEditingOpen(true);
      field(issue.field).focus();
      throw new Error(issue.message);
    }
    const classificationIssue = clipEditorClassificationIssue(editor.activeClip, { phase: field("phase").value, subPhase: field("subPhase").value });
    if (classificationIssue) {
      setEditingOpen(true);
      field("subPhase").focus();
      throw new Error(`${classificationIssue}.`);
    }
    for (const [name, value] of Object.entries(formatClipTiming(timing))) field(name).value = value;
  }

  function submit(event) {
    event.preventDefault();
    if (editor.pending || !editorOpen() || !canEditClip()) return;
    const principles = principlesDialog().open;
    if (!principles) {
      try { validateActiveClip(); } catch (error) { showError(error.message); return; }
    } else principlesAtOpen = null;
    rememberDraft();
    setEditingOpen(false, true, principles);
  }

  function validatedDrafts() {
    rememberDraft();
    // Validate every draft before replacing any local clip version.
    return editor.review.entries.filter(entry => entry.draft).map(entry => {
      const { phase, subPhase, ...fields } = entry.draft.fields;
      const classification = { phase, subPhase };
      const timing = clipTimingInMs(fields, entry.clip);
      const { startMs, endMs } = timing;
      const total = clipSourceDuration(getState(), entry.clip);
      if (clipTimingIssue(timing, total)) {
        throw new Error("Check the start and end times of the edited clips before saving.");
      }
      const classificationIssue = clipEditorClassificationIssue(entry.clip, classification);
      if (classificationIssue) throw new Error(`${classificationIssue} before saving the playlist.`);
      return playlistClipVersion(entry.clip, {
        ...fields, ...clipEditorClassificationEdits(entry.clip, classification),
        startMs, endMs, miniGamePrincipleIds: entry.draft.principles,
      });
    });
  }

  function clearDraft() {
    baseline = null;
    principlesAtOpen = null;
  }

  function captureBaseline() {
    baseline = readClipEditorDraft(editor.dialog);
  }

  return {
    clearDraft, captureBaseline, restoreDraft, rememberDraft, validatedDrafts,
    field, previewTiming, showError, editDialog, principlesDialog, editorOpen,
    setEditingOpen, timingChanged, submit,
  };
}
