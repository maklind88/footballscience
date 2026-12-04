import { renderLayoutPreview } from './presentation-layout-gallery.mjs';

const descriptions = {
  Shape: 'Choose a shape, then drag on the slide to draw it.',
  Symbol: 'Add a movable symbol to this slide.',
  Players: 'Build a lineup or insert an individual portrait.',
  Animate: 'Build an ordered sequence of clicks for this slide.',
  Color: 'Select an object to change its colors.',
  Style: 'Format the selected object or adjust the slide.',
  Slide: 'Manage the current slide or copy it to another meeting.',
};

export function renderMenuHeader(title, escapeHtml, description = descriptions[title] || '') {
  return `<header class="presentation-menu-header"><div><strong>${escapeHtml(title)}</strong><p>${escapeHtml(description)}</p></div><button type="button" data-presentation-close-menu aria-label="${escapeHtml(`Close ${title} menu`)}">×</button></header>`;
}

export function renderInsertGallery({ model, shapes, symbols, escapeHtml }) {
  return `<div class="presentation-insert-popover presentation-menu-panel" role="group" aria-label="Insert content">
    ${renderMenuHeader('Insert', escapeHtml, 'Add something to your slide. Move and resize it on the canvas.')}
    <section class="presentation-insert-section"><h3>Content</h3><div class="presentation-insert-card-grid">
      ${[
        ['text','Text','Movable text box','data-presentation-add-text-box'],
        ['media','Image','Choose an image from your device','data-presentation-add-media="image"'],
        ['video','Video','Choose a clip from your device','data-presentation-add-media="video"'],
      ].map(([kind, label, description, action]) => `<button type="button" ${action}><span class="presentation-insert-preview">${renderLayoutPreview(kind)}</span><strong>${label}</strong><small>${description}</small></button>`).join('')}
    </div></section>
    <section class="presentation-insert-section"><h3>Shapes <small>Choose, then drag to draw</small></h3><div class="presentation-insert-chip-grid">
      ${shapes.map(shape => `<button type="button" class="${model.shapeDrawTool === shape.type ? 'is-active' : ''}" data-presentation-add-shape="${escapeHtml(shape.type)}" aria-label="${escapeHtml(`Draw ${shape.label}`)}"><span class="presentation-shape-preview is-${escapeHtml(shape.type)}" aria-hidden="true"></span><span>${escapeHtml(shape.label)}</span></button>`).join('')}
    </div></section>
    <section class="presentation-insert-section"><h3>Symbols</h3><div class="presentation-symbol-grid is-compact" role="group" aria-label="Insert quick symbol">
      ${symbols.slice(0,10).map(symbol => `<button type="button" data-presentation-insert-symbol="${symbol.value}" title="${escapeHtml(`Insert ${symbol.label}`)}" aria-label="${escapeHtml(`Insert ${symbol.label}`)}">${symbol.value}</button>`).join('')}
    </div></section>
  </div>`;
}
