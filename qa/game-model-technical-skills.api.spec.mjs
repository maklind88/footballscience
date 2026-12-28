import { test, expect } from "@playwright/test";
import { createRequire } from "node:module";
import { defaultGameModelItems, gameModelTechnicalSkills, gameModelActionForFocus } from "../src/modules/game-model/catalog.mjs";
import { actionSkillMap, principleSkillMap } from "../src/modules/game-model/skill-mapping.mjs";
import { buildSkillIndex, mergeSkillEdits } from "../src/modules/game-model/skill-index.mjs";
import { goalkeeperActions } from "../src/modules/game-model/goalkeeper-actions.mjs";
import { skillCategories, skillQualities, skillVariations } from "../src/modules/game-model/technical-skills.mjs";
import { createGameModelCatalogClient } from "../src/modules/game-model/catalog-client.mjs";

const require = createRequire(import.meta.url);
const { readGameModelSkillEdits, saveGameModelSkill } = require("../api/_lib/game-model-skills.js");
const { readGameModelCatalog } = require("../api/_lib/game-model-catalog.js");
const scope = {
  ok: true, canEdit: true, organizationId: "c65f7061-81fb-4bfb-aae4-b7a398ad42f1",
  teamId: "a75f7061-81fb-4bfb-aae4-b7a398ad42f2", actor: { id: "a75f7061-81fb-4bfb-aae4-b7a398ad42f3", role: "coach" },
};
const config = { url: "https://skills-test.invalid", serviceRoleKey: "qa-only" };
const skills = mergeSkillEdits();
const skillIds = new Set(skills.map((s) => s.id));
const sweet = "finishing-phase-10-find-the-sweet-spot-for-the-next-pass";
const balance = "finishing-phase-cb-control-the-counter-attacking-outlet";
const mg = "mini-game-principle-finishing-phase-";
const index = buildSkillIndex(defaultGameModelItems);

