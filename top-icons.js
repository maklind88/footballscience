const paths = {
nutrition: '<g transform="scale(.75)" stroke-width="1.7"><circle cx="16" cy="16" r="8.2"/><circle cx="16" cy="16" r="5" stroke-width="1.25"/><path d="M1.7 5v6.4a2.2 2.2 0 0 0 4.4 0V5M3.9 5v22M29.7 27V5c-2.2 1.4-3.2 5.1-3.2 10.7v1.9h3"/></g>',
home: '<path d="M3 11.2 12 3l9 8.2M5.5 10.4V21h4.2v-5.6h4.6V21h4.2V10.4"/>',
"game-simulator": '<path d="M6 11h4M8 9v4M15 12h.01M18 10h.01M17.3 5H6.7a4 4 0 0 0-4 3.5L2 14.3a3 3 0 0 0 5.1 2.4L9.8 14h4.4l2.7 2.7a3 3 0 0 0 5.1-2.4l-.7-5.8a4 4 0 0 0-4-3.5Z"/>',
schedule: '<path d="M8 2v4M16 2v4M3 10h18"/><rect x="3" y="4" width="18" height="18" rx="3"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/>',
"game-model": '<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="M12 4.5v15"/><circle cx="12" cy="12" r="2.2"/><g fill="currentColor" stroke="none"><circle cx="6.6" cy="8.8" r="1.25"/><circle cx="6.6" cy="15.2" r="1.25"/><circle cx="17.4" cy="8.8" r="1.25"/><circle cx="17.4" cy="15.2" r="1.25"/></g>',
gameplan: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="M7 15h3.4l4-5.5H18m-2.7-2.4L18 9.5l-2.7 2.4"/><circle cx="7" cy="15" r="1.2" fill="currentColor" stroke="none"/>',
periodization: '<path d="M21 12a9 9 0 0 0-15.5-6.2L3 8M3 3v5h5M3 12a9 9 0 0 0 15.5 6.2L21 16M21 21v-5h-5"/><circle cx="12" cy="12" r="2.5"/>',
"performance-room": '<path d="M3 13h4l3-7 4 12 3-7h4"/>',
"set-pieces-room": '<path d="M5 21V4M5 5c3-2 5 2 9 0v6c-4 2-6-2-9 0M3 21h8M5 21a4 4 0 0 1 4-4"/><circle cx="17.5" cy="17.5" r="4"/><path d="m17.5 15.5 1.5 1.1-.6 1.8h-1.8l-.6-1.8 1.5-1.1ZM17.5 15.5v-2M19 16.6l1.9-.6M18.4 18.4l1.1 1.6M16.6 18.4 15.5 20M16 16.6l-1.9-.6" stroke-width="1.35"/>',
"session-planner": '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M12 5v14M3 12h4M17 12h4"/><circle cx="12" cy="12" r="2.4"/>',
"season-review": '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 3v18M11 8h6m-6 5 2 2 4-4"/>',
"sdp": '<circle cx="8" cy="7" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2 20v-1a6 6 0 0 1 12 0v1M15 15a5 5 0 0 1 7 4v1"/>',
"idp": '<circle cx="8" cy="7" r="3"/><path d="M4.5 21v-1.8a4.2 4.2 0 0 1 4.2-4.2H10"/><path d="M12.4 18.4 17 13.8l2 2 2.5-5.3-5.3 2.5 2 2-4.6 4.6"/><path d="M13 8.5h4.5M15.3 6.2v4.6"/>',
"player-profiles": '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/>',
academy: '<path d="m2 9 10-5 10 5-10 5L2 9Zm4 2v5.5q6 5 12 0V11m4-2v7"/>',
scouting: '<circle cx="11" cy="11" r="6"/><path d="m16 16 5 5M8.5 11h5M11 8.5v5"/>',
"transfer-room": '<path d="M3 7h18m-4-4 4 4-4 4M21 17H3m4-4-4 4 4 4"/>',
"analysis-room": '<rect x="3" y="4" width="18" height="14" rx="2"/><path d="M8 21h8M12 18v3M7.5 14.5l3-3 2.2 2.2 3.8-5"/>',
skunks: `<g transform="scale(.25)" fill="currentColor" stroke="none" fill-rule="evenodd">
  <path d="M36 66C10 65-2 42 8 22 18 1 52-4 75 14L63 15C76 21 84 32 85 47L74 39C68 34 61 35 57 41 45 37 35 38 30 42 38 44 43 50 42 57L36 66Z
    M14 48C10 21 38 6 61 17 42 14 20 25 14 48Z"/>
  <path d="M5 82Q17 78 25 64 31 54 46 53Q44 64 36 73L47 73 55 82Z"/>
  <path d="M41 75Q48 68 48 60C42 52 50 41 59 50Q67 47 74 50C83 41 92 52 86 60Q86 68 93 75L83 76Q67 98 51 76Z
    M59 53Q67 51 75 53L69 63V69Q80 75 67 84 54 75 65 69V63Z
    M52 63Q59 62 60 68 53 70 52 63ZM82 63Q75 62 74 68 81 70 82 63Z"/>
  <path d="M63 74Q67 72 71 74 67 82 63 74Z"/>
</g>`,
staff: '<circle cx="12" cy="6" r="2.5"/><circle cx="4.6" cy="9.4" r="1.9"/><circle cx="19.4" cy="9.4" r="1.9"/><path d="M7.5 20v-1.5a4.5 4.5 0 0 1 9 0V20M2 18.5v-1a3.3 3.3 0 0 1 4.4-3.1M22 18.5v-1a3.3 3.3 0 0 0-4.4-3.1"/>',
"medical-team": '<path d="M12 20.6 5.7 14.8C2.7 12 2.4 7.2 5.9 5.2c2.1-1.2 4.6-.5 6.1 1.5 1.5-2 4-2.7 6.1-1.5 3.2 1.8 3.3 6 1 8.9M18 10.5v8M14 14.5h8"/>',
admin: '<path d="M12 3 5 6v5c0 4.6 2.9 8.6 7 10 4.1-1.4 7-5.4 7-10V6l-7-3Zm-2.7 9.1 1.9 1.9 3.8-4.1"/>',
"my-profile": '<path d="M19 21a7 7 0 0 0-14 0"/><circle cx="12" cy="7" r="4"/>',
};

export function getTopIconSvg(workspaceId) {
return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[workspaceId] ?? '<circle cx="12" cy="12" r="8"/>'}</svg>`;
}
