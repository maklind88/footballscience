import { individualTrainingFolderId, isBuiltInTemplate, isIndividualTemplate } from "../../exercise-library/individual-training.mjs";
import { libraryRecords } from "../../exercise-library/library-save-protocol.mjs";
import { createExerciseLibraryStateAdapter } from "../../exercise-library/exercise-library-state.mjs";
import { createSessionPlannerBlockHelpers } from "../../session-planner/session-planner-block-helpers.mjs";
import { idpPlayerBoardHelpers as board } from "../idp-player-board-helpers.mjs";
import { trainingStations } from "../idp-training-stations.mjs";
import { individualContent, individualExerciseId, individualFolderName, isIndividualExercise } from "./library-content.mjs";
import { stationDrawing } from "./library-diagram.mjs";

const builtIn = station => isBuiltInTemplate({ id: individualExerciseId(station) });

function templates(stations, now, actorId) {
  const adapter = createExerciseLibraryStateAdapter({ ...board, ...createSessionPlannerBlockHelpers(board) });
  const audit = { createdAt: now, updatedAt: now, createdBy: actorId, updatedBy: actorId };
  const exercises = stations.map(station => adapter.createExercise({
    id: individualExerciseId(station), ...audit,
    ...individualContent(station), ...stationDrawing(station),
  }));
  return { adapter, audit, exercises };
}

// The historical one-time NCC import must continue to select its original 20 IDs.
export function individualTrainingSeed({ now = new Date().toISOString(), actorId = "idp-library-import", importedOnly = false } = {}) {
  const stations = trainingStations.filter(s => isIndividualExercise(s) && (!importedOnly || !builtIn(s)));
  const { adapter, audit, exercises } = templates(stations, now, actorId);
  const folder = adapter.createFolder({
    id: individualTrainingFolderId, name: individualFolderName, visibility: "team",
    exerciseIds: exercises.map(exercise => exercise.id), ...audit,
  });
  return { exercises, folder };
}

// Only static practice definitions are shared across requests. A fresh authorized
// read always takes precedence, including a deletion marker or archived exercise.
let defaults;
function freeze(value) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

export function isDefaultTemplate(row) {
  return Boolean(row && defaults?.get(row.id) === row);
}

export function individualTrainingLibrary(value) {
  const rows = libraryRecords(value);
  if (!defaults) {
    const { exercises } = templates(trainingStations.filter(builtIn), new Date().toISOString(), "idp-default");
    defaults = new Map(exercises.map(row => [row.id, freeze(row)]));
  }
  const result = new Map(defaults);
  for (const row of rows) {
    if (!isIndividualTemplate(row)) continue;
    if (row.archivedAt || row.deletedAt || row.exerciseKind || !String(row.title || "").trim()) result.delete(row.id);
    else result.set(row.id, row);
  }
  return result;
}
