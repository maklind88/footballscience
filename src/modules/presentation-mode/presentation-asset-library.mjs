import { shapeOptions, symbolOptions, vectorSymbols, renderAssetSvg } from './presentation-asset-catalog.mjs';

export function renderAssetLibrary(kind, model, escapeHtml) {
  const items = kind === 'shapes' ? shapeOptions : [...vectorSymbols, ...symbolOptions];
  const categories = [...new Set(items.map(item => item.category))];
  return `<div class="presentation-asset-library" data-presentation-asset-library="${kind}">
    <input type="search" data-presentation-asset-search placeholder="Search ${kind}" aria-label="Search ${kind}" autocomplete="off" />
    <div class="presentation-asset-categories" role="group" aria-label="${kind === 'shapes' ? 'Shape' : 'Symbol'} categories">
      ${['All', ...categories].map(category => `<button type="button" data-presentation-asset-category="${category}" aria-pressed="${category === 'All'}">${category}</button>`).join('')}
    </div>
    <div class="presentation-asset-results">
      ${categories.map(category => `<section data-presentation-asset-section><h3>${category}</h3><div class="presentation-asset-grid">
        ${items.filter(item => item.category === category).map(item => {
          const action = item.value ? `data-presentation-insert-symbol="${item.value}"` : item.icon ? `data-presentation-insert-vector="${item.type}"` : `data-presentation-add-shape="${item.type}"`;
          const verb = kind === 'shapes' ? 'Draw' : 'Insert';
          return `<button type="button" ${action} data-presentation-asset-item data-category="${category}" data-search="${escapeHtml(`${item.label} ${item.keywords}`.toLowerCase())}" aria-label="${escapeHtml(`${verb} ${item.label}`)}" title="${escapeHtml(`${verb} ${item.label}`)}" ${kind === 'shapes' ? `aria-pressed="${model.shapeDrawTool === item.type}"` : ''}>
            <span class="presentation-asset-preview" aria-hidden="true">${item.value || renderAssetSvg(item.type, true)}</span><span>${escapeHtml(item.label)}</span>
          </button>`;
        }).join('')}
      </div></section>`).join('')}
      <p class="presentation-asset-empty" data-presentation-asset-empty hidden role="status">No matches</p>
    </div>
  </div>`;
}

function filterLibrary(library) {
  const query = (library.querySelector('[data-presentation-asset-search]')?.value || '').trim().toLowerCase();
  const category = library.querySelector('[data-presentation-asset-category][aria-pressed="true"]')?.dataset.presentationAssetCategory || 'All';
  let visible = 0;
  library.querySelectorAll('[data-presentation-asset-item]').forEach(item => {
    item.hidden = (category !== 'All' && item.dataset.category !== category) || !query.split(/\s+/).every(word => item.dataset.search.includes(word));
    if (!item.hidden) visible++;
  });
  library.querySelectorAll('[data-presentation-asset-section]').forEach(section => {
    section.hidden = ![...section.querySelectorAll('[data-presentation-asset-item]')].some(item => !item.hidden);
  });
  library.querySelector('[data-presentation-asset-empty]').hidden = visible > 0;
}
export function handleAssetLibraryEvent(event) {
  const library = event.target.closest?.('[data-presentation-asset-library]');
  if (!library) return false;
  const category = event.target.closest('[data-presentation-asset-category]');
  if (event.type === 'click' && category) {
    library.querySelectorAll('[data-presentation-asset-category]').forEach(button => button.setAttribute('aria-pressed', String(button === category)));
    filterLibrary(library);
    return true;
  }
  if (event.type === 'input' && event.target.matches('[data-presentation-asset-search]')) {
    filterLibrary(library);
    return true;
  }
  return false;
}
