import { forSkill } from "./station.mjs";
import { pairDrawing } from "./pair-practice.mjs";

// Match the unmirrored source used by the Player Board before applying any
// metric positions. Never use this to replace a coach's own drawing.
export function variantDiagram(station, skillId, variant) {
  if (!station?.skills || !Object.hasOwn(station.skills, skillId)) return;
  const { diagram, lighterDiagram } = forSkill(station, skillId);
  if (variant !== "lighter") return pairDrawing(station.id, diagram);
  if (lighterDiagram) return lighterDiagram;
  return { ...diagram, paths: diagram.paths.filter(path => path.type !== "press") };
}

function clearance(layout, skillId) {
  const cones = layout.cones.map(([x, y]) => [x - 6, y]); // Lane starts 8 m beyond contact.
  const finish = [[3, 6], [14, 6]];
  if (skillId === "volley-clearance") {
    return { ...layout, players: [[2.5, 6]], cones, paths: [finish] };
  }
  return { ...layout, players: [layout.players[0], [2, 6]], cones,
    paths: [layout.paths[0], [[2.3, 6], [3, 6]], finish] };
}

function freeKick(layout, skillId, light) {
  const curled = skillId === "curled-free-kick";
  if (curled && !light) return layout;
  const [approach, flight] = layout.paths;
  const driven = skillId === "driven-free-kick";
  const shot = curled ? flight : [flight[0], driven ? [25, 12.16] : flight.at(-1)];
  // Aim around the near side of the wall or drive into the far corner.
  const wall = driven
    ? [5.8, 6.4, 7].map(y => [5 + Math.sqrt(9.15 ** 2 - (y - 7) ** 2), y])
    : layout.cones;
  return { ...layout,
    players: light ? [[2.5, 5.5]] : layout.players,
    cones: light ? [wall[1]] : wall,
    paths: [light ? [[3, 5.8], approach[1]] : approach, shot],
  };
}

function corner(layout, skillId, light) {
  const driven = skillId === "driven-delivery";
  const out = skillId === "outswinging-delivery";
  if (!light && !driven && !out) return layout;
  const start = light ? [20, 8] : layout.paths[0][0];
  const target = driven ? [13.5, 30] : out ? [9, 32.5] : [14.5, 32.5];
  const [x, y] = target;
  const flight = driven ? [start, [16, light ? 21.5 : 17.5], target]
    : out ? [start, [19, light ? 14 : 9], [17, 20], [13.5, 27], target]
    : [start, [16, 13], [13.5, 19], [13, 26], target];
  return { ...layout,
    players: light ? [[18.5, 7.3], target] : layout.players,
    cones: [layout.cones[0], [x - 1.5, y - 1.5], [x + 1.5, y - 1.5],
      [x - 1.5, y + 1.5], [x + 1.5, y + 1.5]],
    paths: light ? [flight] : [flight, [layout.paths[1][0], target]],
  };
}

function throwIn(layout, skillId, light) {
  if (skillId === "short-throw-in" && !light) return layout;
  const long = skillId === "long-throw-in";
  const target = long ? (light ? [13, 6] : [17, 9]) : skillId === "directed-throw-in" ? [9, 2.4] : [9, 3];
  const paths = [[layout.players[0], target]];
  if (!light) paths.push([long ? [7.5, 7.1] : [7.25, 6.5], target]);
  if (skillId === "throw-in-to-feet") paths.push([[8.6, 3.2], [4.8, 0.5]]);
  return { ...layout,
    players: light ? [layout.players[0], target] : layout.players,
    cones: light && long ? [...layout.cones.slice(0, 4), [13, 5], [13, 7]] : layout.cones,
    paths,
  };
}

function keeperReach(layout, skillId, light) {
  if (!light && skillId === "extension-dive") return layout;
  const tip = skillId === "tipping";
  const across = skillId === "collapse-dive" ? (light ? 0.5 : 0.9) : light ? 1 : tip ? 3 : 2;
  const contact = [tip ? 11.2 : 10.8, 5 - across];
  const flight = [layout.paths[0][0], contact];
  if (tip || skillId === "parrying") flight.push(tip ? [12, 0.3] : [11.5, 0.9]);
  return { ...layout, paths: [flight, [[11, 4.8], contact]] };
}

