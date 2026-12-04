import { renderPresentationToolIcon as icon } from './presentation-toolbar-icons.mjs';

export function renderSlideActionsContent(model, slide, escapeHtml) {
  const editable = Boolean(slide.infoSlide?.id && !slide.readOnly);
  const title = slide.infoSlide?.title || slide.label || 'Slide';
  const position = `${Number(model.slideIndex || 0) + 1} / ${model.slides?.length || 1}`;
  const action = (label, detail, symbol, attrs, destructive = false) => `
    <button type="button" class="presentation-slide-command${destructive ? ' is-destructive' : ''}" ${attrs} aria-label="${label}">
      ${icon(symbol)}<span><strong>${label}</strong><small>${detail}</small></span>
    </button>`;
  return `<div class="presentation-slide-actions">
    <div class="presentation-slide-identity">
      <span class="presentation-slide-number" aria-label="Slide ${position}">${position}</span>
      <div><strong>${escapeHtml(title)}</strong><small>${editable ? 'Custom slide' : 'Meeting slide'}</small></div>
    </div>
    ${editable ? `
      ${action('Duplicate slide', 'Add a copy after this slide', 'duplicate', `data-presentation-duplicate-info="${escapeHtml(slide.infoSlide.id)}"`)}
      <section class="presentation-slide-copy" aria-label="Copy to another meeting">
        <h3>${icon('send')}Copy to another meeting</h3>
        <label for="presentation-slide-copy-date">Destination date</label>
        <div class="presentation-slide-copy-fields">
          <input id="presentation-slide-copy-date" type="date" value="${escapeHtml(model.sendDateValue || '')}" data-presentation-send-date aria-label="Destination date" required />
          <button type="button" data-presentation-send-slide aria-label="Copy and open meeting">Copy &amp; open ${icon('send')}</button>
        </div>
        <p>The original stays in this meeting.</p>
      </section>
      <div class="presentation-slide-delete">${action('Delete slide', 'Restore with Undo', 'trash', 'data-presentation-delete-slide', true)}</div>
    ` : `
      <p class="presentation-slide-fixed-note">${slide.readOnly ? 'This slide is read-only.' : 'This slide is generated from the meeting. It cannot be duplicated or deleted here.'}</p>
      ${slide.readOnly ? '' : action('New slide', 'Choose a layout', 'slideAdd', 'data-presentation-add-info-menu')}
    `}
    <p class="presentation-slide-action-error" data-presentation-slide-action-error role="alert" hidden></p>
  </div>`;
}
