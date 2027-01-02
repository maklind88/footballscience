// One optical size and stroke weight for the editor's controls.
const paths = {
  lock: '<rect x="4" y="10" width="16" height="11" rx="2.5" fill="currentColor" fill-opacity=".16"/><path d="M7 10V7a5 5 0 0 1 10 0v3M12 14v3"/>',
  calendar: '<rect x="2.5" y="4.5" width="19" height="17" rx="3" fill="currentColor" fill-opacity=".11"/><path d="M7 2v5M17 2v5M3 10h18"/><path d="M7 14h.3m4.7 0h.3m4.7 0h.3M7 18h.3m4.7 0h.3" stroke-width="2.3"/>',
  present: '<path d="M5.5 4.3a1.5 1.5 0 0 1 2.27-1.29l12.78 7.7a1.5 1.5 0 0 1 0 2.58L7.77 21a1.5 1.5 0 0 1-2.27-1.3Z" fill="currentColor" stroke="none"/>',
  screens: '<rect x="5.5" y="3.5" width="17" height="12.5" rx="2" fill="currentColor" fill-opacity=".18"/><path d="M16 16v4m-1.5 0h4"/><rect x="1.5" y="10" width="10.5" height="10" rx="1.5" fill="#15332f"/><path d="M5.5 17.5H8"/>',
  text: '<path d="M4 8V4h16v4M12 4v16M8.5 20h7" stroke-width="2.2"/>',
  shape: '<rect x="2.5" y="3" width="13" height="13" rx="3" fill="currentColor" fill-opacity=".24"/><circle cx="15.5" cy="15" r="6" fill="#9edbff" stroke="#9edbff"/>',
  symbol: '<path d="m10 2 2.2 6.8L19 11l-6.8 2.2L10 20l-2.2-6.8L1 11l6.8-2.2Z" fill="currentColor" fill-opacity=".42"/><path d="M19 2v5m-2.5-2.5h5M18 16v5m-2.5-2.5h5"/>',
  players: '<path d="m8.5 3-4 1.6L1 10l4 2.4 1.2-2V21h11.6V10.4l1.2 2 4-2.4-3.5-5.4-4-1.6a3.6 3.6 0 0 1-7 0Z" fill="currentColor" fill-opacity=".23"/><path d="M10 10h4l-3 6"/>',
  animate: '<path d="m10 4 12 8-12 8Z" fill="currentColor" fill-opacity=".45"/><path d="M4 7h2m-5 5h5m-2 5h2"/>',
  color: '<g stroke="none"><circle cx="12" cy="8.5" r="6.6" fill="#ff889e"/><circle cx="8" cy="15.4" r="6.6" fill="#6cbeff"/><circle cx="16" cy="15.4" r="6.6" fill="#6ce4a7"/><path d="M5.5 9.3A6.6 6.6 0 0 1 14.5 14a6.6 6.6 0 0 1-9-4.7" fill="#c399ff"/><path d="M18.5 9.3A6.6 6.6 0 0 0 9.5 14a6.6 6.6 0 0 0 9-4.7" fill="#ffda7c"/><path d="M12 10.2a6.6 6.6 0 0 1 0 10.5 6.6 6.6 0 0 1 0-10.5" fill="#91eff0"/><path d="M12 10.2a6.6 6.6 0 0 1 2.5 4.4 6.6 6.6 0 0 1-5 0 6.6 6.6 0 0 1 2.5-4.4" fill="#fff"/></g>',
  style: '<path d="M3 6h3m5 0h10M3 12h10m5 0h3M3 18h3m5 0h10"/><g fill="currentColor" fill-opacity=".3"><circle cx="8.5" cy="6" r="2.4"/><circle cx="15.5" cy="12" r="2.4"/><circle cx="8.5" cy="18" r="2.4"/></g>',
  rename: '<path d="M13 6 18 11M4 20l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L5 15zM13 20h8"/>',
  first: '<path d="M4 4v16m16-8H8m5-5-5 5 5 5"/>',
  last: '<path d="M20 4v16M4 12h12m-5-5 5 5-5 5"/>',
  transition: '<rect x="2" y="4" width="13" height="11" rx="2"/><path d="M9 15v3a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2h-5M6 9.5h5m-2-2 2 2-2 2"/>',
  duplicate: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M15 8V4H4v11h4"/>',
  send: '<path d="M9 5H4v15h15v-5M13 4h7v7M20 4l-9 9"/>',
  more: `<circle cx="12" cy="12" r="9.7" fill="currentColor" fill-opacity=".08" stroke-width="1.5"/>
    <g fill="currentColor" stroke="none"><circle cx="7.5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="16.5" cy="12" r="1.3"/></g>`,
  undo: '<path d="M8 3 3 8l5 5M3 8h12a6 6 0 0 1 0 12H9"/>',
  redo: '<path d="m16 3 5 5-5 5M21 8H9a6 6 0 0 0 0 12h6"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  insert: `<rect x="2" y="4" width="20" height="16" rx="3" fill="currentColor" fill-opacity=".15"/>
    <circle cx="7" cy="9" r="1.8" fill="#ffda86" stroke="none"/>
    <path d="m3 17 4-4 3.5 3.5 6-7 5.5 6V17q0 3-3 3H5q-2 0-2-3Z" fill="currentColor" fill-opacity=".65" stroke="none"/>`,
  theme: `<rect x="5" y="3.5" width="16.5" height="16.5" rx="2.8" fill="var(--sample-accent)" stroke="none" transform="rotate(10 13 12)"/>
    <rect x="1.5" y="5" width="17" height="15.5" rx="2.5" fill="var(--sample-bg)" stroke="#bdcedd" stroke-width="1"/>
    <path d="M5 9h8" stroke="var(--sample-accent)" stroke-width="2.4"/>
    <path d="M5 13h10M5 16h6" stroke="var(--sample-text)" stroke-width="1.6"/>`,
  slideAdd: `<rect x="1.5" y="4" width="21" height="16" rx="3" fill="currentColor" fill-opacity=".18"/>
    <path d="M12 8v8m-4-4h8" stroke-width="2.2"/>`,
  add: '<path d="M12 5v14M5 12h14"/>',
};
export function renderPresentationToolIcon(type) {
  return `<span class="presentation-keynote-icon has-svg" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" focusable="false">${paths[type] || paths.more}</svg></span>`;
}
