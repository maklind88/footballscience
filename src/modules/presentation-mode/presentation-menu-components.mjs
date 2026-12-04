import { vectorSymbols, renderAssetSvg } from "./presentation-asset-catalog.mjs";
import { renderLayoutPreview } from './presentation-layout-gallery.mjs';

export function renderMenuHeader(title, escapeHtml) {
  return `<header class="presentation-menu-header"><div><strong>${escapeHtml(title)}</strong></div><button type="button" data-presentation-close-menu aria-label="${escapeHtml(`Close ${title} menu`)}">×</button></header>`;
}

export function renderInsertGallery({ model, shapes, symbols, escapeHtml }) {
  return `<div class="presentation-insert-popover presentation-menu-panel" role="group" aria-label="Insert content">
    ${renderMenuHeader('Insert', escapeHtml)}
    <section class="presentation-insert-section"><h3>Content</h3><div class="presentation-insert-card-grid">
      ${[
        ['text','Text','data-presentation-add-text-box'],
        ['media','Image','data-presentation-add-media="image"'],
        ['video','Video','data-presentation-add-media="video"'],
      ].map(([kind, label, action]) => `<button type="button" ${action}><span class="presentation-insert-preview">${renderLayoutPreview(kind)}</span><strong>${label}</strong></button>`).join('')}
    </div></section>
    <section class="presentation-insert-section"><h3>Shapes</h3><div class="presentation-insert-chip-grid">
      ${shapes.slice(0,7).map(shape => `<button type="button" class="${model.shapeDrawTool === shape.type ? 'is-active' : ''}" data-presentation-add-shape="${escapeHtml(shape.type)}" aria-label="${escapeHtml(`Draw ${shape.label}`)}"><span class="presentation-shape-preview is-${escapeHtml(shape.type)}" aria-hidden="true"></span><span>${escapeHtml(shape.label)}</span></button>`).join('')}
    </div></section>
    <section class="presentation-insert-section"><h3>Football</h3><div class="presentation-asset-grid">
      ${vectorSymbols.filter(item => item.category === 'Football').slice(0, 8).map(item => `<button type="button" data-presentation-insert-vector="${item.type}" aria-label="Insert ${item.label}"><span class="presentation-asset-preview">${renderAssetSvg(item.type, true)}</span><span>${item.label}</span></button>`).join('')}
    </div></section>
    <section class="presentation-insert-section"><h3>Symbols</h3><div class="presentation-symbol-grid is-compact" role="group" aria-label="Insert quick symbol">
      ${symbols.slice(0,10).map(symbol => `<button type="button" data-presentation-insert-symbol="${symbol.value}" title="${escapeHtml(`Insert ${symbol.label}`)}" aria-label="${escapeHtml(`Insert ${symbol.label}`)}">${symbol.value}</button>`).join('')}
    </div></section>
  </div>`;
}