test("every technique has a reusable definition, quality and position vocabulary", () => {
  expect(skillCategories).toHaveLength(19);
  expect(skillQualities.map((q) => q.title).sort()).toEqual(["Accuracy","Ball Flight","Ball Speed","Consistency","Execution Speed","Pass Weight"]);
  expect(skillVariations.map((q) => q.title).sort()).toEqual(["At Speed","First Time","Left Foot","Right Foot","Under Contact","Under Pressure"]);
  expect(new Set(skills.map((s) => s.title.toLowerCase())).size).toBe(skills.length);
  expect(skills.map((s) => s.id)).toEqual(gameModelTechnicalSkills.map((s) => s.id));
  for (const skill of skills) {
    expect(skill.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
    expect(skillCategories).toContain(skill.category);
    expect(skill.definition.trim(), skill.id).toBeTruthy();
    expect(skill.coachingPoints.trim(), skill.id).toBeTruthy();
    expect(skill.whatGoodLooksLike.trim(), skill.id).toBeTruthy();
    expect(skill.qualityIds.every((id) => skillQualities.some((q) => id === q.id)), skill.id).toBe(true);
    expect(skill.variationIds.every((id) => skillVariations.some((q) => id === q.id)), skill.id).toBe(true);
    expect(skill.revision).toBe(0);
  }
});

test("all active actions, skills and MG entries resolve in both directions, including GK session cues", () => {
  const outfield = defaultGameModelItems.filter((item) => item.kind === "individual-action");
  const ids = [...outfield, ...goalkeeperActions].map((item) => item.id);
  expect(Object.keys(actionSkillMap).sort()).toEqual(ids.sort());
  expect(index.byAction.size).toBe(ids.length);
  expect(index.byPrinciple.size).toBe(111);
  for (const [id, row] of Object.entries(actionSkillMap)) {
    const action = outfield.find((item) => item.id === id);
    const mapped = index.byAction.get(id);
    const wanted = [...row.direct, ...row.conditional];
    expect(row.note.trim(), id).toBeTruthy();
    expect(new Set(wanted).size, id).toBe(wanted.length);
    expect(wanted.length, id).toBeLessThanOrEqual(64);
    expect(wanted.every((skill) => skillIds.has(skill)), id).toBe(true);
    const related = new Set([action?.relatedPrincipleId, ...row.principleIds].filter(Boolean));
    expect(mapped.principles.map((p) => p.id).sort(), id).toEqual([...related].sort());
    expect(mapped.direct.map((s) => s.id).sort(), id).toEqual([...row.direct].sort());
    expect(mapped.conditional.map((s) => s.id).sort(), id).toEqual([...row.conditional].sort());
    if (action) {
      expect(mapped.principles.every((p) => p.subPhaseId === action.subPhaseId), id).toBe(true);
      expect([...action.technicalSkillIds].sort(), id).toEqual(wanted.sort());
    }
    for (const skillId of wanted) {
      expect(index.bySkill.get(skillId).actions.some((a) => a.id === id), id).toBe(true);
    }
  }
  for (const [id, row] of Object.entries(principleSkillMap)) {
    expect(index.byPrinciple.has(id), id).toBe(true);
    expect(row.skillIds.every((s) => skillIds.has(s)), id).toBe(true);
  }
  for (const [id, entry] of index.byPrinciple) {
    expect(entry.skills.length || entry.note.trim(), id).toBeTruthy();
    expect(new Set(entry.skills.map((s) => s.id)).size, id).toBe(entry.skills.length);
    for (const skill of entry.skills) {
      expect(index.bySkill.get(skill.id).principles.some((p) => p.id === id), id).toBe(true);
    }
  }
  expect(index.byAction.get("gk-action-scan").direct).toHaveLength(0);
  expect(index.byAction.get("creating-phase-9-hold-highest-point").direct).toHaveLength(0);
  expect(index.byAction.get(balance).direct).toHaveLength(0);
  expect(index.byAction.get(balance).conditional.map((s) => s.id)).toEqual(expect.arrayContaining(["stepping-in","defensive-header","directed-clearance"]));
  expect(index.byAction.get(sweet).direct.map((s) => s.id)).toEqual(expect.arrayContaining(["through-pass","directional-first-touch","close-control-carrying"]));
  expect(index.byAction.get(sweet).principles.map((p) => p.id)).toEqual(expect.arrayContaining([mg+"3",mg+"4"]));
});

test("all twelve clarified MG slots retain their names and lead to editable, role-specific IDP actions", () => {
  const pressing = [
    [4, "1v1 duels > 1 touch smash", ["deceleration", "poke-tackle"]],
    [7, "Zero player in +1", ["establishing-position-before-contact", "directional-first-touch"]],
    [8, "Break pass", ["stepping-in", "interception-pass"]],
  ];
  const phases = {
    "build-up": [[11, "BU Player in 2.5 corridors", []], [15, "SOP with Missile", ["driven-switch", "aerial-first-touch"]]],
    "creating-phase": [[4, "Split / Double", []], [8, "Air Gate", ["clipped-pass", "chipped-pass", "aerial-first-touch"]],
      [10, "SOP with Rytm", ["one-touch-pass", "driven-ground-pass", "open-body-receiving"]]],
    "high-press": pressing, "high-press-vs-gk": pressing,
    "box-defending": [[5, "2-ball orientation", ["first-time-clearance", "shot-block"]]],
  };
  const primary = [];
  for (const [subPhaseId, entries] of Object.entries(phases)) {
    for (const [slot, title, required] of entries) {
      const id = `mini-game-principle-${subPhaseId}-${slot}`;
      const mgItem = defaultGameModelItems.find((item) => item.id === id);
      expect(mgItem).toMatchObject({ kind: "mini-game-principle", title, subPhaseId, revision: 0 });
      expect(mgItem.detail.trim(), title).toBeTruthy();
      const entry = index.byPrinciple.get(id);
      expect(entry.note).not.toContain("Staff clip needed");
      const attached = entry.actions.filter((action) => action.relatedPrincipleId === id);
      expect(attached.length, title).toBeGreaterThan(0);
      const linked = entry.skills.map((s) => s.id);
      if (required.length) expect(linked, title).toEqual(expect.arrayContaining(required));
      else expect(linked, title).toEqual([]);
      if (title === "SOP with Rytm") expect(linked).not.toContain("driven-switch");
      for (const action of attached) {
        primary.push(action.id);
        expect(action.when.trim() && action.detail.trim() && actionSkillMap[action.id].note.trim()).toBeTruthy();
        expect(action.positionIds.length).toBeGreaterThan(0);
        for (const role of action.positionIds) {
          expect(gameModelActionForFocus(defaultGameModelItems, action.id, role)).toMatchObject({
            actionId: action.id, title: action.title, positionId: role, detail: action.detail, when: action.when,
          });
        }
      }
    }
  }
  expect(new Set(primary).size).toBe(19);
  for (const [slot] of pressing) {
    const detail = (phase) => defaultGameModelItems.find((i) => i.id === `mini-game-principle-${phase}-${slot}`).detail;
    expect(detail("high-press")).toBe(detail("high-press-vs-gk"));
  }
  for (const phase of ["high-press", "high-press-vs-gk"]) {
    const zero = index.byAction.get(phase + "-zero-the-direct-opponent");
    const spare = index.byAction.get(phase + "-cover-and-collect-as-plus-one");
    expect(zero.direct.map((s) => s.id)).toContain("using-body-to-separate-opponent-from-ball");
    expect(spare.conditional.map((s) => s.id)).toContain("directional-first-touch");
    expect(index.byAction.get(phase + "-break-pass").direct.map((s) => s.id)).toContain("interception-pass");
  }
  const updated = defaultGameModelItems.map((item) => item.id === "high-press-break-pass"
    ? { ...item, relatedPrincipleId: null, technicalSkillIds: [] } : item);
  const changed = buildSkillIndex(updated);
  expect(changed.byAction.get("high-press-break-pass")).toMatchObject({ principles: [], direct: [], conditional: [] });
  expect(changed.byAction.get("high-press-vs-gk-break-pass").principles).toHaveLength(1);
});

test("Ball Flight is selectable with all five earlier qualities and stays off ground-only passes", async () => {
  const flight = skills.filter((skill) => skill.qualityIds.includes("ball-flight")).map((skill) => skill.id);
  expect(flight).toEqual(expect.arrayContaining(["driven-switch", "clipped-pass", "chipped-pass", "lofted-pass",
    "long-pass-over-the-backline", "early-cross", "inswinging-delivery", "driven-goal-kick"]));
  expect(flight).not.toContain("driven-ground-pass");
  expect(flight).not.toContain("interception-pass");
  const qualityIds = skillQualities.map((q) => q.id);
  const skill = { ...skills.find((s) => s.id === "driven-switch"), qualityIds };
  const options = { config, fetchImpl: async (_path, init) => Response.json([JSON.parse(init.body)]) };
  expect(await saveGameModelSkill(scope, skill, options)).toMatchObject({ ok: true, skill: { qualityIds } });
  expect(await saveGameModelSkill(scope, { ...skill, qualityIds: [...qualityIds, "ball-flight"] }, options))
    .toMatchObject({ status: 400 });
});

test("inherited links keep the original action revision and IDP selection, explicit clears and archives stay cleared", async () => {
  const old = defaultGameModelItems.find((item) => item.id === sweet);
  const row = {
    id: sweet, kind: old.kind, sub_phase_id: old.subPhaseId, title: "Team action", detail: "Team text", when_text: "Ball arrives",
    revision: 5, position_ids: ["CMF-6"], related_principle_id: mg+"3", technical_skill_ids: ["laces-pass"], technical_skills_customized: false,
  };
  const read = () => readGameModelCatalog(scope, { config, fetchImpl: async () => Response.json([row]) });
  const { items } = await read();
  const saved = items.find((item) => item.id === sweet);
  expect(saved.revision).toBe(5);
  expect(saved.relatedPrincipleId).toBe(mg+"3");
  expect(saved.technicalSkillIds).toEqual(expect.arrayContaining(["laces-pass","through-pass"]));
  expect((await read()).items).toEqual(items);
  const idp = gameModelActionForFocus(items, sweet, "CMF-6");
  expect(idp).toMatchObject({ title: "Team action", detail: "Team text", when: "Ball arrives" });
  Object.assign(row, { technical_skills_customized: true, technical_skill_ids: [] });
  const cleared = (await read()).items;
  const updated = buildSkillIndex(cleared);
  expect(updated.byAction.get(sweet).direct).toHaveLength(0);
  expect(updated.byAction.get(sweet).conditional).toHaveLength(0);
  expect(updated.bySkill.get("through-pass").actions.map((a) => a.id)).not.toContain(sweet);
  expect(gameModelActionForFocus(cleared, sweet, "CMF-6")).toEqual(idp);
  const archived = buildSkillIndex(items.map((a) => [sweet, mg+"4"].includes(a.id) ? { ...a, archived: true } : a));
  expect(archived.byAction.has(sweet)).toBe(false);
  expect(archived.byPrinciple.has(mg+"4")).toBe(false);
  expect(archived.bySkill.get("through-pass").principles.some((p) => p.id === mg+"4")).toBe(false);
});

test("every bundled skill can be saved through the same guarded team editor", async () => {
  const options = { config, fetchImpl: async (_path, init) => Response.json([JSON.parse(init.body)]) };
  for (const skill of skills) {
    const result = await saveGameModelSkill(scope, skill, options);
    expect(result.ok, skill.id).toBe(true);
    expect(result.skill).toMatchObject({ id: skill.id, title: skill.title, revision: 1 });
  }
});

test("team skill edits retain the seed and aliases, validate fields, enforce scope and reject stale revisions", async () => {
  const rows = [];
  const requests = [];
  const options = { config, fetchImpl: async (path, init) => {
    const { pathname, searchParams } = new URL(path);
    requests.push(pathname);
    const body = init.body && JSON.parse(init.body);
    if (init.method === "POST") {
      if (rows.some((r) => r.id === body.id && r.team_id === body.team_id)) return Response.json({}, { status: 409 });
      rows.push(body);
      return Response.json([body]);
    }
    const matches = rows.filter((r) => [...searchParams].every(([k,v]) => !v.startsWith("eq.") || "eq."+r[k] === v));
    if (init.method === "PATCH") matches.forEach((r) => Object.assign(r, body));
    return Response.json(matches);
  }};
  const original = skills.find((s) => s.id === "early-cross");
  const edit = { ...original, title: "Hit the early ball", positionIds: ["GK","CMF-8"], team_id: "wrong" };
  const viewer = { ...scope, actor: { ...scope.actor, role: "analyst" }, canEdit: false };
  expect(await saveGameModelSkill(viewer, edit, options)).toMatchObject({ status: 403 });
  expect(await readGameModelSkillEdits({ ...scope, ok: false }, options)).toMatchObject({ status: 403 });
  for (const invalid of [{ id: "unknown" }, { title: "  " }, { positionIds: ["6"] }, { category: "Bad" }, { revision: -1 },
    { coachingPoints: "a".repeat(601) }, { qualityIds: ["no"] }, { variationIds: ["no"] }, { title: "Curled Pass" }]) {
    expect(await saveGameModelSkill(scope, { ...edit, ...invalid }, options)).toMatchObject({ status: 400 });
  }
  expect(requests).toHaveLength(0);
  const saved = await saveGameModelSkill(scope, edit, options);
  expect(saved).toMatchObject({ ok: true, skill: { id: original.id, title: edit.title, revision: 1 } });
  expect(saved.skill.aliases).toContain(original.title);
  expect(rows[0]).toMatchObject({ team_id: scope.teamId, organization_id: scope.organizationId, updated_by: scope.actor.id });
  expect(await saveGameModelSkill(scope, edit, options)).toMatchObject({ status: 409 });
  const other = { ...scope, teamId: scope.actor.id };
  expect(await saveGameModelSkill(other, saved.skill, options)).toMatchObject({ status: 409 });
  expect(await readGameModelSkillEdits(other, options)).toEqual({ ok: true, skillEdits: [] });
  expect(await saveGameModelSkill(scope, saved.skill, options)).toMatchObject({ ok: true, skill: { revision: 2 } });
  expect(await saveGameModelSkill(scope, saved.skill, options)).toMatchObject({ status: 409 });
  const result = await readGameModelSkillEdits(viewer, options);
  expect(mergeSkillEdits(result.skillEdits).find((s) => s.id === original.id)).toMatchObject({ title: edit.title, revision: 2 });
  expect(original.title).toBe("Early Cross");
  expect(new Set(requests)).toEqual(new Set(["/rest/v1/game_model_skill_overrides"]));
});

test("editing action wording keeps inherited links while an explicit clear survives the next edit", async () => {
  let row = defaultGameModelItems.find((item) => item.id === sweet);
  const writes = [];
  const client = createGameModelCatalogClient({
    getCurrentUser: () => scope.actor, getActiveTeam: () => ({ id: scope.teamId }), getAuthToken: async () => "qa",
    request: async (_path, init) => {
      if (init.method !== "POST") return Response.json({ ok: true, teamId: scope.teamId, canEdit: true, items: [row] });
      const { item } = JSON.parse(init.body);
      writes.push(item);
      row = { ...row, ...item, revision: row.revision + 1 };
      return Response.json({ ok: true, item: row });
    },
  });
  await client.getCatalog();
  await client.saveItem({ ...row, detail: "Keep the runner in stride." }, scope.teamId);
  expect(writes[0]).not.toHaveProperty("technicalSkillIds");
  expect(client.getSnapshot().items[0].technicalSkillIds).toContain("through-pass");
  await client.saveItem({ ...row, technicalSkillIds: [] }, scope.teamId);
  expect(writes[1].technicalSkillIds).toEqual([]);
  await client.saveItem({ ...row, archived: true }, scope.teamId);
  expect(writes[2]).not.toHaveProperty("technicalSkillIds");
  expect(client.getSnapshot().items[0].technicalSkillIds).toEqual([]);
});

test("only the skills workspace requests edits and a team change cannot leak or save an old skill", async () => {
  let teamId = scope.teamId;
  const paths = [];
  const client = createGameModelCatalogClient({
    getCurrentUser: () => scope.actor, getActiveTeam: () => ({ id: teamId }), getAuthToken: async () => "qa",
    request: async (path, init) => {
      paths.push(path);
      if (init.method === "POST") return Response.json({ ok: true, skill: { ...JSON.parse(init.body).skill, revision: 1 } });
      return Response.json({ ok: true, teamId, canEdit: true, items: [], skillEdits: [] });
    },
  });
  const [plain, full] = await Promise.all([client.getCatalog(), client.getSkillsCatalog()]);
  expect(plain.technicalSkills).toBeUndefined();
  expect(full.technicalSkills).toHaveLength(skills.length);
  expect(paths[0]).not.toContain("includeSkills");
  expect(paths[1]).toContain("includeSkills=1");
  await client.saveSkill(skills[0], teamId);
  expect(client.getSnapshot().technicalSkills[0].revision).toBe(1);
  teamId = scope.actor.id;
  expect(client.getSnapshot()).toBeNull();
  await expect(client.saveSkill(skills[0], scope.teamId)).rejects.toThrow(/Reload/);
  expect(paths).toHaveLength(3);
});
