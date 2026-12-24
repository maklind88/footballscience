const icons = {
  feedback: "M20 11a8 8 0 0 1-8 8 10 10 0 0 1-4-.9L3 20l1.8-4.8A8 8 0 1 1 20 11ZM8 10h8m-8 4h5",
  body: "M15 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0M3 9c5 2 13 2 18 0M9 11v4l-2 7m8-11v4l2 7M9 15h6",
  pulse: "M2 12h5l3-9 4 18 3-9h5",
  review: "M8 5H5v16h14V5h-3M8 3h8v4H8zM8 14l3 3 5-6",
  history: "M3 4v5h5M3 9a9 9 0 1 1 .6 8M12 7v5l3 2",
  notebook: "M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6M2 7h4M2 12h4M2 17h4M10 15l.8-3.6 8.3-8.3a2 2 0 0 1 2.8 2.8l-8.3 8.3L10 15ZM17.5 4.7l2.8 2.8",
  bell: "M18 9a6 6 0 0 0-12 0c0 5-2.5 6-2.5 8H20.5C20.5 15 18 14 18 9ZM10 20a2.3 2.3 0 0 0 4 0",
  task: "M5 4h14q1 0 1 1v14q0 1-1 1H5q-1 0-1-1V5q0-1 1-1ZM8 12l3 3 5-6",
  checklist: "m3 5 1.7 1.7L8 3M11 5.5h10M3 12l1.7 1.7L8 10m3 2.5h10M3 19l1.7 1.7 3.3-3.7m3 2.5h7",
  staff: "M4 20v-2a5 5 0 0 1 5-5h2a5 5 0 0 1 5 5v2M14 6.5a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0M17 4q5 3 0 6M18 14q4 1 3 6",
  cal: "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18m-13 4h.2m3.8 0h.2m3.8 0h.2M8 17h.2m3.8 0h.2",
  cycle: "M3 10A9 9 0 0 1 19 6l2 3m0-5v5h-5M21 14A9 9 0 0 1 5 18l-2-3m0 5v-5h5M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  pitch: "M2 5h20v14H2ZM12 5v14M2 9h3v6H2m20-6h-3v6h3M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
  lift: "M5 6h3v12H5zM16 6h3v12h-3zM2 9v6m20-6v6M2 12h3m3 0h8m3 0h3",
  // Same player, plus and arrow as the IDP navigation icon in top-icons.js.
  idp: "M11 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0M4.5 21v-1.8a4.2 4.2 0 0 1 4.2-4.2H10M12.4 18.4 17 13.8l2 2 2.5-5.3-5.3 2.5 2 2-4.6 4.6M13 8.5h4.5M15.3 6.2v4.6",
  flag: "M5 22V3q3-2 7 0t8 0v10q-3 2-7 0t-8 0M2 21h6",
  meeting: "M4 4h16q2 0 2 2v9q0 2-2 2H4q-2 0-2-2V6q0-2 2-2ZM12 17v4m-4 0h8M7 9h10M7 12h6",
  down: "m6 9 6 6 6-6",
  right: "m9 5 7 7-7 7",
  prev: "m15 5-7 7 7 7",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  go: "M5 19 19 5M6 5h13v13",
  trophy: "M6 3h12v5a6 6 0 0 1-12 0ZM6 5H2q0 7 6 7m10-7h4q0 7-6 7M12 14v4m-4 3h8m-6-3h4",
  cake: "M3 21v-8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v8ZM3 15q3 4 6 0 3 4 6 0 3 4 6 0M7 11V8m5 3V8m5 3V8M7 4v1m5-2v2m5-1v1",
  x: "M6 6l12 12M18 6 6 18",
  check: "m4 12 5 5L20 6",
  pin: "M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2",
  meal: "M4 3v6q0 4 4 4t4-4V3M8 3v19M19 22V3q-4 3-4 11h4",
  play: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M10 8l6 4-6 4Z",
  in: "M13 3h7v18h-7M3 12h13l-5-5m5 5-5 5",
};

export function homeIcon(name) {
  return `<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor"
    stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[name] || icons.cal}"/></svg>`;
}

export const homeField = `<svg class="home-field" aria-hidden="true" viewBox="0 0 300 190" preserveAspectRatio="xMidYMid slice">
  <g transform="rotate(-19 176 95)" fill="none" stroke="#dceafe" stroke-width="1.3"><path opacity=".055" stroke-width="30" d="M20-100v400M80-100v400M140-100v400M200-100v400M260-100v400M320-100v400"/>
  <g opacity=".35"><path d="M25-58H273V250H25ZM151-58v308M273 20H208v153h65M273 59h-24v74h24M208 63a40 40 0 0 0 0 67"/><circle cx="151" cy="96" r="35"/><circle cx="151" cy="96" r="2" fill="#dceafe"/><circle cx="231" cy="96" r="1.7" fill="#dceafe"/></g><path d="M92 138Q132 120 143 60M164 54Q222 49 236 83" stroke="#e5f1ff" stroke-width="1.8" stroke-dasharray="4 5" stroke-linecap="round" opacity=".75"/><path d="m227 80 10 5 1-11" stroke-width="2"/>
  <g stroke="#c9dcff" fill="#5486ce" stroke-width="2.3"><circle cx="85" cy="141" r="6"/><circle cx="148" cy="46" r="6"/><circle cx="193" cy="119" r="6"/></g>
  <g fill="#ecf5ff" stroke="#2f588c"><circle cx="113" cy="77" r="5.5"/><circle cx="167" cy="155" r="5.5"/><circle cx="209" cy="73" r="5.5"/></g></g></svg>`;
