import { renderPresentationRecovery, renderPresentationTextStatus } from "./presentation-text-recovery.mjs";
import { readEditableContent, readTextSelection, restoreTextSelection } from "./presentation-text-range.mjs";
import { shiftTextRuns, textEdit } from "./presentation-text-runs.mjs";

// Presentation owns this tab-local recovery format. Keep legacy scoped drafts readable.
export const presentationTextDraftStorageKey = "football-presentation-text-drafts-v1";

export function textValue(element) {
  const value = typeof element?.value === "string" ? element.value
    : element?.isContentEditable && element.querySelector("div,p,br,[data-motion-fragment]") ? readEditableContent(element).text
    : element?.innerText ?? element?.textContent ?? "";
  return String(value).replace(/\r\n?/g, "\n").replace(/\u00a0/g, " ");
}

function setText(element, value) {
  if (textValue(element) === value) return;
  if (typeof element.value === "string") element.value = value;
  else element.textContent = value;
}

export function createPresentationTextEditing({ win, documentRef, getRoot, getContext, readSaved, writeSaved, getScope, readRuns,
  getActiveRecordId = () => "", restoreTextBox = () => "" }) {
  const sessions = new WeakMap();
  let drafts = new Map();
  let timer = 0;
  let choice = null;
  let comparing = false;
  let retryId = "";
  let rendering = false;
  let storageFailed = false;
  let draftsChanged = false;
  try {
    const parsed = JSON.parse(win?.sessionStorage?.getItem(presentationTextDraftStorageKey) || "{}");
    if (parsed.version === 1 && Array.isArray(parsed.entries)) {
      drafts = new Map(parsed.entries.filter((entry) => entry?.scope && typeof entry.recordId === "string" && typeof entry.field === "string" && typeof entry.value === "string")
        .map((entry) => {
          const [dateValue, meetingType, ...slideIds] = entry.recordId.split(":");
          return [`${entry.scope}:${entry.recordId}:${entry.field}`, { ...entry, dateValue, meetingType, slideId: slideIds.join(":"),
            infoField: entry.field.startsWith("info.") ? entry.field.slice(5) : "" }];
        }));
    }
  } catch { storageFailed = true; }

  function key(context) { return `${context.scope}:${context.recordId}:${context.field}`; }
  function isCurrent(session) { return session && session.context.scope === String(getScope?.() || "").trim(); }
  function fields() { return Array.from(getRoot()?.querySelectorAll?.("[data-presentation-text-field]") || []); }

  function flush() {
    if (timer) win?.clearTimeout?.(timer);
    timer = 0;
    if (!draftsChanged) return !storageFailed;
    try {
      const value = JSON.stringify({ version: 1, entries: [...drafts.values()] });
      win.sessionStorage.setItem(presentationTextDraftStorageKey, value);
      storageFailed = win.sessionStorage.getItem(presentationTextDraftStorageKey) !== value;
      if (!storageFailed) draftsChanged = false;
    } catch { storageFailed = true; }
    return !storageFailed;
  }

  function remember(session, value) {
    if (!isCurrent(session) || !session.context.scope) return false;
    const last = drafts.get(key(session.context));
    if (last && last.value === value && last.baseValue === session.base) return true;
    draftsChanged = true;
    drafts.set(key(session.context), { ...session.context, baseValue: session.base, value, updatedAt: Date.now() });
    if (timer) win?.clearTimeout?.(timer);
    timer = win?.setTimeout?.(() => { flush(); showRecovery(); }, 650);
    return true;
  }

  function resetEdits(session, saved) {
    session.base = session.previous = saved.value;
    session.edits = saved.hasTextMotion ? [] : null;
    session.selection = null;
  }

  function bind(element) {
    if (!element) return null;
    if (sessions.has(element)) return sessions.get(element);
    if (element.readOnly || element.getAttribute?.("contenteditable") === "false") return null;
    const context = getContext(element);
    if (!context) return null;
    const saved = readSaved(context, textValue(element));
    const session = { context, dirty: false, status: "", fallback: textValue(element) };
    resetEdits(session, saved);
    if (element.querySelector?.("[data-presentation-run]")) {
      session.runs = readRuns?.(context);
    }
    sessions.set(element, session);
    const draft = drafts.get(key(context));
    if (draft && draft.value !== saved.value) {
      if (!draft.verified && saved.exists && saved.value === draft.baseValue) {
        setText(element, draft.value);
        session.dirty = true;
      } else session.status = "conflict";
    }
    // When a competing version is on screen, typing over it would replace
    // the only recovery copy. Resolve the choice first.
    element.addEventListener?.("beforeinput", event => {
      if (session.runs?.length || session.edits) {
        session.selection = readTextSelection(element);
        if (session.selection) session.selection.inputType = event.inputType;
      }
      if (session.status === "conflict" && !session.dirty) {
        event.preventDefault();
        showRecovery();
      }
    });
    return session;
  }

  function trackTextEdits(session, value) {
    if (!session.runs && !session.edits) return;
    if (value === session.base) {
      if (session.runs) session.runs = readRuns?.(session.context);
      if (session.edits) session.edits.length = 0;
    } else if (value !== session.previous) {
      const edit = textEdit(session.previous, value, session.selection);
      if (session.runs) session.runs = shiftTextRuns(session.runs, session.previous, value, session.selection, edit);
      session.edits?.push(edit);
    }
    session.previous = value;
    session.selection = null;
  }

  function record(element) {
    const session = sessions.get(element) || bind(element);
    if (!isCurrent(session) || rendering) return false;
    const value = textValue(element);
    trackTextEdits(session, value);
    choice = null;
    if (comparing) { comparing = false; showRecovery(); }
    session.dirty = value !== session.base;
    if (remember(session, value) && activeDraft(session.context) && !session.status) {
      renderPresentationTextStatus(getRoot(), "Editing text", "draft");
    }
    return true;
  }

  function commit(element) {
    if (rendering || !getRoot()?.contains?.(element)) return false;
    const session = sessions.get(element);
    if (!isCurrent(session) || !session.dirty) return false;
    const value = textValue(element);
    remember(session, value);
    flush();
    const saved = readSaved(session.context, session.fallback);
    if (!saved.exists || (saved.value !== session.base && saved.value !== value)) {
      session.status = "conflict";
      showRecovery();
      return false;
    }
    try {
      trackTextEdits(session, value);
      if (saved.value !== value) writeSaved(session.context, value, session.runs, session.base, session.edits);
      const verified = readSaved(session.context, session.fallback);
      if (verified.exists && verified.value === value) {
        const draft = drafts.get(key(session.context));
        if (draft && draft.value === value) {
          draft.verified = true;
          draftsChanged = true;
          flush();
        }
        resetEdits(session, verified);
        session.dirty = false;
        session.status = "";
      } else session.status = "unsaved";
    } catch { session.status = "unsaved"; }
    // Keep the recovery copy: a local read-back is not a server acknowledgement.
    showRecovery();
    return !session.dirty;
  }

  // Input has already recorded the draft. Detach before close and focusout
  // can try to commit it after the access check failed.
  function preserveDrafts() {
    fields().forEach(element => sessions.delete(element));
    flush();
  }

  function leave() {
    fields().forEach(commit);
    flush();
  }

  function beforeRender() {
    comparing = false;
    const element = documentRef.activeElement?.closest?.("[data-presentation-text-field]");
    const session = element && sessions.get(element);
    const selection = documentRef.getSelection?.();
    // DOM Ranges track removal. Keep the endpoints on the retained nodes.
    const retained = isCurrent(session) ? { element, session, start: element.selectionStart, end: element.selectionEnd,
      offsets: readTextSelection(element),
      direction: element.selectionDirection, scrollTop: element.scrollTop, scrollLeft: element.scrollLeft,
      range: selection?.rangeCount ? [selection.anchorNode, selection.anchorOffset, selection.focusNode, selection.focusOffset] : null } : null;
    flush();
    rendering = true; // DOM replacement can synchronously dispatch change/focusout.
    return retained;
  }

  function afterRender(retained) {
    let retainedElement = null;
    fields().forEach((element) => {
      const context = getContext(element);
      if (retained && context && key(context) === key(retained.session.context) && !element.readOnly &&
          element.getAttribute("contenteditable") !== "false" && isCurrent(retained.session)) {
        // The old DOM is authoritative for a draft. After commit, formatting
        // can split a text node or turn a native input into a rich field.
        if (!retained.session.dirty && (retained.element.querySelector("[data-presentation-run]") ||
            element.querySelector("[data-presentation-run]") || retained.element.tagName !== element.tagName)) {
          bind(element);
          retainedElement = element;
          return;
        }
        retained.element.setAttribute("style", element.getAttribute("style") || "");
        element.replaceWith(retained.element);
        retainedElement = retained.element;
        const saved = readSaved(retained.session.context, retained.session.fallback);
        if (!retained.session.dirty) {
          const draft = drafts.get(key(context));
          setText(retainedElement, saved.value);
          resetEdits(retained.session, saved);
          retained.session.status = draft && draft.value !== saved.value ? "conflict" : "";
        } else if (!saved.exists || (saved.value !== retained.session.base && saved.value !== textValue(retainedElement))) {
          retained.session.status = "conflict";
        }
      } else bind(element);
    });
    if (retainedElement) {
      retainedElement.focus({ preventScroll: true });
      if (retained.element !== retainedElement) restoreTextSelection(retainedElement, retained.offsets);
      else if (typeof retained.start === "number") retainedElement.setSelectionRange(retained.start, retained.end, retained.direction);
      else if (retained.range && retainedElement.contains(retained.range[0]) && retainedElement.contains(retained.range[2])) {
        documentRef.getSelection().setBaseAndExtent(...retained.range);
      }
      retainedElement.scrollTop = retained.scrollTop;
      retainedElement.scrollLeft = retained.scrollLeft;
    }
    rendering = false;
    showRecovery();
  }

  function activeDraft(draft) {
    return draft && draft.recordId === getActiveRecordId() && draft.scope === String(getScope?.() || "").trim();
  }

  function showRecovery() {
    const root = getRoot();
    if (!root?.querySelectorAll || !getActiveRecordId()) return;
    if (choice && !activeDraft(choice.draft)) choice = null;
    const issues = [];
    const versions = [];
    const visible = new Set();
    let hasDraft = false, dirty = false, comparable = false;
    for (const element of fields()) {
      const session = sessions.get(element);
      if (!isCurrent(session) || !activeDraft(session.context)) continue;
      const id = key(session.context);
      visible.add(id);
      // Without a user scope, recovery can only use the active field. Never
      // persist that text under a shared or anonymous key.
      const draft = drafts.get(id) || (!session.context.scope && session.status
        ? { ...session.context, value: textValue(element) } : null);
      if (!draft) continue;
      hasDraft = true;
      dirty ||= session.dirty;
      const hasPrevious = !session.dirty && typeof draft.baseValue === "string" && draft.value !== draft.baseValue;
      comparable ||= hasPrevious;
      if (session.status || (storageFailed && session.dirty) || (comparing && hasPrevious)) {
        const saved = readSaved(session.context, session.fallback);
        if (!session.status && hasPrevious && (!saved.exists || saved.value !== draft.value)) session.status = "conflict";
        const issue = { element, session, draft, saved, status: session.status,
          title: element.getAttribute("aria-label") || session.context.field };
        if (!session.status && hasPrevious) versions.push({ ...issue, status: "history" });
        else issues.push(issue);
      }
    }
    for (const [id, draft] of drafts) {
      if (visible.has(id) || !activeDraft(draft) || !/^textbox\.[^.]+\.text$/.test(draft.field)) continue;
      const saved = readSaved(draft, "");
      if (!saved.exists) issues.push({ draft, saved, title: "Text box", status: retryId === id ? "retry" : "missing" });
    }
    const warning = issues.length > 0;
    const label = warning ? (storageFailed ? "Save failed" : "Review draft")
      : dirty ? (draftsChanged ? "Editing text" : "Draft in this tab") : hasDraft ? "Saved locally" : "";
    const canCompare = !warning && !dirty && comparable;
    if (!canCompare) comparing = false;
    if (comparing) issues.push(...versions);
    renderPresentationTextStatus(root, label, warning ? "warning" : dirty ? "draft" : "saved",
      canCompare ? () => { comparing = !comparing; showRecovery(); } : null, comparing);
    renderPresentationRecovery({ root, documentRef, issues, choice, storageFailed, onAction: resolveDraft, onUndo: undoChoice });
  }

  function resolveDraft({ element, session, draft, saved }, action) {
    const id = key(draft);
    if (!activeDraft(draft)) return;
    if (draft.scope ? drafts.get(id) !== draft : !session || textValue(element) !== draft.value) return;
    comparing = false;
    if (action === "close") { showRecovery(); return; }
    if (action === "discard" && !win.confirm("Discard this text draft from this tab?")) return;
    // A click may follow a sync or a blur. Only apply a choice to the two versions shown.
    const latest = readSaved(draft, session?.fallback ?? "");
    if (latest.exists !== saved.exists || latest.value !== saved.value) {
      if (session) session.status = "conflict";
      showRecovery();
      return;
    }
    if (session && (sessions.get(element) !== session || !getRoot()?.contains(element))) return;
    if (action === "restore") {
      restoreMissingBox(draft);
      return;
    }
    if (action === "use" || action === "previous") {
      resetEdits(session, saved);
      setText(element, action === "previous" ? draft.baseValue : draft.value);
      session.dirty = true;
      commit(element);
      return;
    }
    if (draft.scope) {
      drafts.delete(id);
      draftsChanged = true;
      if (!flush()) {
        drafts.set(id, draft);
        showRecovery();
        return;
      }
    }
    if (session) {
      setText(element, saved.value);
      resetEdits(session, saved);
      session.dirty = false;
      session.status = "";
    }
    choice = draft.scope ? { draft, missing: !session } : null;
    showRecovery();
  }

  function undoChoice() {
    const draft = choice?.draft;
    if (!activeDraft(draft) || drafts.has(key(draft))) return;
    choice = null;
    drafts.set(key(draft), draft);
    draftsChanged = true;
    flush();
    for (const element of fields()) {
      const session = sessions.get(element);
      if (session && key(session.context) === key(draft)) session.status = "conflict";
    }
    showRecovery();
  }

  function restoreMissingBox(draft) {
    const id = key(draft);
    retryId = id;
    try {
      const field = restoreTextBox(draft);
      if (field && activeDraft(draft) && drafts.get(id) === draft) {
        const restored = { ...draft, field, baseValue: "", updatedAt: Date.now() };
        const saved = readSaved(restored, "");
        if (saved.exists && saved.value === draft.value) {
          drafts.delete(id);
          drafts.set(key(restored), restored);
          retryId = "";
          draftsChanged = true;
          flush();
        }
      }
    } catch { /* The original draft remains available for retry or copy. */ }
    showRecovery();
  }

  // An explicit history operation may restore a field's old base. Forget only
  // previously verified copies changed by that operation, never a pending edit.
  function beforeHistory(dateValue, meetingType) {
    const scope = String(getScope?.() || "").trim();
    const matches = (draft) => {
      const saved = readSaved(draft, draft.baseValue);
      return saved.exists && saved.value === draft.value;
    };
    const verified = [...drafts.values()].filter((draft) => draft.scope === scope
      && draft.dateValue === dateValue && draft.meetingType === meetingType && matches(draft));
    return () => {
      if (scope !== String(getScope?.() || "").trim()) return;
      for (const draft of verified) {
        if (drafts.get(key(draft)) === draft && !matches(draft)) {
          drafts.delete(key(draft));
          draftsChanged = true;
        }
      }
      choice = null;
      flush();
    };
  }

  function focus(element) {
    if (!rendering) bind(element); // focus and focusin must not reset the edit baseline twice.
  }

  function discardDeletedRecord(recordId, field = "") {
    const scope = String(getScope?.() || "").trim();
    if (choice?.draft.recordId === recordId && (!field || choice.draft.field === field)) choice = null;
    for (const [id, draft] of drafts) {
      if (draft.scope === scope && draft.recordId === recordId && (!field || draft.field === field)) {
        drafts.delete(id); draftsChanged = true;
      }
    }
    flush();
  }

  function hasUnresolvedDrafts(records) {
    const scope = String(getScope?.() || "").trim();
    for (const draft of drafts.values()) {
      if (draft.scope !== scope || (records && !records.has(draft.recordId))) continue;
      const saved = readSaved(draft, draft.baseValue);
      if (!saved.exists || saved.value !== draft.value) return true;
    }
    return false;
  }

  function beforeUnload(event) {
    // Browser-tab closure is also an explicit edit boundary. A tab-local draft
    // alone cannot protect a conflicting edit after the tab itself is closed.
    leave();
    const persisted = flush();
    const currentDrafts = [...drafts.values()].filter((draft) => draft.scope === String(getScope?.() || "").trim());
    if (hasUnresolvedDrafts() || (!persisted && currentDrafts.length) || fields().some((element) => {
      const session = sessions.get(element);
      return isCurrent(session) && session.dirty;
    })) {
      event.preventDefault(); event.returnValue = "";
    }
  }

  const hasPendingChanges = () => fields().some(element => {
    const session = sessions.get(element);
    return isCurrent(session) && session.dirty;
  });

  return { record, commit, leave, preserveDrafts, hasPendingChanges, hasUnresolvedDrafts, beforeHistory, beforeRender, afterRender, focus, flush, beforeUnload, discardDeletedRecord };
}
