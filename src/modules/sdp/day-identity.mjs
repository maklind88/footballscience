import { avatar, e } from "./ui.mjs";

const icons = {
  arrow: '<path d="M4 12h16m-6-6 6 6-6 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  note: '<path d="M11 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-6M9 15l4-1 9-9-3-3-9 9-1 4zm8-11 3 3"/>',
  talk: '<path d="M4 17a8 8 0 0 1-1-9q3-6 10-5 9 1 8 10-1 8-11 7l-7 2 1-5Z"/><path d="M8 10h8m-8 4h5"/>',
  eye: '<path d="M2 12S5.5 5.5 12 5.5 22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  tick: '<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  book: '<path d="M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2 7M20 5v6h-6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4m8-4v4M3 10h18m-9 3v5m-2.5-2.5h5"/>',
  people: '<circle cx="9" cy="8" r="4"/><path d="M2 20c0-7 14-7 14 0M16 5a3.5 3.5 0 0 1 0 7m2 3q4 1 4 5"/>',
};

export function icon(name) {
  return `<svg class="sd-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
}

const pitch = `<svg class="sd-pitch" aria-hidden="true" viewBox="0 0 250 155" fill="none" stroke="currentColor" stroke-width="1.2">
  <g opacity=".33" transform="rotate(-17 153 99)">
    <path d="M12-38h187V200H12zM199 9h-69v128h69m0-94h-25v62h25m0-48h9v32h-9zM130 43q-30 30 0 60"/>
    <circle cx="151" cy="73" r="2" fill="currentColor"/><circle cx="12" cy="73" r="32"/>
  </g>
  <path d="M39 142Q62 74 112 86T173 32" stroke-dasharray="4 5" stroke-width="1.7"/>
  <path d="m165 38 9-8 5 11" stroke-width="1.8"/>
  <circle cx="74" cy="83" r="7" stroke-width="2"/><circle cx="169" cy="108" r="5" fill="currentColor"/>
  <path d="m99 44 10 10m0-10L99 54m32 52 10 10m0-10-10 10" stroke-width="2.2" stroke-linecap="round"/>
</svg>`;

export function personBanner(staff, role = staff.role) {
  return `<div class="sd-identity sd-person">${avatar(staff)}
    <div><h2>${e(staff.name)}</h2>${role ? `<small>${e(role)}</small>` : ""}</div>${pitch}</div>`;
}

export function welcomeBanner() {
  return `<div class="sd-identity sd-person"><div><small>First conversation</small>
    <h2>Who would you like to talk to first?</h2></div>${pitch}</div>`;
}
