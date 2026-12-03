import { expect, test } from "@playwright/test";
import { projectWarmUpWrite } from "../src/modules/session-planner/session-planner-warm-up-write.mjs";
import access from "../api/_lib/session-warm-up-access.js";
import { applySessionDateChange, createSessionDateChanges, sameSessionValue, sessionDateValue } from "../src/modules/session-planner/session-save-protocol.mjs";
import { applyLibraryChange, createLibraryChange, librarySaveKeys, sameLibraryRecord } from "../src/modules/exercise-library/library-save-protocol.mjs";

const date = "2026-12-02";
const now = "2026-12-02T14:00:00.000Z";
const actor = { id: "9db0a022-ffd7-4782-8728-a5e64cfd0608", role: "performance" };
const scope = { teamId: "2f42d09a-06bf-40e9-a85a-d8c6b602777c", organizationId: "314960cd-da41-477f-88c6-2337487783e5", canEdit: true };
const regular = { id: "exercise-a", label: "Block 1", title: "Possession", objective: "Keep this", minutes: 20 };
const warmUp = { id: `session-${date}-warm-up-1`, label: "Warm Up", title: "Preparation", focus: "", material: "Cones", minutes: 12 };
const existing = (blocks = [regular]) => ({ sessions: { [date]: { id: `session-${date}`, date, title: "Training", theme: "", blocks } } });
const raw = (change) => access.validateWarmUpTransition(change.before, change.after, change.date, sameSessionValue);
const created = (before, after) => createSessionDateChanges(before, after, () => "test-operation")[0];

test("delegated Warm Up requires an active direct Performance membership for the verified team", async () => {
  const member = { status: "active", acceptedAt: now, scope: "team", role: "performance",
    teamId: scope.teamId, organizationId: scope.organizationId };
  const check = (membership = member, options = {}) => access.authorizePerformanceWarmUp(options.actor || actor, options.view ?? true, {
    readIdentity: async () => ({ ok: true, actor: { id: actor.id, status: "active" }, scope: { memberships: [membership] } }),
    resolveTeam: async () => options.owner === undefined ? scope : options.owner,
  });
  expect(await check()).toEqual({ ok: true });
  for (const changed of [{ status: "archived" }, { scope: "organization" }, { role: "analyst" }, { teamId: "another-team" },
    { organizationId: "another-org" }, { acceptedAt: null }]) {
    expect(await check({ ...member, ...changed })).toMatchObject({ ok: false, status: 403 });
  }
  for (const options of [{ view: false }, { owner: null }, { actor: { id: actor.id, role: "scout" } }]) {
    expect(await check(member, options)).toMatchObject({ ok: false, status: 403 });
  }
});

test("delegated session commands preserve regular blocks, metadata and concurrent unrelated edits", () => {
  const before = existing();
  const next = existing([warmUp, regular]);
  const change = created(before, next);
  expect(raw(change)).toEqual({ action: "add", id: warmUp.id });
  const current = existing([{ ...regular, minutes: 30 }]);
  const merged = applySessionDateChange(current, change);
  expect(merged.ok).toBe(true);
  expect(merged.next.session.blocks).toEqual([warmUp, { ...regular, minutes: 30 }]);
  expect(access.validateWarmUpTransition(sessionDateValue(current, date), merged.next, date, sameSessionValue, true)).toEqual(raw(change));

  const changedRegular = existing([warmUp, { ...regular, minutes: 35 }]);
  const renamedSession = existing([warmUp, regular]);
  renamedSession.sessions[date].title = "Unauthorized";
  const warmUpAfter = existing([regular, warmUp]);
  const doubleWarmUp = existing([warmUp, { ...warmUp, id: "warm-up" }, regular]);
  const warmUpWithBoard = existing([{ ...warmUp, tacticalElements: [{ id: "arbitrary" }] }, regular]);
  for (const dirty of [changedRegular, renamedSession, warmUpAfter, doubleWarmUp, warmUpWithBoard]) {
    expect(raw(created(before, dirty))).toBe(null);
  }

  const mislabelled = existing([{ ...regular, label: "Warm Up" }]);
  const fakeTarget = existing([{ ...regular, label: "Warm Up", title: "Hijacked" }]);
  const disguisedEdit = raw(created(mislabelled, fakeTarget));
  expect(disguisedEdit).toEqual({ action: "edit", id: regular.id });
  expect(access.matchesAuthoritativeWarmUp(sessionDateValue(before, date), disguisedEdit, date)).toBe(false);
});

