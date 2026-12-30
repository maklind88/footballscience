// Only the original team templates belong to Player Board. A staff copy
// gets a new ID and stays a normal Session Planner exercise, even after a rename.
export const individualTrainingFolderId = "idp-individual-technical-training";
const exerciseId = id => "idp-training-" + id;
export const individualExerciseId = station => exerciseId(station.id);

const importedIds = new Set([
  "drop-and-connect", "close-shot-line", "slide-clear-lane", "clear-beyond-line",
  "meet-wide-flight", "lift-over-screen", "falling-ball-finish", "free-kick-window",
  "corner-flight", "spot-kick-corners", "throw-into-run", "head-to-gates",
  "meet-the-toss", "gk-match-the-angle", "gk-hands-to-line", "gk-reach-wide",
  "gk-close-range", "gk-next-save", "gk-release-runner", "gk-kick-from-hands",
].map(exerciseId));

// Keep this list independent of the IDP catalogue at shell startup. Only
// these exact IDs can be created from defaults on the first shared edit.
const builtInIds = new Set([
  "middle-gate", "receive-half-turn", "first-touch-away", "play-through",
  "back-to-goal", "protect-turn", "outside-turn", "exit-touch",
  "double-pressure", "finish-across", "set-pass", "deny-return",
  "wide-delivery", "curl-zone-three", "attack-the-fullback", "balanced-at-contact",
  "thread-two-gates", "sell-the-near-lane", "high-target-redirect", "far-wing-flight",
  "lift-the-line", "receive-off-the-line", "check-and-go", "turn-back-to-the-gate",
  "carry-change-gears", "back-shoulder", "protect-the-lane", "face-and-escape",
  "beat-the-reach", "restart-the-race", "through-and-round", "close-two-exits",
  "shift-before-press", "recover-around-gate", "take-exposed-touch", "recover-level",
  "return-lane-contact", "break-pass-outlet", "side-by-side-ball", "wide-service-block",
  "clear-wide-gate", "edge-of-box-lane", "angle-and-strike", "close-range-release",
  "run-and-place", "turn-and-hit", "beat-first-cb", "wide-release",
  "bend-around-line", "near-post-flight", "head-outside-box", "gk-own-the-cross",
  "gk-roll-to-cb", "gk-drive-wide",
].map(exerciseId));

const templateIds = new Set([...importedIds, ...builtInIds]);
export const isBuiltInTemplate = exercise => builtInIds.has(exercise?.id);
export const isIndividualTemplate = exercise => templateIds.has(exercise?.id);

export function isPlannerFolder(folder) {
  return folder.id !== individualTrainingFolderId || folder.exerciseIds?.some(id => !templateIds.has(id));
}
