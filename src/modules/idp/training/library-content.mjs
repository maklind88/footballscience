import { gameModelTechnicalSkills } from "../../game-model/technical-skills.mjs";
import { individualExerciseId, isIndividualTemplate } from "../../exercise-library/individual-training.mjs";

export const individualFolderName = "Individual Technical Training";
export { individualExerciseId };
export const isIndividualExercise = station => isIndividualTemplate({ id: individualExerciseId(station) });

const titles = new Map(gameModelTechnicalSkills.map(skill => [skill.id, skill.title]));
const line = (label, value) => label + " · " + value;

// Native free-text fields stay useful in a printed session. A line per skill
// lets the Player Board show the selected technique without the other tasks.
export function individualContent(station) {
  const entries = Object.entries(station.variations);
  const names = entries.map(([id]) => titles.get(id));
  return {
    title: station.title, minutes: station.minutes, focus: names.join(", "),
    tags: [individualFolderName, ...names],
    pitchSize: station.area, material: station.equipment,
    objective: station.objective, why: station.transfer,
    organization: [
      line("Players", station.players), station.setup, line("Timing", station.timing),
      ...entries.map(([id, item]) => line(titles.get(id), item.task)),
      line("Start simpler", station.easier), line("Progression", station.harder),
      line("Note", station.sourceNote),
    ].join("\n"),
    principles: entries.map(([id, item]) => line(titles.get(id), item.cues.join(" "))).join("\n"),
  };
}

// A coach can also rewrite a whole field as plain text. Keep all unlabelled
// lines and never interpret them as IDs, skill links or executable markup.
export function selectedContent(station, skillId, value) {
  const selected = titles.get(skillId);
  const labels = new Set(["Players", "Timing", "Start simpler", "Progression", "Note",
    ...Object.keys(station.variations).map(id => titles.get(id))]);
  const fields = new Map();
  for (const row of value.split(/\r?\n/)) {
    const at = row.indexOf(" · ");
    const name = row.slice(0, at).trim();
    const known = at > 0 && labels.has(name);
    const key = known ? name : "";
    const part = (known ? row.slice(at + 3) : row).trim();
    if (part) fields.set(key, [fields.get(key), part].filter(Boolean).join(" "));
  }
  return {
    general: fields.get("") || "", task: fields.get(selected) || "",
    players: fields.get("Players"), timing: fields.get("Timing"),
    easier: fields.get("Start simpler"), harder: fields.get("Progression"), note: fields.get("Note"),
  };
}