test("delegated session commands add a blank session, edit a legacy Warm Up, and tombstone only its id", () => {
  const empty = { sessions: {} };
  const added = existing([warmUp]);
  added.sessions[date].title = "";
  expect(raw(created(empty, added))).toEqual({ action: "add", id: warmUp.id });
  added.sessions[date].title = "Unrelated training label";
  expect(raw(created(empty, added))).toBe(null);

  const legacy = { ...warmUp, id: "warm-up", objective: "Existing legacy field", fieldUpdatedAt: { objective: now } };
  const before = existing([legacy, regular]);
  const edited = existing([{ ...legacy, focus: "Movement", updatedAt: now, fieldUpdatedAt: { objective: now, focus: now } }, regular]);
  expect(raw(created(before, edited))).toEqual({ action: "edit", id: legacy.id });
  expect(raw(created(before, existing([{
    ...legacy, objective: "New objective", phase: "In Possession", postSessionNotes: "Repeat next session", updatedAt: now,
    fieldUpdatedAt: { objective: now, phase: now, postSessionNotes: now },
  }, regular])))).toEqual({ action: "edit", id: legacy.id });
  expect(raw(created(before, existing([{ ...legacy, material: "Bands", diagram: "full-pitch" }, regular])))).toBe(null);
  expect(raw(created(before, existing([{ ...legacy, phase: "x".repeat(4001) }, regular])))).toBe(null);
  expect(raw(created(before, existing([{ ...legacy, material: "Bands", fieldUpdatedAt: { material: now } }, regular])))).toBe(null);
  const deleted = existing();
  deleted.blockDeletionTombstones = { [date]: { [legacy.id]: now } };
  expect(raw(created(before, deleted))).toEqual({ action: "delete", id: legacy.id });
  deleted.blockDeletionTombstones[date][regular.id] = now;
  expect(raw(created(before, deleted))).toBe(null);
});

test("delegated library commands can only create one owned Warm Up template and safely replay it", () => {
  const [key] = librarySaveKeys;
  const base = [{ id: "normal-template", title: "Team Passing" }];
  const template = { id: "exercise-warm-up", exerciseKind: "warm-up", title: "Preparation", focus: "", material: "Cones",
    minutes: 12, createdAt: now, updatedAt: now, createdBy: actor.id, updatedBy: actor.id };
  const change = createLibraryChange(key, base, [...base, template], "add-warm-up");
  expect(access.validateWarmUpTemplateAdd(change, actor.id)).toBe(true);
  const full = { ...template, phase: "In Possession", objective: "Accelerate", organization: "Two lanes" };
  expect(access.validateWarmUpTemplateAdd(createLibraryChange(key, base, [...base, full], "add-full"), actor.id)).toBe(true);
  const merged = JSON.parse(applyLibraryChange(base, change).value);
  expect(access.validateMergedWarmUpTemplateAdd(base, merged, template, sameLibraryRecord)).toBe(true);
  expect(access.validateMergedWarmUpTemplateAdd(merged, merged, template, sameLibraryRecord)).toBe(true);
  expect(access.validateMergedWarmUpTemplateAdd(base, [{ ...base[0], title: "Overwritten" }, template], template, sameLibraryRecord)).toBe(false);
  for (const dirty of [
    createLibraryChange(key, base, [...base, { ...template, id: base[0].id + "-new", exerciseKind: "exercise" }], "not-warm-up"),
    createLibraryChange(key, base, [...base, { ...template, createdBy: "another-actor" }], "spoofed-author"),
    createLibraryChange(key, base, [...base, { ...template, visualImage: "arbitrary" }], "unrelated-field"),
    createLibraryChange(key, base, [...base, { ...template, postSessionNotes: "Private reflection" }], "notes-in-template"),
    createLibraryChange(key, base, [...base, { ...template, objective: "x".repeat(4001) }], "long-objective"),
    createLibraryChange(key, merged, [...base, { ...template, title: "Overwrite" }], "overwrite-template"),
  ]) {
    expect(access.validateWarmUpTemplateAdd(dirty, actor.id)).toBe(false);
  }
});

