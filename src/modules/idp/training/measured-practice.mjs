import { areaLabel, parseTrainingArea, trainingArea } from "../../tactical-board/training-area.mjs";
import { sameLibraryRecord } from "../../exercise-library/library-save-protocol.mjs";
import { trainingStations } from "../idp-training-stations.mjs";
import { individualExerciseId, isIndividualExercise } from "./library-content.mjs";
import { stationDrawing } from "./library-diagram.mjs";
import { measuredLayouts } from "./measured-layouts.mjs";
import { variantDiagram, variantLayout } from "./measured-variants.mjs";

// Only the first 20 drawings need conversion. Newer stations already use metres.
const originals = new Map(trainingStations.filter(s => isIndividualExercise(s) && Object.hasOwn(measuredLayouts, s.id))
  .map(s => [individualExerciseId(s), s]));

// Convert from metres to the editor's relative coordinates once, so resizing
// the area later keeps all markers at their relative positions.
function project(diagram, layout, mirror = false) {
  const point = ([x, y]) => [100 * x / layout.x, mirror ? 100 - 100 * y / layout.y : 100 * y / layout.y];
  return {
    players: diagram.players.map((p, index) => {
      const [x, y] = point(layout.players[index]);
      return { ...p, x, y };
    }),
    cones: layout.cones.map(point), goals: layout.goals.map(point),
    paths: diagram.paths.map((path, index) => ({ ...path, points: layout.paths[index].map(point) })),
  };
}

function dimensions(label, station) {
  const explicit = parseTrainingArea(label);
  if (explicit || !station || label !== station.area) return explicit;
  return trainingArea(measuredLayouts[station.id]);
}

function sizedLabel(label, area) {
  return !area || parseTrainingArea(label) ? label : areaLabel(area) + " · " + label;
}

// Leave the original library record intact for version checks. Never replace
// a coach's frames, objects, annotations or edited coordinates.
export function measuredExercise(row) {
  const station = originals.get(row.id);
  const area = dimensions(row.pitchSize, station);
  if (!area) return row;
  const exercise = { ...row, trainingArea: area, pitchSize: sizedLabel(row.pitchSize, area) };
  if (!station) return exercise;
  const stock = stationDrawing(station);
  if (row.tacticalFrames?.length !== 1 || row.visualImage ||
      !sameLibraryRecord(row.tacticalFrames[0].elements, stock.tacticalElements) ||
      !sameLibraryRecord(row.tacticalElements, stock.tacticalElements)) return exercise;
  const diagram = project(station.diagram, measuredLayouts[station.id]);
  return { ...exercise, ...stationDrawing({ ...station, diagram }) };
}

// Suggestions label the active player by position and mirror the right flank.
// Compare the entire drawing before applying the measured default.
function matches(actual, original, mirror) {
  const y = n => mirror ? 100 - n : n;
  const point = ([x, v]) => [x, y(v)];
  return sameLibraryRecord(actual, {
    players: original.players.map((p, i) => ({ ...p, label: p.label || actual.players[i]?.label, y: y(p.y) })),
    cones: original.cones.map(point), goals: original.goals.map(point),
    paths: original.paths.map(p => ({ ...p, points: p.points.map(point) })),
  });
}

// Project for display and new personal copies only. The signed suggestion
// and its approval fingerprint must keep their original values.
export function measuredCard(card) {
  const station = originals.get(card.libraryExerciseId);
  const area = dimensions(card.area, station);
  if (!area) return card;
  const result = { ...card, trainingArea: area, area: sizedLabel(card.area, area) };
  if (!station || !Object.hasOwn(station.variations, card.skillId)) return result;
  result.goalType = /\b(?:mini|small) goal/i.test(station.equipment) ? "mini-goal" : "big-goal";
  // After a setup edit, libraryDrill can reuse the standard drawing for
  // Less pressure. Use it only when it is still an exact geometry match.
  const variants = card.variant === "lighter" ? ["lighter", "standard"] : ["standard"];
  for (const variant of variants) {
    const original = variantDiagram(station, card.skillId, variant);
    const mirror = !matches(card.diagram, original, false);
    if (mirror && !matches(card.diagram, original, true)) continue;
    const layout = variantLayout(station, card.skillId, variant, measuredLayouts[station.id]);
    result.diagram = project(card.diagram, layout, mirror);
    break;
  }
  return result;
}
