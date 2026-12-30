import assert from "node:assert/strict";
import test from "node:test";
import { trainingStations } from "../src/modules/idp/idp-training-stations.mjs";
import { individualContent, isIndividualExercise } from "../src/modules/idp/training/library-content.mjs";
import { measuredLayouts as layouts } from "../src/modules/idp/training/measured-layouts.mjs";

const stations = trainingStations.filter(s => isIndividualExercise(s) && s.sourceType === "proposal");
const middle = ([x, y], [a, b]) => [(x + a) / 2, (y + b) / 2];
const distance = ([x, y], [a, b]) => Math.hypot(x - a, y - b);
const check = (actual, metres) => assert.ok(Math.abs(actual - metres) < 1e-8, `Expected ${metres} m, got ${actual} m`);

function checkSquare(points, size) {
  const centre = middle(points[0], points[3]);
  for (const [x, y] of points) {
    check(Math.abs(x - centre[0]), size / 2);
    check(Math.abs(y - centre[1]), size / 2);
  }
  return centre;
}

test("All 20 layouts match the practice area and original diagram point counts", () => {
  assert.equal(stations.length, 20);
  assert.deepEqual(Object.keys(layouts).sort(), stations.map(s => s.id).sort());
  for (const station of stations) {
    const { id, diagram } = station;
    const { x, y, players, cones, goals, paths } = layouts[id];
    const dimensions = individualContent(station).pitchSize.match(/^(\d+) × (\d+) m/);
    const expected = dimensions ? dimensions.slice(1).map(Number)
      : { "corner-flight": [20, 40], "spot-kick-corners": [16, 10] }[id];
    assert.deepEqual([x, y], expected, id);
    for (const key of ["players", "cones", "goals", "paths"]) {
      assert.equal(layouts[id][key].length, diagram[key].length, id + " " + key);
    }
    assert.deepEqual(paths.map(path => path.length), diagram.paths.map(path => path.points.length), id);
    for (const point of [...players, ...cones, ...goals, ...paths.flat()]) {
      assert.equal(point.length, 2, id);
      assert.ok(point.every(Number.isFinite), id);
      assert.ok(point[0] >= 0 && point[0] <= x && point[1] >= 0 && point[1] <= y, id + " " + point);
    }
    for (const path of paths) {
      for (let i = 1; i < path.length; i++) assert.ok(distance(path[i - 1], path[i]) > 0, id);
    }
  }
});

test("Receiving, defensive and heading stations match the marked distances", () => {
  const first = layouts["drop-and-connect"];
  check(distance(...first.players), 4);
  assert.deepEqual(checkSquare(first.cones, 3), first.players[1]);
  const block = layouts["close-shot-line"];
  check(distance(...block.players), 8);
  check(distance(block.players[1], block.goals[0]), 3);
  const slide = layouts["slide-clear-lane"];
  check(distance(...slide.cones), 3);
  check(distance(slide.players[0], middle(...slide.cones)), 12);
  const clear = layouts["clear-beyond-line"];
  const lane = checkSquare(clear.cones, 6);
  check(distance(clear.paths[2][0], middle(clear.cones[0], clear.cones[1])), 14);
  assert.deepEqual(clear.paths[2][1], lane);
  const wide = layouts["meet-wide-flight"];
  assert.deepEqual(wide.paths[0][1], middle(wide.cones[0], wide.cones[1]));
  assert.ok(wide.paths[2][1][1] > wide.cones[1][1]);
  const gates = layouts["head-to-gates"];
  for (const [a, b] of [gates.cones.slice(0, 2), gates.cones.slice(2)]) {
    check(distance(a, b), 2);
    check(middle(a, b)[0] - gates.players[0][0], 5);
  }
  const toss = layouts["meet-the-toss"];
  const jump = middle(toss.cones[0], toss.cones[3]);
  check(distance(toss.players[0], jump), 2);
  check(distance(jump, toss.players[1]), 4);
});

