import { individualContent, individualExerciseId, isIndividualExercise } from "./library-content.mjs";
import { trainingStations } from "../idp-training-stations.mjs";

// The original records store the skill name and instruction on one line.
// Keep the labels out of editable text so a cue stays with the right skill.
// Preserve free-text library rewrites as free text.
export function templateFields(row) {
  const station = trainingStations.find(s => isIndividualExercise(s) && individualExerciseId(s) === row.id);
  const original = station && individualContent(station);
  const lines = key => String(row[key] || "").split(/\r?\n/);
  const simple = { values: { organization: row.organization, principles: row.principles },
    skills: [], combine: values => values };
  if (!original) return simple;
  const skills = original.principles.split("\n").map((line, i) => ({
    title: line.split(" · ")[0], task: "task-" + i, cue: "cue-" + i,
  }));
  const labels = ["Players", "", "Timing", ...skills.map(s => s.title), "Start simpler", "Progression", "Note"];
  const keys = ["players", "organization", "timing", ...skills.map(s => s.task), "simpler", "progression", "note"];
  const setup = lines("organization");
  const cues = lines("principles");
  const prefix = label => label ? label + " · " : "";
  if (setup.length !== labels.length || cues.length !== skills.length ||
      labels.some((label, i) => !setup[i].startsWith(prefix(label))) ||
      skills.some((skill, i) => !cues[i].startsWith(prefix(skill.title)))) return simple;
  const values = Object.fromEntries(keys.map((key, i) => [key, setup[i].slice(prefix(labels[i]).length)]));
  for (const [i, skill] of skills.entries()) values[skill.cue] = cues[i].slice(prefix(skill.title).length);
  function combine(fields) {
    const oneLine = name => fields[name].trim().replace(/\r?\n/g, " ");
    return {
      ...fields,
      organization: keys.map((name, i) => prefix(labels[i]) + oneLine(name)).join("\n"),
      principles: skills.map(skill => prefix(skill.title) + oneLine(skill.cue)).join("\n"),
    };
  }
  return { values, skills, combine };
}
