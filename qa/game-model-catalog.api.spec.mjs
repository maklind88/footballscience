import { expect, test } from "@playwright/test";
import {
  defaultGameModelItems,
  gameModelActionForFocus,
  gameModelPositions,
  gameModelSubPhases,
  gameModelTechnicalSkills,
} from "../src/modules/game-model/catalog.mjs";
import { periodizationPhaseLibrary } from "../src/modules/periodization/periodization-state.mjs";
import { additionalGameModelActions } from "../src/modules/game-model/additional-actions.mjs";

const buildUpActionId = "build-up-6-find-the-free-third-player";

test("the team catalogue starts with existing principles and keeps every IDP role covered", () => {
  expect(gameModelSubPhases.map(({ label }) => label).sort())
    .toEqual(Object.values(periodizationPhaseLibrary).flat().sort());
  expect(new Set(defaultGameModelItems.map(({ id }) => id)).size).toBe(defaultGameModelItems.length);

  const buildUp = defaultGameModelItems.filter(({ subPhaseId }) => subPhaseId === "build-up");
  expect(buildUp).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "team-principle", title: "Break pressure with control to progress play" }),
    expect.objectContaining({ kind: "mini-game-principle", title: "FT3 (Find the Third)" }),
    expect.objectContaining({ kind: "individual-action", id: buildUpActionId, positionIds: ["CMF-6"] }),
  ]));

  for (const subPhase of gameModelSubPhases) {
    const currentActions = defaultGameModelItems.filter((item) => item.subPhaseId === subPhase.id && item.kind === "individual-action");
    for (const position of gameModelPositions) {
      expect(currentActions.some(({ positionIds }) => positionIds.includes(position.id)), `${subPhase.label} / ${position.label}`).toBe(true);
    }
  }
});

test("the technical skills catalogue keeps core and position priorities distinct", () => {
  expect(gameModelTechnicalSkills).toHaveLength(187);
  expect(gameModelTechnicalSkills.filter(({ core }) => core)).toHaveLength(5);
  expect(new Set(gameModelTechnicalSkills.map(({ id }) => id)).size).toBe(gameModelTechnicalSkills.length);

  const validPositions = new Set(["GK", ...gameModelPositions.map(({ id }) => id)]);
  for (const { id, core, positionIds, coachingPoints, whatGoodLooksLike } of gameModelTechnicalSkills) {
    expect(coachingPoints, id).not.toBe("");
    expect(whatGoodLooksLike, id).not.toBe("");
    if (core) expect(positionIds, id).toEqual([]);
    else {
      expect(positionIds, id).not.toHaveLength(0);
      expect(positionIds.every((positionId) => validPositions.has(positionId)), id).toBe(true);
    }
  }
});

test("new actions reference principles in the same sub-phase and skills for their positions", () => {
  const itemsById = new Map(defaultGameModelItems.map((item) => [item.id, item]));
  const skillsById = new Map(gameModelTechnicalSkills.map((skill) => [skill.id, skill]));
  const added = additionalGameModelActions;
  expect(added).toHaveLength(20);

  for (const { id, kind, subPhaseId, positionIds, relatedPrincipleId, technicalSkillIds } of added) {
    expect(itemsById.get(id).technicalSkillIds).toEqual(expect.arrayContaining(technicalSkillIds));
    expect(kind, id).toBe("individual-action");
    expect(itemsById.get(relatedPrincipleId), id).toMatchObject({ kind: "mini-game-principle", subPhaseId });
    for (const skillId of technicalSkillIds) {
      const skill = skillsById.get(skillId);
      expect(skill, id).toBeDefined();
      expect(skill.core || positionIds.every((positionId) => skill.positionIds.includes(positionId)), id).toBe(true);
    }
  }

  expect(itemsById.get("build-up-cb-curled-pass-zone-3")).toMatchObject({
    relatedPrincipleId: "mini-game-principle-build-up-13",
    technicalSkillIds: expect.arrayContaining(["curled-pass"]),
  });
  expect(itemsById.get("creating-phase-9-hold-highest-point").technicalSkillIds).toEqual([]);
});

test("IDP reads edited team actions and rejects archived or wrong-position links", () => {
  const initial = gameModelActionForFocus(defaultGameModelItems, buildUpActionId, "CMF-6");
  expect(initial).toMatchObject({
    actionId: buildUpActionId,
    positionId: "CMF-6",
    positionLabel: "CMF – 6",
    phase: "In Possession",
    subPhase: "Build Up",
    title: "Find the free third player",
  });

  const teamAction = {
    ...defaultGameModelItems.find(({ id }) => id === buildUpActionId),
    title: "Find the next forward angle",
    when: "The receiving player attracts pressure.",
    positionIds: ["CMF-8"],
    revision: 1,
  };
  const edited = gameModelActionForFocus([teamAction], buildUpActionId, "CMF-8");
  expect(edited).toMatchObject({
    actionId: buildUpActionId,
    positionId: "CMF-8",
    title: "Find the next forward angle",
    when: "The receiving player attracts pressure.",
  });
  expect(gameModelActionForFocus([teamAction], buildUpActionId, "CMF-6")).toBeNull();
  expect(gameModelActionForFocus([{ ...teamAction, archived: true }], buildUpActionId, "CMF-8")).toBeNull();
  expect(initial.title).toBe("Find the free third player");
});
