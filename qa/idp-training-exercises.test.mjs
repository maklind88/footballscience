import test from "node:test";
import assert from "node:assert/strict";
import { idpTrainingExercises } from "../src/modules/idp/idp-training-exercises.mjs";
import { trainingStations } from "../src/modules/idp/idp-training-stations.mjs";
import { gameModelTechnicalSkills } from "../src/modules/game-model/technical-skills.mjs";

const focus = { id: "sample", level: "main", category: "Technical", status: "Active" };
const named = (title, position, role) => idpTrainingExercises({ focus: { ...focus, title }, position, role });
const skillIds = (cards) => cards.filter((card) => card.variant === "standard").map((card) => card.skillId);

test("three pilot cards retain duration and technical tasks without linking to team sessions", () => {
  const [cb] = named("Ball Carrying", "CB");
  const [eight] = named("Receiving under pressure", "CMF", "8");
  const [wing] = named("First touch inside", "LW");
  assert.deepEqual([cb, eight, wing].map(({ skillId, sourceId, minutes, sourceType, actionId }) =>
    [skillId, sourceId, minutes, sourceType, actionId]), [
    ["drive-release", "", 8, "individual", ""],
    ["receiving-on-the-half-turn", "", 6, "individual", ""],
    ["directional-first-touch", "", 9, "individual", ""],
  ]);
  assert.match(cb.setup, /3 m gate/);
  assert.match(cb.sourceNote, /passing foot/);
  assert.equal(cb.diagram.cones.length, 6);
  assert.match(cb.measure, /settling touch/);
  assert.equal(eight.diagram.goals.length, 1);
  assert.match(eight.transfer, /FT3/);
  assert.equal(wing.diagram.goals.length, 2);
  assert.match(wing.transfer, /ground switch/);
  const [right] = named("First touch inside", "RW");
  assert.equal(right.diagram.players[0].label, "RW");
  assert.equal(right.diagram.paths[1].points[1][1], 100 - wing.diagram.paths[1].points[1][1]);
  assert.deepEqual(named("Receiving under pressure", "CMF–8"), named("Receiving under pressure", "CMF", "8"));
  assert.deepEqual(named("Receiving under pressure", "CMF", "6"), []);
  assert.deepEqual(named("Receiving under pressure", "CMF", "10"), []);
});

test("Use Squad roles when the position is a general group", () => {
  for (const [title, group, role, position] of [
    ["Ball Carrying","Defender","CB","CB"],
    ["Receiving under pressure","Midfielder","8","CMF-8"],
    ["First touch inside","Forward","RW","RW"],
    ["Balanced and set on contact","Goalkeeper","GK","GK"],
    ["Ball Protection","Forward","ST","9"],
  ]) {
    assert.ok(named(title, group, role).length);
    assert.deepEqual(named(title, group, role), named(title, position));
  }
  assert.deepEqual(named("First touch inside","LW","RW"), named("First touch inside","LW"));
});

test("coach titles suggest observable work without matching a name fragment in notes", () => {
  const examples = [
    ["Finishing in & Around the Box", ["shooting-on-the-move", "first-time-finish"]],
    ["1v1 to eliminate FB", ["1v1-change-of-pace"]],
    ["1v1 (Drive Diagonal - 1v1 Uncomfortable Shots)", ["1v1-change-of-pace"]],
    ["Directional first touch, Uncomfortable Shot away from defend", ["directional-first-touch"]],
    ["Driving with the ball", ["close-control-carrying"]],
    ["Orientation, Open Bodyshape and first touch.", ["open-body-receiving"]],
    ["First touch when under pressure", ["directional-first-touch"]],
    ["Dribble 1v1", ["1v1-change-of-pace"]],
    ["Delivery & Crossing (Execution)", ["cutback-delivery", "cutfront-delivery", "early-cross"]],
    ["Half Turn", ["receiving-on-the-half-turn"]],
    ["Shielding", ["ball-protection"]],
  ];
  for (const [title, expected] of examples) assert.deepEqual(skillIds(named(title, "LW")), expected, title);
  const deliveries = named("Delivery & Crossing (Execution)", "LB").filter((c) => c.variant === "standard");
  assert.equal(new Set(deliveries.map((c) => JSON.stringify(c.diagram))).size, 3);
  for (const title of ["", "First team", "9", "Positioning", "FT3", "Press Radius", "Controlled Approach",
    "Drive ball in Zone 2 (Change Corridor) + Timed runs into box", "Stop focusing on first touch inside"]) {
    assert.deepEqual(idpTrainingExercises({ position: "LW", focus: { ...focus, title, description: "First touch inside" } }), []);
  }
  assert.deepEqual(idpTrainingExercises({ position: "CB" }), []);
  assert.deepEqual(idpTrainingExercises({ focus: { ...focus, title: "Dribble 1v1", category: "Leadership" } }), []);
});

