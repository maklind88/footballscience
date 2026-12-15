const snapshot = box => JSON.stringify([box.formation, box.lineup]);
export const snapshotLineups = slide => new Map(slide.textBoxes.filter(b => b.kind === 'lineup').map(b => [b.id, snapshot(b)]));
export const matchesSnapshot = (snapshots, box) => snapshots?.get(box.id) === snapshot(box);

// Pointer gestures only. The editor owns assignments, undo and persistence.
export function createLineupDrag({ getRoot, getModel, commit }) {
  let drag = null, blockedClickUntil = 0;
  const scope = model => `${model.meetingType}:${model.dateValue}:${model.slides[model.slideIndex]?.id}`;
  function cancel() {
    if (!drag) return false;
    if (drag.moved) blockedClickUntil = Date.now() + 350;
    drag.ghost?.remove();
    drag.source.classList.remove('is-lineup-dragging');
    drag.drop?.classList.remove('is-lineup-drop-target');
    const picker = getRoot()?.querySelector('[data-lineup-picker]');
    if (picker) picker.style.visibility = '';
    drag = null;
    return true;
  }
  function down(event) {
    if (event.button !== 0 || event.isPrimary === false) return false;
    blockedClickUntil = 0;
    const source = event.target.closest('[data-lineup-slot].is-filled');
    const root = getRoot();
    if (!source || !root?.contains(source)) return false;
    const model = getModel(), slide = model.slides[model.slideIndex];
    const box = slide?.textBoxes?.find(b => b.id === source.dataset.lineupBoard && b.kind === 'lineup');
    if (model.presenting || slide?.readOnly || !box?.lineup?.[source.dataset.lineupSlot]) return false;
    cancel();
    drag = { source, pointer: event.pointerId, x: event.clientX, y: event.clientY,
      scope: scope(model), boxId: box.id, slot: source.dataset.lineupSlot,
      playerId: box.lineup[source.dataset.lineupSlot], targets: snapshotLineups(slide), moved: false };
    return true;
  }
  function move(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    if (!drag.source.isConnected) { cancel(); return; }
    if (!drag.moved && Math.hypot(event.clientX-drag.x, event.clientY-drag.y) < 6) return;
    event.preventDefault();
    if (!drag.moved) {
      drag.moved = true;
      const avatar = drag.source.querySelector('.presentation-lineup-board-avatar');
      const rect = avatar.getBoundingClientRect();
      drag.ghost = avatar.cloneNode(true);
      drag.ghost.classList.add('presentation-lineup-drag-ghost');
      drag.ghost.setAttribute('aria-hidden', 'true');
      drag.ghost.style.width = `${rect.width}px`; drag.ghost.style.height = `${rect.height}px`;
      getRoot().append(drag.ghost);
      drag.source.classList.add('is-lineup-dragging');
      const picker = getRoot().querySelector('[data-lineup-picker]');
      if (picker) picker.style.visibility = 'hidden';
    }
    drag.ghost.style.left = `${event.clientX}px`; drag.ghost.style.top = `${event.clientY}px`;
    const hit = getRoot().ownerDocument.elementFromPoint(event.clientX,event.clientY)?.closest('[data-lineup-slot]');
    drag.drop?.classList.remove('is-lineup-drop-target');
    drag.drop = hit && getRoot().contains(hit) && (hit.dataset.lineupBoard !== drag.boxId || hit.dataset.lineupSlot !== drag.slot) ? hit : null;
    drag.drop?.classList.add('is-lineup-drop-target');
  }
  function up(event) {
    if (!drag || event.pointerId !== drag.pointer) return;
    const pending = drag;
    const destination = pending.drop?.dataset.lineupSlot;
    const destinationBoard = pending.drop?.dataset.lineupBoard;
    cancel();
    if (!pending.moved || !destination) return;
    const model = getModel(), slide = model.slides[model.slideIndex];
    const box = slide?.textBoxes?.find(b => b.id === pending.boxId);
    if (model.presenting || slide?.readOnly || scope(model) !== pending.scope || !box ||
        !matchesSnapshot(pending.targets, box)) return;
    const targetBox = slide.textBoxes?.find(b => b.id === destinationBoard && b.kind === 'lineup');
    if (!targetBox || !matchesSnapshot(pending.targets, targetBox)) return;
    commit(slide, box, destination, pending.playerId, targetBox, pending.slot);
  }
  function consumeClick(event) {
    if (!event.detail || Date.now() > blockedClickUntil) return false;
    blockedClickUntil = 0;
    return true;
  }
  return { down, move, up, cancel, consumeClick,
    sync() { if (drag && (!drag.source.isConnected || scope(getModel()) !== drag.scope)) cancel(); },
  };
}
