import { forSkill } from "./station.mjs";
import { sameLibraryRecord } from "../../exercise-library/library-save-protocol.mjs";

// Keep the two-person version consistent across the station drawing and
// its measured layout. The third marker is the passive opponent or keeper.
export function pairDrawing(id, drawing) {
  if (drawing.players.length !== 3 || !["corner-flight", "meet-wide-flight"].includes(id)) return drawing;
  return {
    ...drawing, players: drawing.players.slice(0, 2),
    paths: id === "meet-wide-flight" ? drawing.paths.filter((_, i) => i !== 2) : drawing.paths,
  };
}

// The original shared records remain editable. Adapt only known defaults
// in suggestions, never a coach's replacement instructions or drawing.
export function pairPractice(station, skillId, drill) {
  const { id } = station;
  if (!["corner-flight", "meet-wide-flight", "throw-into-run"].includes(id)) return drill;
  const stock = forSkill(station, skillId);
  const next = { ...drill };
  if (drill.harder === stock.harder) next.harder = {
    "corner-flight": "Narrow the target to 2 m. Vary the speed of the 9’s run.",
    "meet-wide-flight": "Alternate the side of the toss. Keep the landing area clear.",
    "throw-into-run": "The receiver changes speed just before release. Lead her next stride.",
  }[id];
  if (id === "throw-into-run" || drill.players !== stock.players ||
      !sameLibraryRecord(drill.diagram, stock.diagram)) return next;
  next.diagram = pairDrawing(id, drill.diagram);
  if (id === "corner-flight") {
    next.players = "1 taker + 1 runner";
    if (drill.objective === stock.objective) next.objective = "Clear the mannequin and meet the run of the 9.";
    if (skillId === "inswinging-delivery") next.mistake = "The ball stays on the goal line. Start wider and bend it back.";
    if (skillId === "outswinging-delivery") next.mistake = "A straight swing sends it goalwards. Brush across the outside panel.";
    if (skillId === "driven-delivery") {
      if (drill.title === stock.title) next.title = "Drive the Corner beyond the Near Screen";
      next.skills = { ...drill.skills, [skillId]: "Count driven balls over the mannequin that reach the target before bouncing." };
    }
    if (skillId === "outswinging-delivery" && drill.setup === stock.setup) {
      next.setup = drill.setup.replace("away from the GK", "away from goal");
    }
    return next;
  }
  next.players = "Defender and coach";
  const duel = skillId === "winning-position-in-aerial-duels";
  if (drill.setup === stock.setup) {
    const task = duel ? "Get both feet under the drop. Jump straight up and catch above your forehead. Land on balance."
      : station.variations[skillId].task;
    next.setup = "Mark the take-off area and a 3 m gate out wide. C tosses underarm from the side. D steps into the flight. " + task;
  }
  if (duel) {
    if (sameLibraryRecord(drill.cues, stock.cues)) next.cues = ["Step under the drop.", "Set both feet.", "Jump straight up."];
    next.mistake = "Drifting sideways on take-off. Move the last step under the ball.";
    next.skills = { ...drill.skills, [skillId]: "Count vertical take-offs with a balanced landing inside the marked area." };
    if (drill.objective === stock.objective) next.objective = "Set a stable base before take-off.";
  }
  return next;
}
