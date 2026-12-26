import { getTacticalStorageBytes } from "./session-tactical-storage.mjs";

// Measure the persisted representation, leaving headroom under the 256 KiB block limit.
export const tacticalFrameCreationBudgetBytes = 240 * 1024;
const payloadBytes = getTacticalStorageBytes;

// The editor owns a draft view. Selecting a frame never mutates the saved block.
export function createSessionPlannerTacticalFramesController({
  getBlock,
  getKey,
  canEdit,
  cloneElement,
  cloneFrame,
  normalizeFrames,
  markFields,
  writeState,
  clearInteraction,
  render,
  showToast,
  confirmDelete,
  confirmReset = async () => false,
  maxFrames = 24,
}) {
  let entry = null;
  const selection = new Map();
  const fields = ["tacticalFrames", "tacticalActiveFrameId", "tacticalElements", "tacticalPitchMode"];
  const signature = (block) => JSON.stringify([...fields, "visualImage", "diagram"].map((field) => block?.[field]));

  function readFrames(block) {
    const frames = normalizeFrames(block?.tacticalFrames);
    if (!frames.length) {
      frames.push(cloneFrame({
        id: `tactical-first-${block.id}`,
        label: "Frame 1",
        elements: block.tacticalElements || [],
      }));
    } else if (frames.length === 1) {
      // Multi-frame snapshots own their content. The local selection may be
      // restored independently of the legacy mirror after a central receipt.
      // Reapplying that mirror would replace the selected frame with another.
      // Only a single-frame legacy board has an unambiguous mirror owner.
      const active = frames.find((frame) => frame.id === block.tacticalActiveFrameId);
      if (active && Array.isArray(block.tacticalElements)) {
        active.elements = block.tacticalElements.map(cloneElement);
      }
    }
    return frames;
  }

  function getEditorBlock() {
    const source = getBlock();
    if (!source) return null;
    const key = getKey();
    const stamp = signature(source);
    if (entry?.key === key && entry.stamp === stamp) {
      entry.source = source;
      return entry.view;
    }
    const frames = readFrames(source);
    const selectedId = selection.get(key) || source.tacticalActiveFrameId;
    const frame = frames.find((item) => item.id === selectedId) || frames[0];
    entry = {
      source, key, stamp, markedIds: [],
      contentStamp: JSON.stringify([frames, source.tacticalPitchMode]),
      view: { ...source, tacticalFrames: frames, tacticalActiveFrameId: frame.id,
        tacticalElements: frame.elements.map(cloneElement) },
    };
    clearInteraction();
    return entry.view;
  }

  function getFrames() {
    return getEditorBlock()?.tacticalFrames || [];
  }

  function getActiveId() {
    return getEditorBlock()?.tacticalActiveFrameId || "";
  }

  function syncFrame(view) {
    const active = view?.tacticalFrames.find((frame) => frame.id === view.tacticalActiveFrameId);
    if (active) active.elements = view.tacticalElements.map(cloneElement);
  }

  function persist(view = entry?.view) {
    if (!canEdit() || !view || !entry) return false;
    const source = getBlock();
    if (view !== entry.view || source !== entry.source || getKey() !== entry.key || signature(source) !== entry.stamp) {
      entry = null;
      clearInteraction();
      showToast("The board changed. Review the latest frames before editing again.", "warning");
      render();
      return false;
    }
    syncFrame(view);
    const newContent = JSON.stringify([view.tacticalFrames, view.tacticalPitchMode]);
    if (entry.contentStamp === newContent) return false;
    const candidate = { ...source, ...Object.fromEntries(fields.map((field) => [field, view[field]])) };
    const candidateBytes = payloadBytes(candidate);
    if (candidateBytes > tacticalFrameCreationBudgetBytes && candidateBytes > payloadBytes(source)) {
      entry = null;
      clearInteraction();
      showToast("This board change is too large to save safely. Your saved exercise is unchanged.", "warning");
      render();
      return false;
    }
    source.tacticalFrames = normalizeFrames(view.tacticalFrames);
    source.tacticalActiveFrameId = view.tacticalActiveFrameId;
    source.tacticalElements = view.tacticalElements.map(cloneElement);
    source.tacticalPitchMode = view.tacticalPitchMode;
    // The active frame and its legacy mirror must retain the same merge timestamp.
    const changedFields = ["tacticalFrames", "tacticalActiveFrameId", "tacticalElements"];
    if (source.tacticalPitchMode !== JSON.parse(entry.stamp)[3]) changedFields.push("tacticalPitchMode");
    entry.stamp = signature(source);
    entry.contentStamp = newContent;
    markFields(source, changedFields);
    writeState();
    return true;
  }

  function select(frameId, toggleMark = false) {
    const view = getEditorBlock();
    const frame = view?.tacticalFrames.find((item) => item.id === frameId);
    if (!frame) return false;
    // Marks belong to the open editor only. Never implicitly include the displayed frame.
    const { markedIds } = entry;
    if (toggleMark && canEdit() && view.tacticalFrames.length > 1) {
      entry.markedIds = markedIds.includes(frameId)
        ? markedIds.filter((id) => id !== frameId)
        : [...markedIds, frameId];
      return true;
    }
    entry.markedIds = [];
    if (frameId === view.tacticalActiveFrameId) return markedIds.length > 0;
    selection.set(entry.key, frameId);
    view.tacticalActiveFrameId = frameId;
    view.tacticalElements = frame.elements.map(cloneElement);
    clearInteraction();
    render();
    return true;
  }

  function markFrames(view, ids) {
    if (!canEdit() || !view || view !== getEditorBlock() || view.tacticalFrames.length < 2) return;
    const marked = new Set([...entry.markedIds, ...ids]);
    entry.markedIds = view.tacticalFrames.map(frame => frame.id).filter(id => marked.has(id));
  }

  function replace(block, frames, activeId) {
    const view = getEditorBlock();
    if (!canEdit() || !view || (block !== view && block !== getBlock())) return false;
    const normalized = normalizeFrames(frames);
    if (!normalized.length) return false;
    const frame = normalized.find((item) => item.id === activeId) || normalized[0];
    entry.markedIds = [];
    view.tacticalFrames = normalized;
    view.tacticalActiveFrameId = frame.id;
    view.tacticalElements = frame.elements.map(cloneElement);
    selection.set(entry.key, frame.id);
    const saved = persist(view);
    clearInteraction();
    render();
    return saved;
  }

  function next() {
    if (!canEdit()) return false;
    const view = getEditorBlock();
    if (!view) return false;
    const frames = view.tacticalFrames;
    if (frames.length >= maxFrames) {
      showToast(`Max ${maxFrames} frames per board.`, "warning");
      return false;
    }
    syncFrame(view);
    const index = frames.findIndex((frame) => frame.id === view.tacticalActiveFrameId);
    const frame = cloneFrame({ label: `Frame ${frames.length + 1}`, elements: view.tacticalElements });
    const candidate = { ...getBlock(), tacticalPitchMode: view.tacticalPitchMode,
      tacticalFrames: [...frames.slice(0, index + 1), frame, ...frames.slice(index + 1)],
      tacticalActiveFrameId: frame.id, tacticalElements: frame.elements };
    if (payloadBytes(candidate) > tacticalFrameCreationBudgetBytes) {
      showToast("This exercise is too large to add another frame safely. Your existing frames are unchanged.", "warning");
      return false;
    }
    entry.markedIds = [];
    frames.splice(index + 1, 0, frame);
    view.tacticalActiveFrameId = frame.id;
    view.tacticalElements = frame.elements.map(cloneElement);
    selection.set(entry.key, frame.id);
    const saved = persist(view);
    clearInteraction();
    render();
    return saved;
  }

  async function remove() {
    if (!canEdit()) return false;
    const view = getEditorBlock();
    if (!view || view.tacticalFrames.length <= 1) return false;
    const frames = view.tacticalFrames;
    const { markedIds } = entry;
    const targets = new Set(markedIds.length ? markedIds : [view.tacticalActiveFrameId]);
    const numbers = frames.flatMap((frame, index) => targets.has(frame.id) ? [index + 1] : []);
    if (numbers.length !== targets.size || numbers.length >= frames.length) return false;
    const before = signature(view);
    if (!(await confirmDelete(numbers))) return false;
    if (!canEdit() || view !== getEditorBlock() || entry.markedIds !== markedIds || signature(view) !== before) return false;
    syncFrame(view);
    const remaining = frames.filter((frame) => !targets.has(frame.id));
    const index = frames.findIndex((frame) => frame.id === view.tacticalActiveFrameId);
    const active = frames.slice(index).find((frame) => !targets.has(frame.id)) || remaining.at(-1);
    return replace(view, remaining, active.id);
  }

  async function resetAnimation() {
    if (!canEdit()) return false;
    const view = getEditorBlock();
    if (!view || view.tacticalFrames.length <= 1) return false;
    const before = signature(view);
    if (!(await confirmReset(view.tacticalFrames.length - 1))) return false;
    // Confirmation applies only to the board and content the user reviewed.
    if (!canEdit() || view !== getEditorBlock() || signature(view) !== before) return false;
    syncFrame(view);
    const first = cloneFrame(view.tacticalFrames[0]);
    return replace(view, [first], first.id);
  }

  function reset() {
    entry = null;
    selection.clear();
  }

  return { getEditorBlock, getFrames, getActiveId, getMarkedIds: () => entry?.markedIds || [],
    persist, select, markFrames, replace, next, remove, resetAnimation, reset };
}
