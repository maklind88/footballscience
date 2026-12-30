import { idpPlayerBoardHelpers as board } from "../idp-player-board-helpers.mjs";
import { tacticalStrokeKind, tacticalStrokePreset } from "../../session-planner/session-planner-tactical-strokes.mjs";

const markers = { player: "blue-player", opponent: "red-player", coach: "coach" };
const colors = { pass: "#102e64", press: "#8c3116", carry: "#04493f", run: "#08493e" };

// A board line has two endpoints. Keep each leg editable and put a single
// arrowhead on the final leg, including the flight around a wall.
function strokes({ type, points }) {
  return points.slice(1).map(([x2, y2], index) => {
    const [x, y] = points[index];
    const geometry = { x, y, x2, y2, color: colors[type], lineStyle: type === "pass" ? "solid" : "dashed" };
    if (index < points.length - 2) return { ...geometry, type: "line", label: "Path segment" };
    if (type === "carry") return { ...geometry, ...tacticalStrokePreset("dribble") };
    if (type === "pass") return { ...geometry, type: "pass" };
    return {
      ...geometry, type: "run", label: type === "press" ? "Press" : "",
      controlX: (x + x2) / 2, controlY: (y + y2) / 2,
    };
  });
}

export function stationDrawing(station) {
  const { players, cones, goals, paths } = station.diagram;
  const id = "idp-" + station.id;
  const small = /\b(?:mini|small) goal/i.test(station.equipment);
  const elements = [
    ...players.map(({ role, x, y, label }) => ({
      type: markers[role], x, y, playerNumber: role === "coach" ? null : label,
    })),
    ...cones.map(([x, y], index) => ({
      type: station.id === "free-kick-window" || (station.id === "corner-flight" && index === 0)
        ? "mannequin" : "cone", x, y,
    })),
    ...goals.map(([x, y]) => ({
      type: small ? "mini-goal" : "big-goal", x, y, rotation: station.goalRotation ?? (x > 50 ? 90 : 270),
    })),
    ...paths.flatMap(strokes),
  ].map((element, i) => board.cloneTacticalElement({ ...element, id: id + "-" + i }));
  return {
    tacticalPitchMode: "full-wide",
    tacticalActiveFrameId: id,
    tacticalFrames: [{ id, label: "Frame 1", elements }],
    tacticalElements: elements.map(board.cloneTacticalElement),
  };
}

// Match the planner's frame controller. Only an active single-frame board can
// safely take its content from the legacy mirror after a local save.
function currentElements(exercise) {
  const frames = Array.isArray(exercise.tacticalFrames) ? exercise.tacticalFrames : [];
  const active = frames.find(frame => frame && frame.id === exercise.tacticalActiveFrameId);
  const mirror = exercise.tacticalElements;
  if (!frames.length || (frames.length === 1 && active && Array.isArray(mirror))) return mirror;
  return (active || frames[0])?.elements;
}

function pathType(element) {
  if (element.type === "run") return element.label === "Press" ? "press" : "run";
  if (element.type === "arrow") return tacticalStrokeKind(element) === "dribble" ? "carry" : "pass";
  if (element.type === "pass" || element.type === "curve") return "pass";
  return "";
}

const coordinate = n => Number.isFinite(n) && n >= 0 && n <= 100;

function pathPoints(element) {
  const { x, y, x2, y2 } = element;
  const points = [[x, y]];
  if (element.type === "curve" || element.type === "run") {
    const control = board.getTacticalCurveControlPoint(element);
    // Player Board uses polylines. Sample only when a coach bends the line.
    if (control.x !== (x + x2) / 2 || control.y !== (y + y2) / 2) {
      for (let t = 1 / 8; t < 1; t += 1 / 8) {
        const at = (a, c, b) => (1 - t) ** 2 * a + 2 * (1 - t) * t * c + t ** 2 * b;
        points.push([at(x, control.x, x2), at(y, control.y, y2)]);
      }
    }
  }
  points.push([x2, y2]);
  return points;
}

function readPath(elements, index, type) {
  const points = pathPoints(elements[index]);
  // Never join independently moved or disconnected line segments.
  for (let i = index - 1; i >= 0; i--) {
    const line = elements[i];
    if (line?.type !== "line" || line.label !== "Path segment" ||
        line.x2 !== points[0][0] || line.y2 !== points[0][1] ||
        !coordinate(line.x) || !coordinate(line.y)) break;
    points.unshift([line.x, line.y]);
  }
  return { type, points };
}

export function readStationDrawing(exercise) {
  const elements = exercise && currentElements(exercise);
  if (!Array.isArray(elements)) return null;
  const diagram = { players: [], cones: [], goals: [], paths: [] };
  elements.forEach((element, index) => {
    if (!element || !coordinate(element.x) || !coordinate(element.y)) return;
    const { type, x, y } = element;
    if (type === "coach" || board.isTacticalPlayerType(type)) {
      const role = type === "coach" ? "coach" : type === "red-player" ? "opponent" : "player";
      const badge = board.normalizeTacticalPlayerBadge(element.playerNumber);
      const label = role === "coach" ? "C" : badge || (role === "opponent" ? "D" : "");
      diagram.players.push({ x, y, label, role });
    } else if (board.isTacticalGoalType(type)) {
      diagram.goals.push([x, y]);
    } else if (["cone", "mannequin", "pole"].includes(type)) {
      diagram.cones.push([x, y]);
    } else {
      const kind = pathType(element);
      if (kind && coordinate(element.x2) && coordinate(element.y2)) diagram.paths.push(readPath(elements, index, kind));
    }
  });
  return Object.values(diagram).some(items => items.length) ? diagram : null;
}
