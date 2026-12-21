import { defaultEscapeHtml } from "../../core/default-escape-html.mjs";

export const tacticalBoardPitchDimensions = {
  length: 105,
  width: 65,
};

export const tacticalBoardPitchModeOptions = [
  { key: "full", label: "Full pitch", dimensions: { x: 65, y: 105 }, landscape: false },
  { key: "full-wide", label: "Full pitch wide", dimensions: { x: 105, y: 65 }, landscape: true },
  { key: "attacking-half", label: "Attacking half", dimensions: { x: 65, y: 52.5 }, landscape: false },
  { key: "defending-half", label: "Defending half", dimensions: { x: 65, y: 52.5 }, landscape: false },
  { key: "goalkeeper", label: "Goalkeeper box", dimensions: { x: 65, y: 33 }, landscape: false },
];

export const tacticalBoardPitchModeKeys = new Set(tacticalBoardPitchModeOptions.map((option) => option.key));

export function normalizeTacticalBoardPitchMode(value = "attacking-half", fallback = "attacking-half") {
  const aliases = {
    half: "attacking-half",
    "final-third": "attacking-half",
    box: "goalkeeper",
  };
  const normalized = String(value || fallback).trim();
  const resolved = aliases[normalized] || normalized;
  return tacticalBoardPitchModeKeys.has(resolved) ? resolved : fallback;
}

export function getTacticalBoardPitchModeOption(mode = "attacking-half", fallback = "attacking-half") {
  const normalized = normalizeTacticalBoardPitchMode(mode, fallback);
  return tacticalBoardPitchModeOptions.find((option) => option.key === normalized)
    || tacticalBoardPitchModeOptions.find((option) => option.key === fallback)
    || tacticalBoardPitchModeOptions[0];
}

export function tacticalBoardPitchModeLabel(mode = "attacking-half", fallback = "attacking-half") {
  return getTacticalBoardPitchModeOption(mode, fallback).label;
}

export function tacticalBoardPitchMeasurementLabel(mode = "attacking-half") {
  const option = getTacticalBoardPitchModeOption(mode);
  return `${option.dimensions.x} x ${option.dimensions.y} m`;
}

export function renderTacticalBoardArrowMarkerDef(markerId = "tactical-board-arrow", options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  return `
    <marker id="${escapeHtml(markerId)}" markerWidth="6" markerHeight="6" refX="5.45" refY="3" orient="auto" markerUnits="strokeWidth" viewBox="0 0 6 6">
      <path d="M0.75,0.6 L5.45,3 L0.75,5.4 Z" fill="context-stroke" stroke="context-stroke" stroke-width="0.22" stroke-linejoin="round"></path>
    </marker>
  `;
}