test("the keeper set is an individual practice, never a saved exercise or a guess from position alone", () => {
  const title = "Eliminate preemptive movements (balanced and set on contact)";
  const [card, lighter] = named(title, "GK");
  assert.equal(card.skillId, "set-position");
  assert.equal(card.sourceType, "individual");
  assert.equal(card.sourceId, "");
  assert.equal(lighter.sourceType, "individual");
  assert.match(card.measure, /feet grounded/);
  assert.deepEqual(named(title, "LB"), []);
  assert.deepEqual(named("Positioning", "GK"), []);
});

test("saved skill IDs take priority and explicit team choices cannot be restored from defaults", () => {
  const actionId = "build-up-8-receive-as-third";
  const linked = (ids) => ({ ...focus, gameModelAction: { actionId, positionId: "CMF-8", technicalSkillIds: ids } });
  const stored = linked(["receiving-on-the-half-turn", "directional-first-touch"]);
  const cards = idpTrainingExercises({ focus: stored });
  assert.deepEqual(skillIds(cards), ["receiving-on-the-half-turn", "directional-first-touch"]);
  assert.ok(cards.every((card) => card.actionId === actionId));
  assert.deepEqual(idpTrainingExercises({ focus: linked([]) }), []);
  assert.deepEqual(idpTrainingExercises({ focus: linked(undefined) }), []);
  assert.deepEqual(idpTrainingExercises({ focus: linked(["heading"]), skillId: "directional-first-touch" }), []);
  assert.deepEqual(idpTrainingExercises({ focus: { ...linked([]), title: "Receiving under pressure" } }), []);
  assert.deepEqual(idpTrainingExercises({ focus: stored, actionId: "other" }), []);
  assert.deepEqual(skillIds(idpTrainingExercises({
    focus: { ...stored, title: "Directional First Touch", technicalSkillId: "receiving-on-the-half-turn" },
  })), ["receiving-on-the-half-turn"]);
  assert.deepEqual(skillIds(idpTrainingExercises({
    focus: { ...focus, technical_skill_id: "one-touch-pass", title: "Half turn" },
  })), ["one-touch-pass"]);
  assert.deepEqual(skillIds(idpTrainingExercises({
    focus: { ...focus, metadata: { game_model_action: { action_id: actionId, technical_skill_ids: ["cushion-touch"] } } },
  })), ["cushion-touch"]);
  assert.deepEqual(idpTrainingExercises({ focus: { ...focus, title: "Half turn", technicalSkillId: "removed" } }), []);
});

test("a pilot can rank first on a linked action only while the team still includes that skill", () => {
  const actionId = "build-up-cb-drive-forward-and-provoke-press";
  const exercise = (technicalSkillIds) => skillIds(idpTrainingExercises({
    actionId, focus: { ...focus, gameModelAction: { positionId: "CB", technicalSkillIds } },
  }));
  assert.deepEqual(exercise(["close-control-carrying", "drive-release"]), ["drive-release", "close-control-carrying"]);
  assert.deepEqual(exercise(["close-control-carrying"]), ["close-control-carrying"]);
  assert.deepEqual(exercise([]), []);
});

test("unavailable focuses and malformed IDs yield no recommendation", () => {
  for (const state of [{ deletedAt: "date" }, { deleted_at: "date" }, { id: "legacy-test" }, { status: "Archived" },
    { status: "Completed" }, { status: "Draft" }, { archived: true }]) {
    assert.deepEqual(idpTrainingExercises({ focus: { ...focus, ...state }, skillId: "one-touch-pass" }), []);
  }
  for (const skillId of ["__proto__", "constructor", "toString", null, {}, "not-a-skill"]) {
    assert.deepEqual(idpTrainingExercises({ focus, skillId }), []);
  }
  assert.deepEqual(idpTrainingExercises(), []);
  assert.deepEqual(idpTrainingExercises({ focus: null }), []);
});