test("The shot, wall, corner, penalty and throw-in targets use their real distances", () => {
  const chip = layouts["lift-over-screen"];
  const net = middle(chip.cones[0], chip.cones[1]);
  check(distance(net, chip.goals[0]), 6);
  assert.deepEqual(checkSquare(chip.cones.slice(2), 3), chip.paths[2][1]);
  const strike = distance(chip.paths[2][0], net);
  assert.ok(strike >= 3 && strike <= 4);
  const volley = layouts["falling-ball-finish"];
  const target = checkSquare(volley.cones, 2);
  check(distance(target, volley.goals[0]), 10);
  check(distance(target, volley.players[0]), 5);
  const kick = layouts["free-kick-window"];
  const ball = kick.paths[1][0];
  check(kick.goals[0][0] - ball[0], 20);
  check(Math.min(...kick.cones.map(point => distance(ball, point))), 9.15);
  const corner = layouts["corner-flight"];
  const six = checkSquare(corner.cones.slice(1), 3);
  assert.deepEqual(six, corner.paths[0].at(-1));
  assert.deepEqual(six, corner.paths[1].at(-1));
  check(corner.goals[0][1] + 7.32 / 2, 36.16);
  check(corner.goals[0][0] - six[0], 5.5);
  check(corner.goals[0][0] - corner.players[1][0], 16.5);
  assert.ok(distance(corner.paths[0][0], [corner.x, 0]) <= 1);
  const penalty = layouts["spot-kick-corners"];
  for (const shot of penalty.paths.slice(1)) check(distance(shot[0], penalty.goals[0]), 11);
  for (const { paths, goals } of [kick, penalty]) {
    for (const shot of paths.slice(1)) {
      const insidePost = 7.32 / 2 - Math.abs(shot.at(-1)[1] - goals[0][1]);
      assert.ok(insidePost > 0 && insidePost < 1);
    }
  }
  const restart = layouts["throw-into-run"];
  assert.equal(restart.players[0][1], 0);
  for (const [i, length] of [[2, 5], [4, 15]]) {
    const gate = restart.cones.slice(i, i + 2);
    check(distance(...gate), 2);
    check(distance(restart.players[0], middle(...gate)), length);
  }
});

test("Keeper service, goals, receiving gates and landing zone match the exercise instructions", () => {
  const angle = layouts["gk-match-the-angle"];
  check(distance(angle.cones[0], angle.cones[2]), 6);
  check(distance(angle.cones[0], angle.cones[3]), 8);
  check(distance(angle.cones[2], angle.cones[4]), 8);
  const hands = layouts["gk-hands-to-line"];
  check(distance(...hands.players), 7);
  check(distance(...hands.cones), 3);
  assert.deepEqual(hands.players[0], middle(...hands.cones));
  const reach = layouts["gk-reach-wide"];
  check(distance(...reach.players), 10);
  for (const [, y] of reach.cones) assert.ok(Math.abs(y - reach.goals[0][1]) > 7.32 / 2);
  const close = layouts["gk-close-range"];
  check(distance(close.cones[0], close.cones[1]), 4);
  check(distance(close.cones[0], close.cones[2]), 2);
  check(distance(close.players[1], middle(close.cones[2], close.cones[3])), 6);
  const second = layouts["gk-next-save"];
  check(distance(...second.cones), 5);
  check(distance(...second.players), 8);
  const runner = layouts["gk-release-runner"];
  for (const [i, start, post] of [[2, 0, 2], [4, 1, 5]]) {
    const gate = runner.cones.slice(i, i + 2);
    check(distance(...gate), 5);
    check(distance(runner.players[0], middle(...gate)), 18);
    check(distance(runner.cones[start], runner.cones[post]), 6);
  }
  const punt = layouts["gk-kick-from-hands"];
  const landing = checkSquare(punt.cones.slice(1), 8);
  check(distance(punt.cones[0], landing), 30);
  assert.deepEqual(punt.paths[1], [punt.cones[0], landing]);
});
