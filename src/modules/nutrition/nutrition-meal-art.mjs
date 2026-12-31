// Small, decorative service illustrations. Actual dishes always come from the menu.
const dish = `<circle cx="24" cy="25" r="22" fill="#c9ced4"/>
  <circle cx="24" cy="24" r="22" fill="#fff" stroke="#e3e6e9"/>
  <circle cx="24" cy="24" r="17.5" fill="#f5eee1" stroke="#e5d5c3"/>`;
const leaves = `<path fill="#6aa24c" d="M11 26q-6-4-1-9-1-7 7-6 4-7 10-1l-1 15z"/>
  <path fill="#94b958" d="M9 20q8-1 9 6-6 2-9-6zm4-7q8 0 7 9-7-1-7-9zm10-4q5 4-1 10-4-7 1-10z"/>`;
const fruit = `<circle cx="14" cy="27" r="3.7" fill="#d55439"/><circle cx="19" cy="33" r="4" fill="#e76841"/>
  <path stroke="#ffbb8f" stroke-width="1.7" fill="none" d="M12 27q0-2 2-2m3 8q0-2 2-2"/>`;
const breakfast = dish + `<ellipse fill="#bd732e" cx="24" cy="25" rx="15" ry="13"/>
  <ellipse fill="#e6a043" cx="24" cy="22" rx="15" ry="12"/>
  <ellipse fill="#ffcc72" cx="24" cy="21" rx="13" ry="10"/>
  <path fill="#fff5d4" d="M15 21q0-9 11-7t3 11q-9 5-14-4z"/>
  <g fill="#494666"><circle cx="18" cy="21" r="3"/><circle cx="24" cy="25" r="2.5"/><circle cx="25" cy="16" r="3"/></g>
  <path fill="#d94e41" d="M26 21q2-7 9-2l-5 7zM12 23q5-4 8 2l-6 4z"/>
  <path fill="#4d8744" d="M30 15q-1-6 6-6t-6 6z"/>`;
const lunch = dish + leaves + fruit + `<path fill="#f8da89" d="M30 10q10 5 10 15T26 40l-3-9z"/>
  <g transform="rotate(-27 25 23)" fill="#d7893d" stroke="#f6c674" stroke-width="1.5">
    <rect x="18" y="14" width="16" height="6" rx="3"/><rect x="17" y="21" width="18" height="6" rx="3"/>
    <rect x="18" y="28" width="15" height="6" rx="3"/>
  </g><path fill="#41824a" d="M25 26q-5-1-5-7 6 0 5 7 0-8 6-7 1 6-6 7z"/>`;
const snack = `<path d="M24 17Q6 9 7 24q1 11 10 17c3 2 5 0 7 0s4 2 7 0q9-6 10-17 1-15-17-7" fill="#df5440"/>
  <path d="M38 17q-2 17-16 24l8 1q10-5 11-18 1-5-3-7" fill="#bf362b"/>
  <path d="M24 17q0-6-5-11" stroke="#80481f" stroke-width="3" fill="none" stroke-linecap="round"/>
  <path d="M24 14Q24 3 37 4q-3 11-13 10" fill="#65964a"/><path d="M13 25q0-5 4-5" fill="none" stroke="#ffa795" stroke-width="3" stroke-linecap="round"/>`;
const dinner = dish + leaves + fruit + `<g transform="rotate(30 26 25)">
  <rect x="21" y="10" width="14" height="28" rx="6" fill="#d95c36"/>
  <rect x="20" y="10" width="14" height="27" rx="6" fill="#f88a58"/>
  <path stroke="#ffce96" stroke-width="2" d="M22 15l10 5m-11 0 12 6m-11 0 10 6"/>
  </g><path fill="#eaca52" d="M17 36l8-5 4 8q-7 3-12-3"/>`;
const meals = [breakfast, lunch, snack, dinner, snack, snack, lunch, snack];

export function mealArt(slot) {
  return `<svg class="n-meal-art" aria-hidden="true" width="38" height="38" viewBox="0 0 48 48">${meals[Number(slot)] || snack}</svg>`;
}