test("every card has a canonical skill, repeatable coaching task, diagram and shorter option", () => {
  const allIds = new Set(gameModelTechnicalSkills.map((item) => item.id));
  const supported = new Set(trainingStations.flatMap((station) => Object.keys(station.skills)));
  const seen = new Set();
  for (const skillId of supported) {
    assert.ok(allIds.has(skillId), skillId);
    const options = idpTrainingExercises({ skillId, focus });
    assert.equal(options.length, 2, skillId);
    const [card, lighter] = options;
    assert.equal(card.skillId, skillId);
    assert.equal(card.variant, "standard");
    assert.equal(lighter.variant, "lighter");
    assert.equal(lighter.skillId, card.skillId);
    assert.notEqual(lighter.setup, card.setup);
    assert.notEqual(lighter.outcome, card.outcome);
    assert.ok(lighter.minutes < card.minutes);
    assert.ok(!lighter.diagram.paths.some((path) => path.type === "press"));
    for (const item of [card, lighter]) {
      assert.equal(item.cue, item.cues.join(" "));
      assert.ok(!item.variations && !item.skills, "Return only the selected task");
      assert.equal(item.sourceType, item.libraryExerciseId ? "proposal" : "individual");
      assert.equal(item.sourceId, "");
      assert.ok(item.id.length <= 320 && item.title.length <= 180);
      assert.ok(!seen.has(item.id));
      seen.add(item.id);
      for (const key of ["title", "setup", "players", "area", "equipment", "objective", "timing", "cue",
        "mistake", "measure", "outcome", "easier", "harder", "transfer", "sourceTitle", "sourceNote"]) {
        assert.ok(item[key].trim(), item.id + " " + key);
      }
      assert.doesNotMatch(JSON.stringify(item), /fs-0121|exercise-\d{8}|session planner|\b[2-9]v[2-9]\b/i);
      assert.equal(item.cues.length, 3);
      const { players, cones, goals, paths } = item.diagram;
      assert.ok(players.length >= 1 && players.length <= 2 && paths.length, item.id);
      assert.ok(players.every((p) => p.label && ["player", "coach", "opponent"].includes(p.role)));
      assert.ok(paths.every((path) => path.points.length > 1 && ["pass", "carry", "press", "run"].includes(path.type)));
      const points = [...players.map((p) => [p.x, p.y]), ...cones, ...goals, ...paths.flatMap((path) => path.points)];
      assert.ok(points.every((xy) => xy.length === 2 && xy.every((n) => Number.isFinite(n) && n >= 0 && n <= 100)));
    }
  }
  assert.equal(allIds.size, 187);
  assert.deepEqual(supported, allIds);
  assert.equal(seen.size, 2 * allIds.size);
  assert.equal(new Set(trainingStations.map(s => s.id)).size, trainingStations.length);
});

test("Each skill variation teaches a specific task with a distinct lighter practice", () => {
  const titles = new Set(), tasks = new Set(), checks = new Set();
  for (const station of trainingStations.filter(s => s.variations)) {
    for (const [skillId, variation] of Object.entries(station.variations)) {
      const [full, short] = idpTrainingExercises({ skillId, focus, position: "LW" });
      assert.ok(!titles.has(full.title), full.title);
      titles.add(full.title);
      for (const item of [full, short]) {
        assert.ok(!tasks.has(item.setup), item.id);
        assert.ok(!checks.has(item.measure), item.id);
        tasks.add(item.setup);
        checks.add(item.measure);
      }
      assert.equal(short.measure, variation.lightMeasure, skillId);
      if (variation.lighterCues) assert.deepEqual(short.cues, variation.lighterCues);
      const right = idpTrainingExercises({ skillId, focus, position: "RW" });
      for (const [i, item] of [full, short].entries()) {
        assert.deepEqual(right[i].diagram.paths, item.diagram.paths.map(path => ({
          ...path, points: path.points.map(([x,y]) => [x,100-y]),
        })));
      }
    }
  }
  assert.equal(titles.size, 187);
});

test("the caller cannot mutate the next team's recommendations through a previous result", () => {
  const options = { skillId: "directional-first-touch", focus, position: "LW" };
  const expected = idpTrainingExercises(options);
  const [card] = idpTrainingExercises(options);
  card.diagram.players[0].label = "changed";
  card.diagram.paths[0].points[0][0] = -5;
  card.cues.length = 0;
  assert.deepEqual(idpTrainingExercises(options), expected);
});
