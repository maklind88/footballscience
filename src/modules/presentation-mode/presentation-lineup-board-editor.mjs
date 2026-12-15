import { createLineupDrag, snapshotLineups, matchesSnapshot } from './presentation-lineup-drag.mjs';
import { getLineupBoardFormation, remapLineupBoard } from './presentation-lineup-formations.mjs';
import { syncLineupFormationPreviews } from './presentation-player-library.mjs';
import { lineupBoardColors, lineupBoardColor, normalizeLineupBoard, assignLineupBoardPlayer, escapeLineupHtml as esc, lineupInitials } from './presentation-lineup-board.mjs';

export function createLineupBoardEditor({ getRoot, getModel, updateBoxes, select, render, maxBoxes = 12 }) {
  const drag = createLineupDrag({ getRoot, getModel, commit: movePlayer });
  let target = null;
  let query = "";
  let insertFormation = "4-3-3";
  function report(message) {
    const node = getRoot()?.querySelector("[data-lineup-save-status]") || getRoot()?.querySelector("[data-lineup-insert-status]");
    if (node) node.textContent = message;
  }
  function context() {
    const model = getModel(), slide = model.slides[model.slideIndex];
    const valid = target && target.date === model.dateValue && target.meetingType === model.meetingType && target.slide === slide?.id && !slide.readOnly && !model.presenting;
    const box = valid && slide.textBoxes?.find(b => b.id === target.box && b.kind === 'lineup');
    return { model, slide, box };
  }
  function positionButton(box, slot) {
    return [...getRoot().querySelectorAll('button[data-lineup-slot]')].find(el => el.dataset.lineupBoard === box && el.dataset.lineupSlot === slot);
  }
  function announce(message) {
    const root = getRoot();
    root.querySelector('.presentation-lineup-notice')?.remove();
    const notice = root.ownerDocument.createElement('div');
    notice.className = 'presentation-lineup-notice';
    notice.setAttribute('role', 'status');
    root.append(notice);
    notice.textContent = message;
    setTimeout(() => notice.remove(), 1800);
  }
  function close(restoreFocus = true) {
    drag.cancel();
    const previous = target; target = null;
    getRoot()?.querySelector('[data-lineup-picker]')?.remove();
    getRoot()?.querySelectorAll('.is-lineup-editing').forEach(e => {
      e.classList.remove('is-lineup-editing');
      e.setAttribute('aria-pressed', 'false');
    });
    if (previous && restoreFocus) positionButton(previous.box, previous.slot)?.focus({ preventScroll: true });
  }
  function sync() {
    drag.sync();
    syncLineupFormationPreviews(getRoot(), insertFormation);
    const { model, box } = context();
    if (!box) { if (target) close(); return; }
    const root = getRoot();
    root.querySelectorAll('button[data-lineup-slot]').forEach(e => {
      const picked = e.dataset.lineupBoard === box.id && e.dataset.lineupSlot === target.slot;
      e.classList.toggle('is-lineup-editing', picked);
      e.setAttribute('aria-pressed', String(picked));
    });
    let dialog = root.querySelector('[data-lineup-picker]');
    const key = JSON.stringify([target, box.formation, box.lineup, model.presentationPlayers]);
    if (dialog?.dataset.key === key) return;
    dialog?.remove();
    dialog = root.ownerDocument.createElement('dialog');
    dialog.className = `presentation-lineup-picker${Number(box.x) > 40 ? ' is-left' : ''}`; dialog.dataset.lineupPicker = ''; dialog.dataset.key = key;
    dialog.setAttribute('aria-label', 'Choose lineup player');
    const slots = getLineupBoardFormation(box.formation).slots;
    const assignments = normalizeLineupBoard(box.lineup, box.formation);
    const roster = new Set(model.presentationPlayers.map(player => player.id));
    const count = Object.values(assignments).filter(id => roster.has(id)).length;
    const slot = slots.find(s => s.id === target.slot);
    if (!slot || (target.picked && target.picked !== assignments[slot.id])) { close(); return; }
    const selecting = target.picked && !target.expand;
    if (selecting) {
      // Leave both pitches accessible for the next click. Use a compact action on narrow screens.
      const width = root.ownerDocument.documentElement.clientWidth;
      const boards = [...root.querySelectorAll('.presentation-lineup-board')].map(el => el.getBoundingClientRect());
      const room = Math.min(...boards.map(rect => Number(box.x) > 40 ? rect.left : width - rect.right)) - 28;
      dialog.classList.add('is-selecting');
      if (room >= 184) dialog.style.width = Math.min(352, room) + 'px';
      else dialog.classList.add('is-compact');
    }
    dialog.innerHTML = `<header><div><small>${lineupBoardColor(box)} · ${count}/11</small><h2>${esc(slot.label)} <span>Choose player</span></h2></div><button type="button" data-lineup-expand>Change player</button><button type="button" data-lineup-done aria-label="Close player selection">×</button></header>
      <p>${selecting ? 'Select another position to move or swap, or choose a replacement.' : 'Choose a player. The next empty position opens automatically.'}</p>
      <p role="alert" data-lineup-save-status></p><input type="search" value="${esc(query)}" data-lineup-search placeholder="Search players" aria-label="Search lineup players">
      <div class="presentation-lineup-picker-list">${(model.presentationPlayers || []).map(p => {
        const used = slots.find(s => assignments[s.id] === p.id);
        return `<button type="button" data-lineup-player="${esc(p.id)}" data-player-name="${esc(p.name.toLowerCase())}" aria-pressed="${assignments[target.slot] === p.id}"><span class="presentation-lineup-picker-avatar">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="" loading="lazy">` : esc(lineupInitials(p.name))}</span><span>${esc(p.name)}${used ? `<small>${esc(used.label)} · ${used.id === slot.id ? 'Selected' : 'Swap here'}</small>` : ''}</span></button>`;
      }).join('')}</div><p data-lineup-no-results hidden>No matching players.</p>
      <footer><button type="button" data-lineup-clear ${assignments[slot.id] ? '' : 'disabled'}>Clear position</button><button type="button" data-lineup-done>Done</button></footer>`;
    dialog.addEventListener('cancel', event => { event.preventDefault(); close(); });
    dialog.addEventListener('input', event => {
      if (!event.target.matches('[data-lineup-search]')) return;
      query = event.target.value;
      let visible = 0;
      dialog.querySelectorAll('[data-lineup-player]').forEach(button => { button.hidden = !button.dataset.playerName.includes(event.target.value.trim().toLowerCase()); if (!button.hidden) visible++; });
      dialog.querySelector('[data-lineup-no-results]').hidden = visible > 0;
    });
    root.append(dialog); dialog.show();
    const search = dialog.querySelector('input');
    search.dispatchEvent(new root.ownerDocument.defaultView.Event('input', { bubbles: true }));
    if (selecting) positionButton(box.id, slot.id)?.focus({ preventScroll: true });
    else search.focus();
  }
  function insert(count) {
    const { model, slide } = context();
    if (!slide || model.presenting || slide.readOnly) return;
    const boxes = slide.textBoxes || [];
    if (boxes.length + count > maxBoxes) {
      const status = getRoot().querySelector('[data-lineup-insert-status]');
      if (status) status.textContent = `This slide has room for ${Math.max(0, maxBoxes - boxes.length)} more objects. Remove an object or use a new slide.`;
      return;
    }
    close();
    const stamp = globalThis.crypto?.randomUUID?.() || String(Date.now());
    const existing = boxes.filter(b => b.kind === 'lineup').length;
    const additions = Array.from({length:count}, (_, i) => ({
      id: `lineup-${stamp}-${i}`, kind: 'lineup', text: (existing + i) % 2 ? "Red" : "Blue",
      x: count === 2 ? 5 + 47 * i : existing === 1 ? 52 : 5, y: 31, width: 43, height: 61, formation: insertFormation, lineup: {},
    }));
    try { updateBoxes(slide.id, current => [...current, ...additions]); }
    catch { report('Could not save the lineup. Please try again.'); return; }
    if (!context().slide.textBoxes?.some(b => b.id === additions[0].id)) { report('Could not save the lineup. Please try again.'); return; }
    select(slide.id, additions[0].id); render();
  }
  function movePlayer(slide, box, slot, playerId, targetBox = box, sourceSlot) {
    const sameBoard = targetBox.id === box.id;
    const source = normalizeLineupBoard(box.lineup, box.formation);
    const destination = normalizeLineupBoard(targetBox.lineup, targetBox.formation);
    const replacedPlayer = destination[slot];
    const next = sameBoard ? assignLineupBoardPlayer(source, slot, playerId, box.formation) : { ...source };
    const targetNext = sameBoard ? next : { ...destination, [slot]: playerId };
    const failure = (message = 'Position change could not be saved. Try again.') => {
      const board = [...getRoot().querySelectorAll('[data-lineup-board]')].find(el => el.dataset.lineupBoard === box.id)?.closest('.presentation-lineup-board');
      const status = board?.querySelector('[data-lineup-color-status]');
      if (status) status.textContent = message;
    };
    if (!sameBoard) {
      if (replacedPlayer === playerId) { failure('This player is already in both positions.'); return; }
      if (Object.entries(destination).some(([id, value]) => id !== slot && value === playerId)
          || (replacedPlayer && Object.entries(source).some(([id, value]) => id !== sourceSlot && value === replacedPlayer))) {
        failure('This player already has a position in that lineup. Move them there first.'); return;
      }
      if (replacedPlayer) next[sourceSlot] = replacedPlayer;
      else delete next[sourceSlot];
    }
    const changes = new Map([[box.id, normalizeLineupBoard(next, box.formation)],
      [targetBox.id, normalizeLineupBoard(targetNext, targetBox.formation)]]);
    try { updateBoxes(slide.id, boxes => boxes.map(b => changes.has(b.id) ? { ...b, lineup: changes.get(b.id) } : b)); }
    catch { failure(); return; }
    const saved = context().slide?.textBoxes || [];
    if ([...changes].some(([id, lineup]) => JSON.stringify(saved.find(b => b.id === id)?.lineup) !== JSON.stringify(lineup))) { failure(); return; }
    const first = positionButton(box.id, sourceSlot)?.title;
    const second = positionButton(targetBox.id, slot)?.title;
    close(); select(slide.id, targetBox.id); render();
    positionButton(targetBox.id, slot)?.focus({ preventScroll: true });
    announce(replacedPlayer ? `${first} ↔ ${second}` : `${first} → ${lineupBoardColor(targetBox)} · ${second}`);
  }
  function click(event) {
    if (drag.consumeClick(event)) { event.preventDefault(); return true; }
    const el = event.target.closest('[data-lineup-insert],[data-lineup-slot],[data-lineup-player],[data-lineup-clear],[data-lineup-done],[data-lineup-expand]');
    if (!el) {
      if (target && !event.target.closest('[data-lineup-picker]')) close(false);
      return false;
    }
    const { model, slide, box } = context();
    if (model.presenting || slide?.readOnly) return false;
    if (el.hasAttribute('data-lineup-insert')) { insert(el.dataset.lineupInsert === '2' ? 2 : 1); return true; }
    if (el.hasAttribute('data-lineup-done')) { close(); return true; }
    if (el.hasAttribute('data-lineup-expand') && target) { target.expand = true; sync(); return true; }
    if (el.hasAttribute('data-lineup-slot')) {
      query = '';
      const destination = slide.textBoxes.find(b => b.kind === 'lineup' && b.id === el.dataset.lineupBoard);
      const slot = el.dataset.lineupSlot;
      if (!destination) return true;
      if (box && target.picked) {
        if (box.id === destination.id && slot === target.slot) { close(); return true; }
        if (!matchesSnapshot(target.snapshot, box) || !matchesSnapshot(target.snapshot, destination)) {
          close(); render(); announce('Lineup changed. Select a player again.'); return true;
        }
        movePlayer(slide, box, slot, target.picked, destination, target.slot);
        return true;
      }
      const picked = destination.lineup[slot];
      target = { date: model.dateValue, meetingType: model.meetingType, slide: slide.id, box: destination.id, slot, picked,
        snapshot: picked ? snapshotLineups(slide) : null };
      select(slide.id, target.box); sync(); return true;
    }
    if (!box) { close(); return true; }
    if (target.picked && !matchesSnapshot(target.snapshot, box)) {
      close(); render(); announce('Lineup changed. Select a player again.'); return true;
    }
    const playerId = el.dataset.lineupPlayer || '';
    if (playerId && !model.presentationPlayers.some(p => p.id === playerId)) return true;
    const next = assignLineupBoardPlayer(box.lineup, target.slot, playerId, box.formation);
    try { updateBoxes(slide.id, boxes => boxes.map(b => b.id === box.id ? { ...b, lineup: next } : b)); }
    catch { report('This selection could not be saved. Keep the picker open and try again.'); return true; }
    // Only advance after the existing persistence path confirms the new assignment.
    const saved = context().box;
    if (JSON.stringify(normalizeLineupBoard(saved?.lineup, box.formation)) !== JSON.stringify(next)) { report('This selection could not be saved. Keep the picker open and try again.'); return true; }
    query = '';
    target.picked = null; target.snapshot = null;
    if (playerId) {
      const empty = getLineupBoardFormation(box.formation).slots.find(s => !next[s.id]);
      if (empty) target.slot = empty.id;
      else close();
    }
    render(); return true;
  }
  function change(event) {
    const input = event.target.closest('[data-lineup-color],[data-lineup-formation],[data-lineup-insert-formation]');
    if (!input) return false;
    const { model, slide } = context();
    if (model.presenting || slide?.readOnly) return true;
    if (input.hasAttribute('data-lineup-insert-formation')) {
      insertFormation = getLineupBoardFormation(input.value).id;
      syncLineupFormationPreviews(getRoot(), insertFormation);
      return true;
    }
    const isFormation = input.hasAttribute('data-lineup-formation');
    const id = isFormation ? input.dataset.lineupFormation : input.dataset.lineupColor;
    const box = slide?.textBoxes?.find(b => b.id === id && b.kind === 'lineup');
    if (!box || (!isFormation && !Object.hasOwn(lineupBoardColors, input.value))) return true;
    const value = isFormation ? getLineupBoardFormation(input.value).id : input.value;
    const patch = isFormation ? { formation: value, lineup: remapLineupBoard(box.lineup, box.formation, value) } : { text: value };
    const failure = () => {
      input.value = isFormation ? getLineupBoardFormation(box.formation).id : lineupBoardColor(box);
      input.closest('header').querySelector('[data-lineup-color-status]').textContent = `${isFormation ? 'Formation' : 'Color'} could not be saved. Try again.`;
    };
    try { updateBoxes(slide.id, boxes => boxes.map(b => b.id === box.id ? { ...b, ...patch } : b)); }
    catch { failure(); return true; }
    const saved = context().slide.textBoxes?.find(b => b.id === box.id);
    if (Object.entries(patch).some(([key, expected]) => JSON.stringify(saved?.[key]) !== JSON.stringify(expected))) { failure(); return true; }
    close(); select(slide.id, box.id); render(); return true;
  }
  return { click, change, sync, close, down: drag.down, move: drag.move, up: drag.up, cancel: drag.cancel, escape() { if (drag.cancel()) return true; if (!target) return false; close(); return true; } };
}
