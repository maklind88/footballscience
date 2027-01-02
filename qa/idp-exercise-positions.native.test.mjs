import test from "node:test";
import assert from "node:assert/strict";
import { exercisePositions } from "../src/modules/idp/idp-exercise-positions.mjs";
import { playerExercises } from "../src/modules/idp/idp-exercise-library.mjs";
import { gameModelTechnicalSkills } from "../src/modules/game-model/technical-skills.mjs";
import { individualTrainingLibrary, individualTrainingSeed } from "../src/modules/idp/training/library-seed.mjs";
import { trainingStations } from "../src/modules/idp/idp-training-stations.mjs";
import { playerProfileRoleOptions } from "../src/modules/squad/player-profile-options.mjs";
import { createIdpApiService } from "../src/modules/idp/services/idp-api-service.mjs";

const records = individualTrainingLibrary(individualTrainingSeed().exercises);
const player = { id: "one", name: "Test Player", primaryRole: "ST", secondaryRoles: ["10"] };
const profile = { playerId: player.id, role: "ST", position: "Forward" };

test("Assigned Squad roles win over stale profiles, shirts, ratings and other players", () => {
  const squad = { players: [{ ...player, id: "another", primaryRole: "GK" },
    { ...player, secondaryRoles: ["CMF-10", "10", "ST", "9", "unknown"], positionRatings: { GK: 1 } }] };
  assert.deepEqual(exercisePositions({ ...profile, role: "GK" }, squad), { label: "ST (9) · 10", positions: ["9", "CMF-10"] });
  assert.deepEqual(exercisePositions(profile, { players: [{ ...player, archivedAt: "yesterday" }] }).positions, ["9"]);
  assert.deepEqual(exercisePositions({ ...profile, role: "Striker", squadNumber: 10 }).positions, ["9"]);
  assert.deepEqual(exercisePositions({ position: "Goalkeeper" }).positions, ["GK"]);
  const unknown = exercisePositions({ ...profile, role: "Other", squadNumber: 1 });
  const { skills, library } = playerExercises(records, unknown.positions);
  assert.deepEqual(unknown.positions, []);
  assert.equal(library.size, 5);
  assert.ok(skills.every(skill => skill.core && !skill.positionIds.length));
});

test("Every role sees exactly the linked templates and techniques, including common core skills", () => {
  const union = new Set();
  const techniques = new Set();
  const map = { ST: "9", "6": "CMF-6", "8": "CMF-8", "10": "CMF-10", LWB: "LB", RWB: "RB" };
  for (const role of playerProfileRoleOptions) {
    const { positions } = exercisePositions({ ...profile, role });
    const position = map[role] || role;
    assert.deepEqual(positions, [position]);
    const ids = gameModelTechnicalSkills.filter(skill => skill.positionIds.length
      ? skill.positionIds.includes(position) : skill.core).map(skill => skill.id);
    const expected = trainingStations.filter(station => Object.keys(station.skills).some(id => ids.includes(id)))
      .map(station => "idp-training-" + station.id);
    const { library, skills, roleBySkill } = playerExercises(records, positions);
    assert.deepEqual([...library.keys()].sort(), expected.sort(), role);
    assert.deepEqual(skills.map(skill => skill.id), ids, role);
    assert.ok(ids.every(id => roleBySkill.get(id) === position));
    for (const key of library.keys()) union.add(key);
    for (const id of ids) techniques.add(id);
  }
  assert.equal(union.size, 74);
  assert.equal(techniques.size, 187);
  assert.equal(records.size, 74);
});

test("Role matching follows team skill edits, not template names, and respects missing records", () => {
  const skill = gameModelTechnicalSkills.find(skill => skill.id === "curled-pass");
  const renamed = { ...skill, positionIds: ["CMF-10"], title: "New title" };
  const catalog = { technicalSkills: [renamed] };
  const { positions } = exercisePositions(profile, { players: [player] });
  const { library, roleBySkill, keywords } = playerExercises(records, positions, catalog);
  assert.equal(roleBySkill.get(skill.id), "CMF-10");
  assert.equal(library.size, 1);
  const [id] = library.keys();
  assert.ok(keywords.get(id).includes(renamed.title));
  assert.equal(playerExercises(records, ["9"], catalog).library.size, 0);
  assert.equal(playerExercises(new Map(), positions, catalog).skills.length, 0);
  assert.equal(playerExercises(records, positions, { technicalSkills: [] }).library.size, 0);
});

test("Player Board reads the active team's skill edits even when only actions have loaded", async t => {
  const teamId = "abcdef01-2345-4789-abcd-ef0123456789";
  const snapshot = { teamId, items: [] };
  const service = createIdpApiService({ getGameModelCatalog: () => snapshot, team: { id: teamId },
    getAuthToken: () => "test", currentUser: { id: "staff" } });
  const request = t.mock.method(globalThis, "fetch", async () => Response.json({
    ok: true, teamId, items: [], skillEdits: [{ id: "curled-pass", title: "Squad terminology", positionIds: ["9"] }],
  }));
  const catalog = await service.exerciseCatalog();
  assert.equal(request.mock.calls[0].arguments[0], "/api/game-model?teamId=" + teamId + "&includeSkills=1");
  assert.equal(request.mock.calls[0].arguments[1].headers.Authorization, "Bearer test");
  const { skills } = playerExercises(records, ["9"], catalog);
  assert.equal(skills.find(skill => skill.id === "curled-pass").title, "Squad terminology");
  assert.ok(!playerExercises(records, ["9"]).skills.some(skill => skill.id === "curled-pass"));
  request.mock.mockImplementation(async () => Response.json({ ok: true, teamId: "abcdef01-2345-4789-abcd-ef0123456788", items: [] }));
  await assert.rejects(service.exerciseCatalog(), /this team/);
});
