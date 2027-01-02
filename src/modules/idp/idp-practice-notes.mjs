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
  // The library's organization may contain any number of labelled lines. Keep
  // both fields intact so the editor can rejoin them without rewriting cues.
  const lines = note.split("\n");
  const index = lines.findIndex((line, i) => /^\d+ min · /.test(line) && lines[i + 1]?.startsWith("Players · "));
  if (index >= 0) {
    const facts = lines[index];
    const [duration, area, ...rest] = facts.split(" · ");
    return {
      objective: lines.slice(0, index).join("\n"), facts, setup: lines.slice(index + 1).join("\n"),
      manual: { duration, area, players: lines[index + 1].slice("Players · ".length),
        materials: rest.join(" · "), instructions: lines.slice(index + 2) },
    };
  }
  if (lines.length === 3 && /^\d+ min · /.test(lines[1])) {
    return { objective: lines[0], facts: lines[1], setup: lines[2] };
  }
  if (/\b\d+ min · /.test(note)) return findOriginal?.(note) || null;
  return null;
}