test("the delegated draft projects only its Warm Up field over previously saved data", () => {
  const legacy = { ...warmUp, id: "warm-up", objective: "Existing coaching field", fieldUpdatedAt: { objective: now } };
  const before = existing([regular, legacy]);
  const draft = existing([
    { ...legacy, focus: "Dynamic mobility", objective: "", updatedAt: now, fieldUpdatedAt: { focus: now } },
    { ...regular, minutes: 99, postSessionNotes: "" },
  ]);
  draft.selectedDate = date;
  draft.sessions[date].title = "Only a view value";
  const projected = projectWarmUpWrite(before, draft, { blockId: legacy.id, fields: ["focus"] });
  expect(projected.sessions[date].title).toBe("Training");
  expect(projected.sessions[date].blocks).toEqual([
    { ...legacy, focus: "Dynamic mobility", updatedAt: now, fieldUpdatedAt: { objective: now, focus: now } },
    regular,
  ]);
  const change = created(before, projected);
  expect(raw(change)).toEqual({ action: "edit", id: legacy.id });
  const merged = applySessionDateChange(before, change);
  expect(merged.ok).toBe(true);
  expect(access.validateWarmUpTransition(sessionDateValue(before, date), merged.next, date, sameSessionValue, true)).toEqual(raw(change));

  const deletion = { ...draft, ...existing([regular]), blockDeletionTombstones: { [date]: { [legacy.id]: now, [regular.id]: now } } };
  expect(raw(created(before, projectWarmUpWrite(before, deletion, { blockId: legacy.id })))).toEqual({ action: "delete", id: legacy.id });

  const empty = { sessions: {} };
  const added = { ...existing([{ ...warmUp, objective: "Editor default" }]), selectedDate: date };
  expect(raw(created(empty, projectWarmUpWrite(empty, added, { blockId: warmUp.id })))).toEqual({ action: "add", id: warmUp.id });
});

test("delegated Warm Up preserves the goalkeeper plan and cannot change its drills or team link", () => {
  const plan = {
    blocks: [{ id: "gk-footwork", title: "Footwork", minutes: 8, setup: "Four stations", equipment: "Cones" }],
    joinBlockId: regular.id,
  };
  const before = { ...existing([warmUp, regular]), selectedDate: date };
  before.sessions[date].goalkeeperPlan = plan;
  const draft = structuredClone(before);
  draft.sessions[date].blocks[0].focus = "Movement";
  draft.sessions[date].goalkeeperPlan.blocks[0].minutes = 99;
  draft.sessions[date].goalkeeperPlan.joinBlockId = "";
  expect(raw(created(before, draft))).toBeNull();

  const projected = projectWarmUpWrite(before, draft, { blockId: warmUp.id, fields: ["focus"] });
  expect(projected.sessions[date].goalkeeperPlan).toEqual(plan);
  const change = created(before, projected);
  expect(raw(change)).toEqual({ action: "edit", id: warmUp.id });

  const current = structuredClone(before);
  current.sessions[date].goalkeeperPlan.blocks[0].minutes = 10;
  const merged = applySessionDateChange(current, change);
  expect(merged.ok).toBe(true);
  expect(merged.next.session.goalkeeperPlan).toEqual(current.sessions[date].goalkeeperPlan);
  expect(access.validateWarmUpTransition(sessionDateValue(current, date), merged.next, date, sameSessionValue, true)).toEqual(raw(change));
});