export function renderTacticalBoardPitchSvgLines(mode = "attacking-half", options = {}) {
  const escapeHtml = typeof options.escapeHtml === "function" ? options.escapeHtml : defaultEscapeHtml;
  const pitchMode = normalizeTacticalBoardPitchMode(mode);
  const className = String(options.className || "").trim();
  const label = String(options.ariaLabel || "Tactical pitch lines").trim();
  const rootClass = [
    "session-pitch-diagram",
    `session-pitch-diagram-mode-${pitchMode}`,
    "tactical-board-pitch-lines",
    className,
  ].filter(Boolean).join(" ");
  const isWide = pitchMode === "full-wide";
  const includeTop = ["full", "attacking-half", "goalkeeper"].includes(pitchMode);
  const includeBottom = ["full", "defending-half"].includes(pitchMode);
  const includeCenter = ["full", "full-wide"].includes(pitchMode);
  const includeHalfLine = !["goalkeeper"].includes(pitchMode);
  if (isWide) {
    return `
      <g class="${escapeHtml(rootClass)}" aria-label="${escapeHtml(label)}">
        <rect class="session-pitch-touchline" x="3" y="3" width="94" height="94" rx="1.1"></rect>
        <line class="session-pitch-halfway-line" x1="50" y1="3" x2="50" y2="97"></line>
        <circle class="session-pitch-centre-circle" cx="50" cy="50" r="8.8"></circle>
        <circle class="session-pitch-centre-spot" cx="50" cy="50" r=".55"></circle>
        <rect class="session-pitch-goal session-pitch-goal-top" x=".8" y="44.4" width="2.2" height="11.2" rx=".35"></rect>
        <rect class="session-pitch-goal session-pitch-goal-bottom" x="97" y="44.4" width="2.2" height="11.2" rx=".35"></rect>
        <rect class="session-pitch-box session-pitch-box-top" x="3" y="20.35" width="15.7" height="59.3"></rect>
        <rect class="session-pitch-box session-pitch-box-bottom" x="81.3" y="20.35" width="15.7" height="59.3"></rect>
        <rect class="session-pitch-goal-area session-pitch-goal-area-top" x="3" y="36.55" width="5.25" height="26.9"></rect>
        <rect class="session-pitch-goal-area session-pitch-goal-area-bottom" x="91.75" y="36.55" width="5.25" height="26.9"></rect>
        <circle class="session-pitch-penalty-spot session-pitch-penalty-spot-top" cx="13.48" cy="50" r=".55"></circle>
        <circle class="session-pitch-penalty-spot session-pitch-penalty-spot-bottom" cx="86.52" cy="50" r=".55"></circle>
      </g>
    `;
  }
  return `
    <g class="${escapeHtml(rootClass)}" aria-label="${escapeHtml(label)}">
      <rect class="session-pitch-touchline" x="3" y="3" width="94" height="94" rx="1.1"></rect>
      ${includeHalfLine ? `<line class="session-pitch-halfway-line" x1="3" y1="${pitchMode === "attacking-half" ? "97" : pitchMode === "defending-half" ? "3" : "50"}" x2="97" y2="${pitchMode === "attacking-half" ? "97" : pitchMode === "defending-half" ? "3" : "50"}"></line>` : ""}
      ${includeCenter ? '<circle class="session-pitch-centre-circle" cx="50" cy="50" r="8.8"></circle><circle class="session-pitch-centre-spot" cx="50" cy="50" r=".55"></circle>' : ""}
      ${pitchMode === "attacking-half" ? '<circle class="session-pitch-centre-circle session-pitch-centre-circle-partial" cx="50" cy="97" r="8.8"></circle>' : ""}
      ${pitchMode === "defending-half" ? '<circle class="session-pitch-centre-circle session-pitch-centre-circle-partial" cx="50" cy="3" r="8.8"></circle>' : ""}
      ${includeTop ? `
        <rect class="session-pitch-goal session-pitch-goal-top" x="44.4" y=".8" width="11.2" height="2.2" rx=".35"></rect>
        <rect class="session-pitch-box session-pitch-box-top" x="20.35" y="3" width="59.3" height="${pitchMode === "goalkeeper" ? "50" : "15.7"}"></rect>
        <rect class="session-pitch-goal-area session-pitch-goal-area-top" x="36.55" y="3" width="26.9" height="${pitchMode === "goalkeeper" ? "16.7" : "5.25"}"></rect>
        <circle class="session-pitch-penalty-spot session-pitch-penalty-spot-top" cx="50" cy="${pitchMode === "goalkeeper" ? "36.3" : "13.48"}" r=".55"></circle>
      ` : ""}
      ${includeBottom ? `
        <rect class="session-pitch-goal session-pitch-goal-bottom" x="44.4" y="97" width="11.2" height="2.2" rx=".35"></rect>
        <rect class="session-pitch-box session-pitch-box-bottom" x="20.35" y="81.3" width="59.3" height="15.7"></rect>
        <rect class="session-pitch-goal-area session-pitch-goal-area-bottom" x="36.55" y="91.75" width="26.9" height="5.25"></rect>
        <circle class="session-pitch-penalty-spot session-pitch-penalty-spot-bottom" cx="50" cy="86.52" r=".55"></circle>
      ` : ""}
    </g>
  `;
}
