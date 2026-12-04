// Trusted, local vector geometry. Persist IDs, never imported SVG markup.
const entry = (type, label, category, paths, keywords = '', icon = false) => ({ type, label, category, paths, keywords, icon });
export const shapeOptions = [
  entry('rect', 'Rectangle', 'Basics', '<rect x="8" y="16" width="84" height="68" rx="2"/>'),
  entry('circle', 'Circle', 'Basics', '<circle cx="50" cy="50" r="40"/>'),
  entry('triangle', 'Triangle', 'Basics', '<path d="M50 8 94 88H6Z"/>'),
  entry('diamond', 'Diamond', 'Basics', '<path d="m50 5 44 45-44 45L6 50Z"/>'),
  entry('line', 'Line', 'Directions', '<path d="M8 50h84" fill="none"/>'),
  entry('arrow', 'Arrow', 'Directions', '<path d="M6 38h53V15l35 35-35 35V62H6Z"/>'),
  entry('star', 'Star', 'Basics', '<path d="m50 5 13 29 32 3-24 22 7 32-28-16-28 16 7-32L5 37l32-3Z"/>'),
  entry('rounded-rect', 'Rounded rectangle', 'Basics', '<rect x="5" y="8" width="90" height="84" rx="18"/>'),
  entry('hexagon', 'Hexagon', 'Basics', '<path d="M25 8h50l23 42-23 42H25L2 50Z"/>'),
  entry('pentagon', 'Pentagon', 'Basics', '<path d="m50 4 46 34-18 54H22L4 38Z"/>'),
  entry('speech-bubble', 'Speech bubble', 'Basics', '<path d="M8 8h84v62H38L15 93V70H8Z"/>', 'callout comment note'),
  entry('bracket', 'Bracket', 'Basics', '<path d="M32 8H12v84h20M68 8h20v84H68" fill="none"/>', 'group grouping'),
  entry('arrow-left', 'Left arrow', 'Directions', '<path d="M94 38H41V15L6 50l35 35V62h53Z"/>'),
  entry('arrow-up', 'Up arrow', 'Directions', '<path d="M38 94V41H15L50 6l35 35H62v53Z"/>'),
  entry('arrow-down', 'Down arrow', 'Directions', '<path d="M38 6v53H15l35 35 35-35H62V6Z"/>'),
  entry('arrow-both', 'Double arrow', 'Directions', '<path d="m3 50 25-30v18h44V20l25 30-25 30V62H28v18Z"/>', 'two way switch'),
  entry('curved-arrow', 'Curved arrow', 'Directions', '<path d="M10 86V60Q10 20 70 20h14M68 5l18 15-18 15" fill="none"/>', 'movement run rotation'),
  entry('dashed-arrow', 'Dashed arrow', 'Directions', '<path d="M8 50h69" fill="none" stroke-dasharray="10 8"/><path d="m70 30 22 20-22 20" fill="none"/>', 'pass passing movement'),
];
export const vectorSymbols = [
  entry('football', 'Football', 'Football', '<circle cx="50" cy="50" r="43"/><path d="m50 29 20 15-8 24H38l-8-24ZM50 29V7M70 44l22-8M62 68l14 18M38 68 24 86M30 44 8 36" fill="none"/>', 'ball soccer boll', true),
  entry('goal', 'Goal', 'Football', '<path d="M7 84V22h86v62M7 84h86M16 84V31h68v53M16 44h68M16 58h68M16 72h68M30 31v53M44 31v53M58 31v53M72 31v53" fill="none"/>', 'net finish mål', true),
  entry('cone', 'Cone', 'Football', '<path d="M42 10h16l26 76H16ZM10 86h80v8H10Z"/><path d="M32 40h36M24 64h52" fill="none"/>', 'training equipment kon', true),
  entry('bib', 'Training bib', 'Football', '<path d="M27 10h16q7 20 14 0h16v24l16 12v45H11V46l16-12Z"/>', 'vest jersey shirt väst tröja', true),
  entry('pitch', 'Pitch', 'Football', '<rect x="8" y="5" width="84" height="90" rx="2"/><g fill="none"><path d="M8 50h84M30 5v18h40V5M30 95V77h40v18"/><circle cx="50" cy="50" r="14"/></g>', 'field football plan', true),
  entry('whistle', 'Whistle', 'Football', '<path d="M12 55a27 27 0 1 0 53 0h27V29H62L47 42H12Z"/><circle cx="38" cy="60" r="12" fill="none"/><path d="m73 15 7-9M89 21l7-3" fill="none"/>', 'coach referee start visselpipa', true),
  entry('stopwatch', 'Stopwatch', 'Football', '<circle cx="50" cy="57" r="34"/><path d="M50 23V9M39 9h22M77 30l9-9M50 37v22l13 8" fill="none"/>', 'time tempo duration tid', true),
  entry('trophy', 'Trophy', 'Football', '<path d="M28 10h44v23c0 24-44 24-44 0ZM50 52v27M30 91v-12h40v12Z"/><path d="M28 18H10v12q0 17 23 17M72 18h18v12q0 17-23 17" fill="none"/>', 'win winner cup pokal', true),
  entry('player-marker', 'Player marker', 'Football', '<circle cx="50" cy="50" r="42"/><circle cx="50" cy="36" r="12" fill="none"/><path d="M26 75v-8a24 20 0 0 1 48 0v8" fill="none"/>', 'person position spelare', true),
  entry('corner-flag', 'Corner flag', 'Football', '<path d="M25 8v84M25 12h55L64 30l16 18H25"/><path d="M10 92h52" fill="none"/>', 'restart flagga hörna', true),
  entry('target', 'Target', 'Briefing', '<circle cx="50" cy="50" r="42"/><circle cx="50" cy="50" r="27" fill="none"/><circle cx="50" cy="50" r="10"/>', 'objective focus aim mål', true),
  entry('shield', 'Shield', 'Briefing', '<path d="M50 5 86 20v30c0 22-20 37-36 45-16-8-36-23-36-45V20Z"/><path d="m32 47 13 13 25-26" fill="none"/>', 'defend protection försvar', true),
  entry('lightning', 'Lightning', 'Briefing', '<path d="M58 4 17 56h29l-4 40 41-54H55Z"/>', 'intensity energy press blixt', true),
  entry('eye', 'Eye', 'Briefing', '<path d="M4 50Q50-10 96 50 50 110 4 50Z"/><circle cx="50" cy="50" r="17" fill="none"/>', 'scan observe vision scanning', true),
  entry('check-badge', 'Check badge', 'Briefing', '<circle cx="50" cy="50" r="42"/><path d="m28 50 16 16 29-33" fill="none"/>', 'done correct yes ready klar', true),
  entry('warning-badge', 'Warning', 'Briefing', '<path d="M50 7 96 90H4Z"/><path d="M50 34v26M50 74v2" fill="none"/>', 'attention alert caution varning', true),
];
export const symbolOptions = [
  ['&#8226;', 'bullet'], ['&#8594;', 'arrow right'], ['&#8592;', 'arrow left'], ['&#8593;', 'arrow up'], ['&#8595;', 'arrow down'],
  ['&#10003;', 'check'], ['&#10005;', 'cross'], ['+', 'plus'], ['&#8722;', 'minus'], ['&#9733;', 'star'],
  ['&#9888;', 'warning'], ['&#9679;', 'circle'], ['&#9675;', 'open circle'], ['&#9632;', 'square'], ['&#9633;', 'open square'],
  ['&#9650;', 'triangle'], ['&#9670;', 'diamond'], ['&#8212;', 'line'], ['&#8596;', 'two way arrow'], ['&#10084;', 'heart'],
].map(([value, label]) => ({ value, label, category: 'Marks', keywords: '' }));
export const assetCatalog = [...shapeOptions, ...vectorSymbols];
export const assetByType = new Map(assetCatalog.map(item => [item.type, item]));
export const shapeTypes = new Set(assetByType.keys());
const legacyTypes = new Set(['rect', 'circle', 'triangle', 'diamond', 'line', 'arrow', 'star']);
export function hasVectorShape(type) { return assetByType.has(type) && !legacyTypes.has(type); }
export function renderAssetSvg(type, preview = false) {
  const item = assetByType.get(type);
  if (!item) return '';
  return `<svg class="presentation-asset-svg" viewBox="0 0 100 100" preserveAspectRatio="${item.icon || preview ? 'xMidYMid meet' : 'none'}" aria-hidden="true" focusable="false" fill="${preview ? 'currentColor' : 'var(--presentation-shape-fill)'}" fill-opacity="${preview ? '.16' : '1'}" stroke="${preview ? 'currentColor' : 'var(--presentation-shape-stroke)'}" stroke-width="${preview ? '4' : '3'}" stroke-linecap="round" stroke-linejoin="round">${item.paths}</svg>`;
}
