// One optical size and stroke weight for the editor's controls.
const paths = {
  text: '<path d="M4 5h16M12 5v14M8 19h8"/>',
  shape: '<rect x="3" y="3" width="12" height="12" rx="2"/><circle cx="16" cy="16" r="5"/>',
  symbol: '<path d="m12 3 2.7 5.5 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/>',
  players: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-3a8 8 0 0 1 16 0v3Z"/>',
  animate: '<path d="m9 5 11 7-11 7ZM3 8h2M2 12h3M3 16h2"/>',
  color: '<path d="M12 3c-2 3-7 7-7 11a7 7 0 0 0 14 0c0-4-5-8-7-11Z"/><path d="M8 15a4 4 0 0 0 4 4"/>',
  style: '<path d="m4 20 5-2L20 7a2.8 2.8 0 0 0-4-4L5 14ZM13 6l5 5M5 14l4 4"/>',
  duplicate: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M15 8V4H4v11h4"/>',
  send: '<path d="M9 5H4v15h15v-5M13 4h7v7M20 4l-9 9"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  undo: '<path d="M8 5 3 10l5 5M3 10h11a6 6 0 0 1 0 12" transform="translate(0 -2)"/>',
  redo: '<path d="m16 5 5 5-5 5M21 10H10a6 6 0 0 0 0 12" transform="translate(0 -2)"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
};
export function renderPresentationToolIcon(type) {
  return `<span class="presentation-keynote-icon has-svg" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" focusable="false">${paths[type] || paths.more}</svg></span>`;
}
