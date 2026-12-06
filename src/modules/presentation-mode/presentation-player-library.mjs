import { getLineupBoardFormation, lineupBoardFormations } from './presentation-lineup-formations.mjs';
import { escapeLineupHtml as esc, lineupInitials } from './presentation-lineup-board.mjs';

function pitch(color, formationId) {
  return `<svg viewBox="0 0 100 112" aria-hidden="true" class="presentation-lineup-preview" style="--preview-team:${color}">
    <rect x="3" y="3" width="94" height="106" rx="4" class="pitch-surface"/>
    <path d="M3 56H97 M29 3V20H71V3 M29 109V92H71V109" class="pitch-marking"/>
    <circle cx="50" cy="56" r="12" class="pitch-marking"/>
    ${getLineupBoardFormation(formationId).slots.map(slot => `<circle cx="${slot.x}" cy="${slot.y + 6}" r="4" class="pitch-player"/>`).join('')}
  </svg>`;
}
export function renderPlayerLibrary(players = []) {
  return `<div class="presentation-player-library">
    <section class="presentation-lineup-choices" aria-label="Lineups">
      <div class="presentation-player-section-heading"><h3>Lineups</h3><span>10 outfield + GK</span></div>
      <label class="presentation-lineup-formation-field">Formation<select data-lineup-insert-formation aria-label="Lineup formation">${lineupBoardFormations.map(option => `<option value="${option.id}">${option.label}</option>`).join('')}</select></label>
      <div class="presentation-lineup-choice-grid">
        <button type="button" data-lineup-insert="2" aria-label="Insert two lineups"><span class="presentation-lineup-preview-pair">${pitch('#65a6ff')}${pitch('#ff7b83')}</span><span class="presentation-lineup-choice-title">Two lineups <span aria-hidden="true">＋</span></span><small><i class="is-blue"></i>Blue <span>+</span> <i class="is-red"></i>Red</small></button>
        <button type="button" data-lineup-insert="1" aria-label="Insert one lineup"><span class="presentation-lineup-preview-pair">${pitch('#65a6ff')}</span><span class="presentation-lineup-choice-title">One lineup <span aria-hidden="true">＋</span></span><small><i class="is-blue"></i>Blue</small></button>
      </div>
      <p role="status" data-lineup-insert-status></p>
    </section>
    <section class="presentation-portrait-library" aria-label="Individual portraits">
      <div class="presentation-player-section-heading"><h3>Portraits</h3><span role="status" data-player-result-count>${players.length} players</span></div>
      <label class="presentation-player-search-field"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input type="search" data-presentation-player-search placeholder="Search players" aria-label="Search players"></label>
      <div class="presentation-portrait-grid">${players.map(p => `<button type="button" data-presentation-insert-player="${esc(p.id)}" data-player-name="${esc(p.name)}" aria-label="Insert portrait: ${esc(p.name)}" ${p.photoUrl ? '' : 'disabled'}>
        <span class="presentation-portrait-avatar">${p.photoUrl ? `<img src="${esc(p.photoUrl)}" alt="" loading="lazy">` : esc(lineupInitials(p.name))}</span><span class="presentation-portrait-name">${esc(p.name)}</span>${p.photoUrl ? '' : '<small>No photo</small>'}</button>`).join('')}</div>
      <p class="presentation-player-empty" data-player-no-results ${players.length ? 'hidden' : ''}>${players.length ? 'No matching players.' : 'No squad players available.'}</p>
    </section>
  </div>`;
}
const searchable = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export function filterPlayerLibrary(input) {
  const library = input.closest('.presentation-player-library');
  if (!library) return;
  const query = searchable(input.value);
  let visible = 0;
  library.querySelectorAll('[data-presentation-insert-player]').forEach(button => {
    button.hidden = !searchable(button.dataset.playerName).includes(query);
    if (!button.hidden) visible++;
  });
  library.querySelector('[data-player-result-count]').textContent = `${visible} ${visible === 1 ? 'player' : 'players'}`;
  library.querySelector('[data-player-no-results]').hidden = visible > 0;
}

export function syncLineupFormationPreviews(root, formationId) {
  const select = root?.querySelector('[data-lineup-insert-formation]');
  if (!select) return;
  select.value = getLineupBoardFormation(formationId).id;
  root.querySelectorAll('[data-lineup-insert]').forEach(button => {
    button.querySelector('.presentation-lineup-preview-pair').innerHTML = pitch('#65a6ff', select.value)
      + (button.dataset.lineupInsert === '2' ? pitch('#ff7b83', select.value) : '');
  });
}
