import { idpPlayerBoardHelpers } from "./idp-player-board-helpers.mjs";

const playerTypes = { player: "blue-player", opponent: "red-player", coach: "coach" };
const pathColors = { pass: "#102e64", press: "#8c3116", carry: "#04493f", run: "#08493e" };

// Board lines have two endpoints. Keep every turn editable and put the
// arrowhead on the last segment only, as in the training preview.
function pathSegments({ type, points }) {
  return points.slice(1).map(([x2, y2], i) => {
    const [x, y] = points[i];
    const end = i === points.length - 2;
    return {
      type: end ? (type === "pass" ? "pass" : "arrow") : "line",
      x, y, x2, y2, color: pathColors[type],
      lineStyle: type === "pass" ? "solid" : "dashed",
    };
  });
}

export function exerciseBoardState(diagram, goalType = "mini-goal", goalRotation = 90) {
  const elements = [
    ...diagram.paths.flatMap(pathSegments),
    ...diagram.cones.map(([x, y]) => ({ type: "cone", x, y })),
    ...diagram.goals.map(([x, y]) => ({ type: goalType, x, y, rotation: goalRotation })),
    ...diagram.players.map(({ role, label, x, y }) => ({
      type: playerTypes[role], playerNumber: label, x, y,
    })),
  ];
  return {
    tacticalPitchMode: "full-wide",
    tacticalElements: elements.map(idpPlayerBoardHelpers.cloneTacticalElement),
  };
}