function keeperRelease(layout, skillId) {
  if (skillId === "side-volley" || skillId === "drop-kick") {
    // Half the original 30 m flight while retaining the 8 m square.
    return { ...layout, players: [layout.players[0], [27.5, 18]],
      cones: [layout.cones[0], [18.4, 8.2], [26.4, 8.2], [18.4, 16.2], [26.4, 16.2]],
      paths: [layout.paths[0], [layout.cones[0], [22.4, 12.2]]] };
  }
  // Use the six markers for one 5 m lane, with a gate 10 m from the keeper.
  return { ...layout, players: [layout.players[0], [7, 6]],
    cones: [[7, 3.5], [7, 8.5], [13, 3.5], [13, 8.5], [16, 3.5], [16, 8.5]],
    paths: [[[7.5, 6], [13, 6]], [[5.4, 11.7], [13, 6]]] };
}

function lighterLayout(id, skillId, layout) {
  const { players, paths } = layout;
  switch (id) {
    case "drop-and-connect":
      return { ...layout, players: [[3, 4], players[1]], paths: [[[3.3, 4], [4.6, 4]], ...paths.slice(1)] };
    case "close-shot-line":
      return { ...layout, players: [[2, 2.5], players[1]], paths: [[[2.4, 2.6], [8, 3.4]], [[8.8, 3.8], [8, 3.4]]] };
    case "slide-clear-lane":
      return { ...layout, players: [players[0], [8.5, 6]],
        paths: [[[1.5, 5], [9, 5]], [[8.6, 5.8], [9, 5]], [[9, 5], [10, 1.5]]] };
    case "clear-beyond-line":
      return clearance(layout, skillId);
    case "meet-wide-flight":
      return { ...layout, players: players.slice(0, 2),
        paths: skillId === "aerial-clearance" ? [paths[0], paths[1], paths[3]] : paths.slice(0, 2) };
    case "falling-ball-finish":
      return { ...layout, players: [[6, 2], [5.4, 7.5]], cones: [[5, 6], [5, 8], [7, 6], [7, 8]],
        paths: [[[6, 2.5], [6, 7]], [[5.5, 7.4], [6, 7]], [[6, 7], [14, 7]]] };
    case "spot-kick-corners":
      return { ...layout, players: [[2.5, 3.5]], cones: [[3, 4.3]],
        paths: [[[3, 3.8], [5, 5]], ...paths.slice(1)] };
    case "head-to-gates":
      return { ...layout, players: [players[0], [6.5, 4]], cones: [[5, 2.5], [6, 2.5], [5, 5.5], [6, 5.5]],
        paths: [[[6.1, 4.2], [2.3, 4.2]], [[2.3, 3.8], [6.1, 3.8]]] };
    case "gk-match-the-angle":
      // The coach moves the ball between service points without shooting.
      return { ...layout, paths: [paths[0], paths[1], [[1.5, 2.4], [1.5, 6.6]]] };
    case "gk-hands-to-line":
      return { ...layout, players: [players[0], [3.5, 2.5]],
        paths: [[[3.8, 2.4], [6.8, 2.4]], [[7.3, 2.5], [6.8, 2.5]], [[6.8, 2.7], [3.8, 2.7]]] };
    case "gk-close-range":
      return { ...layout, players: [[7, 4], players[1]],
        paths: [[[7, 4.1], [6.6, 4.5]], [[1.5, 4], [6.6, skillId === "low-block-save" ? 4 : 4.5]]] };
    case "gk-next-save":
      // Keep the two original ball segments in line for a single soft roll.
      return { ...layout, players: [[8.6, 2.3], players[1]], paths: [[[1.4, 4], [4.8, 4.05]], paths[1], [[4.8, 4.05], [8.2, 4.1]]] };
    case "gk-release-runner":
    case "gk-kick-from-hands":
      return keeperRelease(layout, skillId);
    default:
      return layout;
  }
}

export function variantLayout(station, skillId, variant, layout) {
  if (!layout) return;
  const light = variant === "lighter";
  if (station.id === "free-kick-window") return freeKick(layout, skillId, light);
  if (station.id === "corner-flight") return pairDrawing(station.id, corner(layout, skillId, light));
  if (station.id === "throw-into-run") return throwIn(layout, skillId, light);
  if (station.id === "gk-reach-wide") return keeperReach(layout, skillId, light);
  if (light) return lighterLayout(station.id, skillId, layout);
  if (skillId === "sliding-block") {
    return { ...layout, players: [layout.players[0], [8.5, 9]],
      paths: [layout.paths[0], [[8.7, 8.5], [9.5, 5], [10, 2.5]], [[9.5, 5], [7.5, 3.5]]] };
  }
  if (station.id === "meet-wide-flight") {
    const paths = skillId === "winning-position-in-aerial-duels" ? layout.paths.slice(0, 3) : layout.paths;
    return pairDrawing(station.id, { ...layout, paths });
  }
  if (skillId === "low-block-save") return { ...layout, paths: [layout.paths[0], [[1.5, 4], [7, 4]]] };
  return layout;
}
