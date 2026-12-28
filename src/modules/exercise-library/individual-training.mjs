// Only the original team templates belong to Player Board. A staff copy
// gets a new ID and stays a normal Session Planner exercise, even after a rename.
export const individualTrainingFolderId = "idp-individual-technical-training";
const exerciseId = id => "idp-training-" + id;
export const individualExerciseId = station => exerciseId(station.id);

const templateIds = new Set([
  "drop-and-connect", "close-shot-line", "slide-clear-lane", "clear-beyond-line",
  "meet-wide-flight", "lift-over-screen", "falling-ball-finish", "free-kick-window",
  "corner-flight", "spot-kick-corners", "throw-into-run", "head-to-gates",
  "meet-the-toss", "gk-match-the-angle", "gk-hands-to-line", "gk-reach-wide",
  "gk-close-range", "gk-next-save", "gk-release-runner", "gk-kick-from-hands",
].map(exerciseId));

export const isIndividualTemplate = exercise => templateIds.has(exercise?.id);

export function isPlannerFolder(folder) {
  return folder.id !== individualTrainingFolderId || folder.exerciseIds?.some(id => !templateIds.has(id));
}
