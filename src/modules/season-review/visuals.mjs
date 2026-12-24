// Decorative marks only. Navigation and actions always have a text label.
const paths = {
  coaches: "M15 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0ZM16 4a3.5 3.5 0 0 1 0 6.8M18 13a5 5 0 0 1 4 5v2",
  mic: "M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0ZM5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-3 0h6",
  reflections: "M15 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-9M7 4v17M11 15l.6-3.8 8-8a1.8 1.8 0 0 1 2.5 2.5l-8 8Z",
  follow: "M21 12a9 9 0 1 1-3-6.7L21 8m0-5v5h-5M8 12l3 3 5-6",
  summary: "M5 3h10l4 4v14H5zM14 3v5h5M9 12h6m-6 4h4",
  calendar: "M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM8 3v4m8-4v4M4 10h16M8 14h1m3 0h1m-5 3h1",
  previous: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v6l3 2",
  search: "M17.5 10.5a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM16 16l5 5",
  repeat: "M3 11V9a3 3 0 0 1 3-3h14m-4-4 4 4-4 4M21 13v2a3 3 0 0 1-3 3H4m4 4-4-4 4-4",
  import: "M3 15v3a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3M12 3v12m-5-5 5 5 5-5",
  plus: "M5 12h14M12 5v14",
};

export function icon(name) {
  return `<svg class="sr-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"
    fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="${paths[name]}"/></svg>`;
}

// A notebook on the pitch, reserved for the empty journal.
export const journalArt = `<svg class="sr-journal-art" aria-hidden="true" viewBox="0 0 520 300" fill="none"
  stroke-linecap="round" stroke-linejoin="round">
  <g transform="rotate(-16 260 150)" stroke="currentColor">
    <g opacity=".12" stroke-width="1.6">
      <path d="M-70-62H456v410H-70zM128-62v410M456 21H345v246h111M456 91h-37v106h37M345 97a57 57 0 0 0 0 94"/>
      <circle cx="128" cy="144" r="57"/><circle cx="128" cy="144" r="3" fill="currentColor"/>
    </g>
    <path opacity=".56" stroke-width="2" stroke-dasharray="5 8" d="M27 189Q65 116 126 112M159 98Q284 2 380 95"/>
    <path opacity=".65" stroke-width="2.7" d="m366 94 15 2-3-15"/>
    <g stroke-width="3" opacity=".65"><path d="m78 66 13 13m0-13L78 79m63 162 13 13m0-13-13 13M394 179l13 13m0-13-13 13"/>
      <circle cx="21" cy="201" r="8"/><circle cx="143" cy="109" r="8"/><circle cx="374" cy="227" r="8"/></g>
  </g>
  <g transform="rotate(-10 248 153)" class="sr-book">
    <rect x="173" y="66" width="149" height="183" rx="12" fill="#162f47"/>
    <rect x="177" y="63" width="143" height="181" rx="10" fill="#e0edea"/>
    <rect x="177" y="59" width="143" height="181" rx="10" fill="#fff" stroke="#cbdedb"/>
    <path d="M196 59v181" stroke="#cbdfda"/>
    <path d="M174 85h14m-14 25h14m-14 25h14m-14 25h14m-14 25h14m-14 25h14" stroke="#17344b" stroke-width="5"/>
    <path d="M211 83h57" stroke="#0b7766" stroke-width="6"/>
    <path d="M211 102h89m-89 12h89m-89 12h55m-55 78h89m-89 12h70" stroke="#c0d8d4" stroke-width="3"/>
    <g stroke="#087568" stroke-width="2.2">
      <circle cx="218" cy="181" r="4"/><circle cx="258" cy="164" r="4"/>
      <path d="m228 143 8 8m0-8-8 8m41 24 8 8m0-8-8 8M281 146l9 1-2 9"/>
      <path d="M227 179q12-1 23-11m16-7 20-12" stroke-dasharray="3 5"/>
    </g>
    <path d="M291 59v27l7-5 7 5V59" fill="#17937f"/>
  </g>
  <g transform="rotate(23 341 182)" class="sr-book">
    <rect x="333" y="104" width="16" height="136" rx="5" fill="#142f48"/>
    <path d="M333 125h16v106h-16z" fill="#107f70"/><path d="M337 125v106" stroke="#49ae99" stroke-width="3"/>
    <path d="M333 231h16l-8 23z" fill="#e8c99f"/><path d="m338 246 3 9 3-9z" fill="#142f48"/>
    <path d="M333 120h16" stroke="#c6e5df" stroke-width="4"/>
  </g>
</svg>`;
