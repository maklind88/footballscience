export const player = (x, y, label = "") => ({ x, y, label, role: "player" });
export const coach = (x, y) => ({ x, y, label: "C", role: "coach" });
export const defender = (x, y, label = "D") => ({ x, y, label, role: "opponent" });
export const pass = (...points) => ({ type: "pass", points });
export const carry = (...points) => ({ type: "carry", points });
export const press = (...points) => ({ type: "press", points });
export const run = (...points) => ({ type: "run", points });
export const diagram = (players, cones, goals, ...paths) => ({ players, cones, goals, paths });

// A pitch layout can serve several skills. Keep the task, cue and measurement
// together and resolve only the requested variation for the Player Board.
export function practice(base, variations) {
  const skills = Object.fromEntries(Object.entries(variations).map(([id, item]) => [id, item.measure]));
  return { ...base, skills, variations };
}

export function forSkill(station, skillId) {
  const { variations, ...base } = station;
  if (!variations) return base;
  const { task, lightTask, lightMeasure, measure, ...changes } = variations[skillId];
  const drill = { ...base, ...changes };
  return {
    ...drill,
    setup: [drill.setup, task].filter(Boolean).join(" "),
    lighterSetup: [drill.lighterSetup, lightTask].filter(Boolean).join(" "),
    lightMeasure,
  };
}
