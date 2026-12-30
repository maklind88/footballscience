import test from "node:test";
import assert from "node:assert/strict";
import { idpTrainingExercises } from "../src/modules/idp/idp-training-exercises.mjs";
import { trainingStations } from "../src/modules/idp/idp-training-stations.mjs";
import { individualExerciseId, isIndividualExercise } from "../src/modules/idp/training/library-content.mjs";
import { individualTrainingSeed } from "../src/modules/idp/training/library-seed.mjs";
import { measuredCard, measuredExercise } from "../src/modules/idp/training/measured-practice.mjs";
import { measuredLayouts } from "../src/modules/idp/training/measured-layouts.mjs";
import { parseTrainingArea } from "../src/modules/tactical-board/training-area.mjs";

const library = new Map(individualTrainingSeed().exercises.map(e => [e.id, e]));
const stations = trainingStations.filter(s => isIndividualExercise(s) && s.sourceType === "proposal");
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, a + " ≠ " + b);

test("Area accepts metric pairs with qualifications, never a single service distance", () => {
  for (const label of ["8 × 5 m", "8x5", " 8m X 5 m on grass", "8 x 5 metres"]) {
    assert.deepEqual(parseTrainingArea(label), { x: 8, y: 5 });
  }
  assert.deepEqual(parseTrainingArea("8,5 × 5.5 m"), { x: 8.5, y: 5.5 });
  for (const label of ["7 m to goal", "0 × 10 m", "10 × 180 m", "Box", "8x5yards", "8 × 5 ft", null]) {
    assert.equal(parseTrainingArea(label), undefined);
  }
});

test("20 templates have measured positions without changing journal originals or IDs", () => {
  assert.equal(stations.length, 20);
  for (const station of stations) {
    const row = library.get(individualExerciseId(station));
    const before = structuredClone(row);
    const board = measuredExercise(row);
    const { x, y, players, cones, goals } = measuredLayouts[station.id];
    assert.deepEqual(board.trainingArea, { x, y });
    assert.deepEqual(parseTrainingArea(board.pitchSize), { x, y });
    assert.deepEqual(board.tacticalFrames[0].elements, board.tacticalElements);
    assert.deepEqual(board.tacticalElements.map(e => e.id), row.tacticalElements.map(e => e.id));
    [...players, ...cones, ...goals].forEach(([a,b], i) => {
      close(board.tacticalElements[i].x * x / 100, a);
      close(board.tacticalElements[i].y * y / 100, b);
    });
    assert.deepEqual(row, before);
    assert.deepEqual(measuredExercise(board), board);
  }
});

test("Standard and lighter suggestions keep every skill's path, mirror and approval data", () => {
  let count = 0;
  for (const station of stations) for (const skillId of Object.keys(station.skills)) {
    const cards = position => idpTrainingExercises({ library, skillId, position })
      .filter(c => c.libraryExerciseId === individualExerciseId(station));
    const left = cards("LB");
    const right = cards("RB");
    assert.equal(left.length, 2);
    left.forEach((card, index) => {
      const original = structuredClone(card);
      const c = measuredCard(card);
      const d = c.diagram;
      const other = measuredCard(right[index]).diagram;
      assert.notEqual(d, card.diagram, card.id);
      assert.deepEqual(card, original);
      assert.deepEqual(c.trainingArea, measuredExercise(library.get(card.libraryExerciseId)).trainingArea);
      const shape = v => [v.players.length, v.goals.length, v.cones.length, v.paths.map(p => [p.type, p.points.length])];
      assert.deepEqual(shape(d), shape(card.diagram), card.id);
      const points = v => [...v.players.map(p => [p.x,p.y]), ...v.goals, ...v.cones, ...v.paths.flatMap(p => p.points)];
      const mirror = points(other);
      points(d).forEach(([x,y], i) => {
        assert.ok(x >= 0 && x <= 100 && y >= 0 && y <= 100, card.id);
        close(mirror[i][0], x);
        close(mirror[i][1], 100 - y);
      });
      count++;
    });
  }
  assert.equal(count, 96);
});

test("All 54 metric practices resolve only their exact IDP templates, never team drills", () => {
  const queried = new Set();
  let count = 0;
  for (const station of trainingStations.filter(s => s.sourceType === "individual")) {
    for (const skillId of Object.keys(station.skills)) {
      const id = individualExerciseId(station);
      const cards = idpTrainingExercises({ skillId, library: { get(key) {
        assert.equal(key, id);
        queried.add(id);
        return library.get(key);
      } } });
      assert.equal(cards.length, 2);
      for (const card of cards) {
        assert.equal(card.sourceId, id);
        assert.ok(measuredCard(card).trainingArea, skillId);
        count++;
      }
    }
  }
  assert.equal(count, 278);
  assert.equal(queried.size, 54);
  const id = "idp-training-gk-hands-to-line";
  const copy = { ...library.get(id), id: id + "-session-copy" };
  assert.deepEqual(idpTrainingExercises({ skillId: "low-catch", library: new Map([[id, copy]]) }), []);
});

test("Cone spacing, shooting positions and gate widths are actual metres on both flanks", () => {
  for (const position of ["LW", "RW"]) {
    const practice = skillId => idpTrainingExercises({ skillId, position, library }).map(measuredCard);
    for (const { diagram, trainingArea: area } of practice("outside-turn")) {
      const [a, b] = diagram.cones;
      close((b[0] - a[0]) * area.x / 100, 2);
      close(Math.abs(b[1] - a[1]) * area.y / 100, 4);
    }
    for (const { diagram, trainingArea: area, variant } of practice("striking-from-distance")) {
      const [a, b] = diagram.cones;
      const line = diagram.goals[0][0];
      const strike = diagram.paths.at(-1).points[0];
      close((line - a[0]) * area.x / 100, 15);
      close(Math.abs(b[1] - a[1]) * area.y / 100, variant === "lighter" ? 3 : 2);
      close((line - strike[0]) * area.x / 100, variant === "lighter" ? 18 : 20);
    }
  }
});

test("Custom drawings and extra frames are never reset when sizing a template or its suggestions", () => {
  const id = "idp-training-gk-hands-to-line";
  const row = structuredClone(library.get(id));
  row.pitchSize = "9 × 6 m";
  row.tacticalElements[0].x = 27;
  row.tacticalFrames[0].elements[0].x = 27;
  const custom = measuredExercise(row);
  assert.deepEqual(custom.trainingArea, { x: 9, y: 6 });
  assert.deepEqual(custom.tacticalElements, row.tacticalElements);
  const cards = idpTrainingExercises({ skillId: "low-catch", library: new Map([[id, row]]) });
  assert.equal(cards.length, 2);
  for (const card of cards) {
    const result = measuredCard(card);
    assert.equal(result.diagram.players[0].x, 27);
    assert.deepEqual(result.trainingArea, { x: 9, y: 6 });
  }
  const multi = structuredClone(library.get(id));
  multi.tacticalFrames.push({ id: "custom", elements: [] });
  assert.deepEqual(measuredExercise(multi).tacticalFrames, multi.tacticalFrames);
});
