export function renderMenuHeader(title, escapeHtml) {
  return `<header class="presentation-menu-header"><div><strong>${escapeHtml(title)}</strong></div><button type="button" data-presentation-close-menu aria-label="${escapeHtml(`Close ${title} menu`)}">×</button></header>`;
}

export function renderInsertGallery({ escapeHtml }) {
  const icons = {
    text: '<path d="M6 5h20M16 5v22M11 27h10"/>',
    image: '<rect x="3" y="5" width="26" height="22" rx="4"/><circle cx="11" cy="12" r="2"/><path d="m4 23 7-7 5 4 5-7 8 10"/>',
    video: '<rect x="3" y="5" width="26" height="22" rx="4"/><path d="m13 11 9 5-9 5z"/>',
  };
  return `<div class="presentation-insert-popover presentation-menu-panel" role="group" aria-label="Insert content">
    ${renderMenuHeader('Insert', escapeHtml)}
    <div class="presentation-insert-content-list">
      ${[
        ['text', 'Text', 'Start typing', 'data-presentation-add-text-box'],
        ['image', 'Image', 'From your device', 'data-presentation-add-media="image"'],
        ['video', 'Video', 'From your device', 'data-presentation-add-media="video"'],
      ].map(([kind, label, detail, action]) => `<button type="button" ${action} aria-label="${label}" class="presentation-insert-content-card is-${kind}">
        <span class="presentation-insert-content-icon" aria-hidden="true"><svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${icons[kind]}</svg></span>
        <span class="presentation-insert-content-label"><strong>${label}</strong><small>${detail}</small></span><span class="presentation-insert-content-plus" aria-hidden="true">+</span>
      </button>`).join('')}
    </div>
    <p class="presentation-insert-local-note">Images and videos stay on this device.</p>
  </div>`;
}
