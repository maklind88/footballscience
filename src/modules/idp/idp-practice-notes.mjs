// Keep a readable note in the existing API field, including for other clients.
export function practiceNote({ objective, minutes, area, players = "", equipment = "", setup = "", timing = "" }) {
  return [
    objective, [minutes + " min", area].filter(Boolean).join(" · "),
    "Players: " + players, "Equipment: " + equipment, "Setup: " + setup, "Timing: " + timing,
  ].join("\n").trim();
}

export function originalPracticeNote(card) {
  const facts = [card.minutes + " min", card.area, card.players, card.equipment].filter(Boolean);
  return [card.objective, facts.join(" · "), card.setup, card.timing].join("\n");
}

export function readPractice(note, findOriginal) {
  if (!note) return null;
  const match = note.match(/^(?:(.*?)\n)?(\d+) min(?: · ([^\n]+))?\nPlayers: ([^\n]*)\nEquipment: ([^\n]*)\nSetup: ([\s\S]*?)\nTiming:(?: ([\s\S]*))?$/s);
  if (match) {
    const [, objective = "", minutes, area = "", players, equipment, setup, timing = ""] = match;
    return { objective, minutes, area, players, equipment, setup, timing };
  }
  // Personal copies from Individual Technical Training have a single facts line.
  const lines = note.split("\n");
  if (lines.length === 3 && /^\d+ min · /.test(lines[1])) {
    return { objective: lines[0], facts: lines[1], setup: lines[2] };
  }
  if (/\b\d+ min · /.test(note)) return findOriginal?.(note) || null;
  return null;
}
