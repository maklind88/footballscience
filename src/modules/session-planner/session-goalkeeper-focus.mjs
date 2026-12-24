// Keep these IDs stable. Session publications reference the topic, never the
// coach's private plan, notes or roster. The plan still stores its choice by title.
export const goalkeeperPosition = Object.freeze({ id: "GK", label: "GK" });
const groups = [
  ["phase", "Phase", [
    ["defending-the-goal", "Defending the Goal", "When an opponent can shoot."],
    ["defending-the-area", "Defending the Area", "When the ball enters the penalty area."],
    ["defending-the-space", "Defending the Space", "When there is space behind the back line."],
  ]],
  ["subPhase", "Sub-Phase", [
    ["shot-stopping", "Shot-stopping", "When a shot is struck towards goal."],
    ["reaction-saves", "Reaction Saves", "When a close-range shot or deflection changes the ball’s path."],
    ["recoveries", "Recoveries", "When the ball stays in play after a save."],
    ["passing-zone-entries", "Passing Zone Entries", "When a pass enters the space you defend."],
    ["one-v-one", "1v1: Block/Spread/Smother", "When an attacker breaks through one-on-one."],
    ["crossing", "Crossing", "When a wide player prepares to deliver a cross."],
    ["clearances", "Clearances", "When a loose ball needs to be cleared from danger."],
  ]],
  ["possessionFocus", "In-Possession Focus", [
    ["playing-around", "Playing Around", "When the press leaves a free player out wide."],
    ["playing-through", "Playing Through", "When a passing lane opens through the press."],
    ["playing-over", "Playing Over", "When there is space beyond the press."],
  ]],
];

export const goalkeeperFocusFields = groups.map(([key, label, topics]) => ({
  key, label, choices: topics.map(([, title]) => title),
}));

export const goalkeeperFocusActions = groups.flatMap(([key, , topics]) =>
  topics.map(([id, title, when]) => ({
    id: `gk-${id}`, subPhaseId: key, revision: 0, title, when,
  })));
