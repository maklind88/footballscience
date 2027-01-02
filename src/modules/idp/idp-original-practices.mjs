import { gameModelTechnicalSkills } from "../game-model/technical-skills.mjs";
import { idpTrainingExercises } from "./idp-training-exercises.mjs";
import { measuredCard } from "./training/measured-practice.mjs";
import { originalPracticeNote } from "./idp-practice-notes.mjs";

let originals;
const key = text => text.replace(/\s+/g, " ").trim();

// Older saves folded the four lines into one. Only recover boundaries on an
// exact full-note match. Never infer content from a title, skill or drawing.
export function findOriginalPractice(note) {
  if (!originals) {
    originals = new Map();
    for (const skill of gameModelTechnicalSkills) {
      for (const card of idpTrainingExercises({ skillId: skill.id })) {
        const { objective, minutes, area, players, equipment, setup, timing } = measuredCard(card);
        const fields = { objective, minutes, area, players, equipment, setup, timing };
        const id = key(originalPracticeNote(fields));
        originals.set(id, originals.has(id) ? null : fields);
      }
    }
  }
  return originals.get(key(note));
}
