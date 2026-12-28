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
  const updated = {
    ...drill, sourceId: exercise.id, sourceTitle: title, sourceType: "station",
    title: title === original.title ? drill.title : title.slice(0, 180),
    area: text(exercise.pitchSize), equipment: text(exercise.material),
    minutes: exercise.minutes, transfer: text(exercise.why),
    objective: exercise.objective === original.objective ? drill.objective : text(exercise.objective),
  };
  const org = selectedContent(station, skillId, text(exercise.organization));
  const item = station.variations[skillId];
  updated.setup = join(org.general, org.task);
  updated.players = org.players || "";
  updated.timing = exercise.minutes !== original.minutes && org.timing === station.timing ? "" : org.timing || "";
  updated.easier = org.easier || "";
  updated.harder = org.harder || "";
  updated.sourceNote = org.note || "";
  if (org.general !== station.setup || org.task !== item.task) {
    updated.lighterSetup = join(updated.setup, updated.easier);
    updated.lighterPlayers = updated.players;
    updated.lighterDiagram = null;
  }
  const points = selectedContent(station, skillId, text(exercise.principles));
  if (points.general || points.task !== item.cues.join(" ")) {
    updated.cues = [points.general, points.task].filter(Boolean);
    updated.lighterCues = updated.cues;
  }
  // Preserve skill-specific flight paths until staff edit the shared drawing.
  const drawing = readStationDrawing(exercise);
  if (!sameLibraryRecord(drawing, station.diagram)) {
    updated.diagram = drawing || { players: [], cones: [], goals: [], paths: [] };
    updated.lighterDiagram = null;
  }
  return updated;
}
