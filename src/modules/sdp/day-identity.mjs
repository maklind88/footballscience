import { avatar, e } from "./ui.mjs";

const icons = {
  pause: '<rect x="5" y="4" width="4" height="16" rx="1"/><rect x="15" y="4" width="4" height="16" rx="1"/>',
  filters: '<path d="M3 7h3m4 0h11M3 17h11m4 0h3"/><circle cx="8" cy="7" r="2"/><circle cx="16" cy="17" r="2"/>',
  lock: '<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',
  summary: '<path d="M4 20h16M6 16v-5m6 5V4m6 12V8"/>',
  focus: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14M10 10v7m4-7v7"/>',
  mic: '<rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2m-7 9v3m-3 0h6"/>',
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
  search: '<circle cx="10.5" cy="10.5" r="6.75"/><path d="m16 16 5 5"/>',
  profile: '<circle cx="12" cy="7.5" r="4"/><path d="M4.5 21v-1a6 6 0 0 1 6-6h3a6 6 0 0 1 6 6v1"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M8 3v4m8-4v4M3 10h18m-9 3v5m-2.5-2.5h5"/>',
};

export function icon(name) {
  return `<svg class="sd-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[name]}</svg>`;
}

export const pitch = `<svg class="sd-pitch" aria-hidden="true" viewBox="0 0 250 155" fill="none" stroke="currentColor" stroke-width="1.2">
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

// Today's picker and the directory must choose the same appointment and avatar.
export function rosterIdentity({ staff, role, nextBooked }, actorId, today) {
  const title = [role, staff.id === actorId ? "You" : ""].filter(v => v && !/^\s*[-–—]+\s*$/.test(v)).join(" · ");
  const booking = nextBooked?.date === today ? nextBooked : null;
  // Keep each person's initials the same colour when the search changes their position.
  const tone = [...staff.name].reduce((sum, letter) => sum + letter.codePointAt(0), 0) % 5;
  return { title, tone, booking };
}

export function personSearch(filters, placeholder = "Find by name or role…", key = "search") {
  return `<div class="sd-person-search">${icon("search")}
    <input data-filter type="search" name="${e(key)}" value="${e(filters[key])}" autocomplete="off"
      aria-label="Find staff" placeholder="${e(placeholder)}"></div>`;
}
