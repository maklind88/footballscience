import { renderPresentationToolIcon as icon } from './presentation-toolbar-icons.mjs';
import { canPrepareMeeting } from "./presentation-prepared-addition.mjs";

export function renderSlideActionsContent(model, slide, escapeHtml) {
  const editable = Boolean(slide.infoSlide?.id && !slide.readOnly);
  const action = (label, detail, symbol, attrs, destructive = false) => `
    <button type="button" class="presentation-slide-command${destructive ? ' is-destructive' : ''}" ${attrs} aria-label="${label}">
      ${icon(symbol)}<span><strong>${label}</strong><small>${detail}</small></span>
    </button>`;
  return `<div class="presentation-slide-actions">
    ${canPrepareMeeting(model) ? action('Update department expectations', 'Check the saved meeting', 'slideAdd', 'data-presentation-prepare-meeting aria-haspopup="dialog"') : ''}
    ${model.canManageAccess ? action('Presentation access', model.restrictedAccess ? 'Manage viewers and editors' : 'Who can view and edit', 'lock', 'data-presentation-access aria-haspopup="dialog"') : ''}
    ${model.sharedMediaEnabled && model.localMediaCount > 0 && !model.viewOnly && !model.presenting
      ? action('Share local files', `${Number(model.localMediaCount)} local ${model.localMediaCount === 1 ? 'file' : 'files'} in this meeting`, 'send', 'data-presentation-share-media aria-haspopup="dialog"')
      : ''}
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
    ` : `
      ${slide.removableOverview ? '' : `<p class="presentation-slide-fixed-note">${slide.readOnly ? 'This slide is read-only.' : 'This slide is generated from the meeting. It cannot be duplicated or deleted here.'}</p>`}
      ${slide.readOnly ? '' : action('New slide', 'Choose a layout', 'slideAdd', 'data-presentation-add-info-menu')}
    `}
    ${model.overviewHidden && !slide.readOnly ? action('Restore Overview', 'Show in this meeting', 'undo', 'data-presentation-restore-overview') : ''}
    ${editable || slide.removableOverview ? `<div class="presentation-slide-delete">${action('Delete slide',
      slide.removableOverview ? 'Remove Overview from this meeting' : 'Restore with Undo', 'trash', 'data-presentation-delete-slide', true)}</div>` : ''}
    <p class="presentation-slide-action-error" data-presentation-slide-action-error role="alert" hidden></p>
  </div>`;
}
