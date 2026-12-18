// One optical size and stroke weight for the editor's controls.
const paths = {
  text: '<path d="M4 8V4h16v4M12 4v16M8.5 20h7" stroke-width="2.2"/>',
  shape: '<rect x="2.5" y="3" width="13" height="13" rx="3" fill="currentColor" fill-opacity=".24"/><circle cx="15.5" cy="15" r="6" fill="#9edbff" stroke="#9edbff"/>',
  symbol: '<path d="m10 2 2.2 6.8L19 11l-6.8 2.2L10 20l-2.2-6.8L1 11l6.8-2.2Z" fill="currentColor" fill-opacity=".42"/><path d="M19 2v5m-2.5-2.5h5M18 16v5m-2.5-2.5h5"/>',
  players: '<path d="m8.5 3-4 1.6L1 10l4 2.4 1.2-2V21h11.6V10.4l1.2 2 4-2.4-3.5-5.4-4-1.6a3.6 3.6 0 0 1-7 0Z" fill="currentColor" fill-opacity=".23"/><path d="M10 10h4l-3 6"/>',
  animate: '<path d="m10 4 12 8-12 8Z" fill="currentColor" fill-opacity=".45"/><path d="M4 7h2m-5 5h5m-2 5h2"/>',
  color: '<g stroke="none"><circle cx="12" cy="8.5" r="6.6" fill="#ff889e"/><circle cx="8" cy="15.4" r="6.6" fill="#6cbeff"/><circle cx="16" cy="15.4" r="6.6" fill="#6ce4a7"/><path d="M5.5 9.3A6.6 6.6 0 0 1 14.5 14a6.6 6.6 0 0 1-9-4.7" fill="#c399ff"/><path d="M18.5 9.3A6.6 6.6 0 0 0 9.5 14a6.6 6.6 0 0 0 9-4.7" fill="#ffda7c"/><path d="M12 10.2a6.6 6.6 0 0 1 0 10.5 6.6 6.6 0 0 1 0-10.5" fill="#91eff0"/><path d="M12 10.2a6.6 6.6 0 0 1 2.5 4.4 6.6 6.6 0 0 1-5 0 6.6 6.6 0 0 1 2.5-4.4" fill="#fff"/></g>',
  style: '<path d="M3 6h3m5 0h10M3 12h10m5 0h3M3 18h3m5 0h10"/><g fill="currentColor" fill-opacity=".3"><circle cx="8.5" cy="6" r="2.4"/><circle cx="15.5" cy="12" r="2.4"/><circle cx="8.5" cy="18" r="2.4"/></g>',
  duplicate: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M15 8V4H4v11h4"/>',
  send: '<path d="M9 5H4v15h15v-5M13 4h7v7M20 4l-9 9"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  undo: '<path d="M8 3 3 8l5 5M3 8h12a6 6 0 0 1 0 12H9"/>',
  redo: '<path d="m16 3 5 5-5 5M21 8H9a6 6 0 0 0 0 12h6"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  insert: '<rect x="3" y="4" width="14" height="16" rx="2"/><circle cx="7.5" cy="8.5" r="1"/><path d="m3 17 4-4 3 3 3-3 4 4M20 3v6M17 6h6"/>',
  theme: '<path d="M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1.5-3.3 1.5 1.5 0 0 1 1.1-2.5H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3Z"/><circle cx="7" cy="10" r=".8"/><circle cx="10" cy="6.5" r=".8"/><circle cx="15" cy="7" r=".8"/><circle cx="17.5" cy="11" r=".8"/>',
  slideAdd: '<path d="M13 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-7M19 2v6M16 5h6"/><path d="M6 10h7M6 14h11"/>',
  add: '<path d="M12 5v14M5 12h14"/>',
};
export function renderPresentationToolIcon(type) {
  return `<span class="presentation-keynote-icon has-svg" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" focusable="false">${paths[type] || paths.more}</svg></span>`;
}
