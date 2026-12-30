import { individualContent, individualExerciseId, selectedContent } from "./library-content.mjs";
import { sameLibraryRecord } from "../../exercise-library/library-save-protocol.mjs";
import { readStationDrawing } from "./library-diagram.mjs";

const text = value => typeof value === "string" ? value.trim() : "";
const join = (...parts) => parts.filter(Boolean).join(" ");

// Project only the approved coaching fields. Versions, private notes and
// unrelated session data never belong in a player's suggestion.
export function libraryDrill(station, skillId, drill, exercise) {
  if (!exercise || exercise.id !== individualExerciseId(station) || exercise.archivedAt || exercise.deletedAt || exercise.exerciseKind ||
      !text(exercise.title) || !Number.isInteger(exercise.minutes) ||
      exercise.minutes < 1 || exercise.minutes > 120) return null;
  const original = individualContent(station);
  const title = text(exercise.title);
  // A shared setup can have different service, timing or kit per technique.
  // Carry through only the fields staff have actually changed.
  const shared = (field, value) => value === station[field] ? drill[field] : value || "";
  const updated = {
    ...drill, sourceId: exercise.id, sourceTitle: title, sourceType: "station",
    title: title === original.title ? drill.title : title.slice(0, 180),
    area: text(exercise.pitchSize), equipment: shared("equipment", text(exercise.material)),
    minutes: exercise.minutes, transfer: shared("transfer", text(exercise.why)),
    objective: shared("objective", text(exercise.objective)),
  };
  const org = selectedContent(station, skillId, text(exercise.organization));
  const item = station.variations[skillId];
  updated.setup = join(org.general === station.setup ? item.setup ?? station.setup : org.general, org.task);
  updated.players = shared("players", org.players);
  updated.timing = exercise.minutes !== original.minutes && org.timing === station.timing ? "" : shared("timing", org.timing);
  updated.easier = shared("easier", org.easier);
  updated.harder = shared("harder", org.harder);
  updated.sourceNote = shared("sourceNote", org.note);
  if (updated.equipment !== drill.equipment) updated.lighterEquipment = updated.equipment;
  if (updated.players !== drill.players) updated.lighterPlayers = updated.players;
  const points = selectedContent(station, skillId, text(exercise.principles));
  if (points.general || points.task !== item.cues.join(" ")) {
    updated.cues = [points.general, points.task].filter(Boolean);
    updated.lighterCues = updated.cues;
  }
  // Preserve skill-specific flight paths until staff edit the shared drawing.
  const drawing = readStationDrawing(exercise);
  if (!sameLibraryRecord(drawing, station.diagram)) {
    updated.diagram = drawing || { players: [], cones: [], goals: [], paths: [] };
  }
  if (updated.diagram !== drill.diagram || updated.setup !== drill.setup) {
    updated.lighterSetup = join(updated.setup, updated.easier);
    updated.lighterPlayers = updated.players;
    updated.lighterEquipment = updated.equipment;
    updated.lighterDiagram = null;
  }
  return updated;
}
