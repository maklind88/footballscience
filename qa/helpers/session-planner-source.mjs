import { readFileSync } from "node:fs";

// Each source contract covers its entry module and only the implementation files it owns.
const parts = {
  "workspace-controller": [
    "player-insights",
    "goalkeeper-actions",
    "workspace-boards",
    "player-selection",
    "custom-players",
    "player-lineups",
    "player-drag",
    "print-actions",
    "library-panels",
    "block-actions",
    "exercise-edits",
    "history-actions",
    "workspace-view",
    "leaderboard-award",
  ],
  "tactical-controller": ["tactical-selection", "tactical-editing"],
  "visual-renderer": ["visual-elements", "visual-measurements", "visual-handles", "visual-preview"],
  "print-renderer": ["print-cards", "print-diagrams"],
  "player-board-renderer": ["player-board-bridge", "player-board-profiles"],
  "workspace-renderer": ["builder-fields"],
};

export function readSessionPlannerSource(owner) {
  const root = new URL("../../src/modules/session-planner/", import.meta.url);
  const read = (name) => readFileSync(new URL("session-planner-" + name + ".mjs", root), "utf8");
  const entry = read(owner);
  for (const name of parts[owner]) {
    if (!entry.includes(`from "./session-planner-${name}.mjs"`)) {
      throw new Error(`Session Planner ${owner} must reference ${name}`);
    }
  }
  return [entry, ...parts[owner].map(read)].join("\n");
}
