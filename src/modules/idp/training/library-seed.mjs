import { individualTrainingFolderId } from "../../exercise-library/individual-training.mjs";
import { createExerciseLibraryStateAdapter } from "../../exercise-library/exercise-library-state.mjs";
import { createSessionPlannerBlockHelpers } from "../../session-planner/session-planner-block-helpers.mjs";
import { idpPlayerBoardHelpers as board } from "../idp-player-board-helpers.mjs";
import { trainingStations } from "../idp-training-stations.mjs";
import { individualContent, individualExerciseId, individualFolderName, isIndividualExercise } from "./library-content.mjs";
import { stationDrawing } from "./library-diagram.mjs";

// One-time team import. Never populate a browser's storage on startup or
// rebuild library records after a coach edits, moves or archives them.
export function individualTrainingSeed({ now = new Date().toISOString(), actorId = "idp-library-import" } = {}) {
  const adapter = createExerciseLibraryStateAdapter({ ...board, ...createSessionPlannerBlockHelpers(board) });
  const audit = { createdAt: now, updatedAt: now, createdBy: actorId, updatedBy: actorId };
  const exercises = trainingStations.filter(isIndividualExercise).map(station => adapter.createExercise({
    id: individualExerciseId(station), ...audit,
    ...individualContent(station), ...stationDrawing(station),
  }));
  const folder = adapter.createFolder({
    id: individualTrainingFolderId, name: individualFolderName, visibility: "team",
    exerciseIds: exercises.map(exercise => exercise.id), ...audit,
  });
  return { exercises, folder };
}
