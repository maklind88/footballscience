// Use the existing rotatable equipment data (type, label, colour and rotation).
// A plain gate keeps its original appearance and behaviour.
const equipment = new Map([["hurdle", "Hurdle"], ["ladder", "Agility ladder"]]);

export function tacticalEquipmentPreset(tool) {
  return equipment.has(tool) ? { type: "gate", label: equipment.get(tool) } : { type: tool };
}

export function agilityKind(element) {
  if (element?.type === "gate") {
    for (const [kind, label] of equipment) if (element.label === label) return kind;
  }
  return "";
}

export function canRotateEquipment(element, isGoalType) {
  return isGoalType(element?.type) || Boolean(agilityKind(element));
}

// The toolbox uses a shorter ladder so the rungs remain distinct at icon size.
export function renderAgilityEquipment(kind, icon = false) {
  const colour = icon ? (kind === "ladder" ? "#ffb21d" : "#f97316") : "var(--session-tactical-color)";
  if (kind === "hurdle") {
    return `<svg aria-hidden="true" viewBox="0 0 32 22" fill="none" stroke-linejoin="round" stroke-linecap="round">
      <path d="M2 19h8m12 0h8" stroke="#15273c" stroke-width="3"/>
      <path d="M5 18 7 4h18l2 14" stroke="#79350e" stroke-width="5.5"/>
      <path d="M5 18 7 4h18l2 14" stroke="${colour}" stroke-width="3.8"/>
      <path d="M11 4h2m6 0h2" stroke="white" stroke-width="3.7" stroke-linecap="butt"/>
    </svg>`;
  }
  const count = icon ? 4 : 8;
  const end = (count - 1) * 10 + 3;
  const rungs = Array.from({ length: count }, (_, i) => 'M2 ' + (3 + i * 10) + 'h16').join("");
  return `<svg aria-hidden="true" viewBox="0 0 20 ${end + 3}" fill="none" stroke-linejoin="round">
    <path d="M2 0v${end + 3}M18 0v${end + 3}" stroke="#192638" stroke-width="3"/>
    <path d="${rungs}" stroke="#483515" stroke-width="4.5"/>
    <path d="${rungs}" stroke="${colour}" stroke-width="3"/>
  </svg>`;
}
