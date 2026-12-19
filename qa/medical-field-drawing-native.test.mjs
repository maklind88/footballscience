import test from "node:test";
import assert from "node:assert/strict";
import { createMedicalClinicalNormalizers } from "../src/modules/medical/medical-clinical-normalizers.mjs";
import { createMedicalRuntimeActivitySelectors } from "../src/modules/medical/medical-runtime-activity-selectors.mjs";
import { medicalBoardFits, medicalDrawingFromBlock, medicalFieldDetail } from "../src/modules/medical/medical-field-state.mjs";
import { buildIdpPlayerBoardBlock } from "../src/modules/idp/idp-player-board-helpers.mjs";
import medicalDatabase from "../api/_lib/medical-database.js";

const deps = { formatDateValue: () => "2026-01-05", isDateValue: value => Boolean(value) };
const { normalizeMedicalInjuryPlan } = createMedicalClinicalNormalizers(deps);
const { normalizeMedicalInjuryPlanDraft } = createMedicalRuntimeActivitySelectors(deps);
const createdAt = "2026-01-05T00:00:00Z";
const legacy = {
  pitchMode: "full-wide", updatedAt: createdAt,
  elements: [{ id: "zone1", type: "zone", label: "Area", x: 20, y: 20, x2: 45, y2: 50, color: "#123456", createdAt }],
  exercises: [{ id: "ex1", title: "Fixture", detail: "Cue", phase: "Rehab", dose: "3", focusArea: "test", createdAt }],
};
const plan = { id: "plan-1", playerId: "p1", startDate: "2026-01-05", participation: 25, medicalBoard: legacy };
const drawing = {
  version: 1, tacticalPitchMode: "goalkeeper", tacticalActiveFrameId: "second",
  tacticalFrames: [
    { id: "first", elements: [{ id: "marker", type: "red-player", x: 10, y: 30, playerNumber: "12" }] },
    { id: "second", elements: [{ id: "path", type: "freehand", points: [{ x: 34, y: 45 }, { x: 97, y: 0 }] }] },
  ],
};

test("Medical plan and draft keep legacy drawings and exercises unchanged without migrating on read", () => {
  assert.deepEqual(normalizeMedicalInjuryPlan(structuredClone(plan)).medicalBoard, legacy);
  assert.deepEqual(normalizeMedicalInjuryPlanDraft(structuredClone(plan)).medicalBoard, legacy);
});

test("The full pitch faces up in Rehab without rotating saved coordinates twice", () => {
  const view = board => buildIdpPlayerBoardBlock(
    medicalFieldDetail({ ...plan, medicalBoard: board }, "Test player")
  );
  assert.equal(view({}).tacticalPitchMode, "full");
  const portrait = medicalDrawingFromBlock(view(legacy));
  assert.equal(portrait.tacticalPitchMode, "full");
  const zone = portrait.tacticalFrames[0].elements[0];
  assert.deepEqual([zone.x, zone.y, zone.x2, zone.y2], [20, 80, 50, 55]);
  assert.deepEqual(view({ ...legacy, fieldDrawing: portrait }).tacticalElements[0], zone);
  assert.equal(view({ fieldDrawing: drawing }).tacticalPitchMode, "goalkeeper");

  const wide = { fieldDrawing: { ...drawing, tacticalPitchMode: "full-wide" } };
  const before = structuredClone(wide);
  const preview = view(wide);
  assert.equal(preview.tacticalPitchMode, "full");
  assert.deepEqual(preview.tacticalElements[0].points, [{ x: 45, y: 66 }, { x: 0, y: 3 }]);
  assert.equal(preview.tacticalFrames[0].elements[0].playerNumber, "12");
  const reopened = view({ fieldDrawing: medicalDrawingFromBlock(preview) });
  assert.deepEqual(reopened.tacticalFrames, preview.tacticalFrames);
  const uploaded = { ...wide.fieldDrawing, visualImage: "data:image/png;base64,YQ==" };
  assert.equal(view({ fieldDrawing: uploaded }).tacticalPitchMode, "full-wide");
  assert.deepEqual(wide, before);
});

test("A second board version survives edit and reload alongside the untouched original", () => {
  const medicalBoard = { ...legacy, fieldDrawing: drawing };
  const saved = normalizeMedicalInjuryPlan(structuredClone({ ...plan, medicalBoard }));
  assert.deepEqual(saved.medicalBoard, medicalBoard);
  const draft = normalizeMedicalInjuryPlanDraft(saved);
  assert.deepEqual(draft.medicalBoard, medicalBoard);
  draft.medicalBoard.fieldDrawing.tacticalFrames[0].elements[0].x = 82;
  assert.equal(saved.medicalBoard.fieldDrawing.tacticalFrames[0].elements[0].x, 10);
  const reopened = normalizeMedicalInjuryPlan(JSON.parse(JSON.stringify(saved)));
  assert.deepEqual(reopened.medicalBoard, medicalBoard);
  assert.equal(reopened.participation, 25);
});

test("The Medical event contract accepts the drawing, but rejects oversized plans before a write", () => {
  const block = buildIdpPlayerBoardBlock(medicalFieldDetail(plan, "Test player"));
  assert.equal(block.tacticalElements[0].type, "dashed-zone");
  const fieldDrawing = medicalDrawingFromBlock(block);
  const board = { ...legacy, fieldDrawing };
  const saved = normalizeMedicalInjuryPlan({ ...plan, medicalBoard: board });
  assert.equal(medicalBoardFits(saved, board), true);
  const payload = medicalDatabase._private.normalizeJsonPayload({ plan: saved });
  const result = medicalDatabase._private.validateProjectedMedicalEvent({
    event_type: "medical-board-updated", source_key: "football-medical-team-v1", payload,
  });
  assert.deepEqual(result, { ok: true, projected: true });
  assert.deepEqual(payload.plan.medicalBoard, board);
  assert.equal(JSON.stringify(fieldDrawing).includes("Test player"), false);
  assert.equal(medicalBoardFits({ ...plan, note: "a".repeat(160 * 1024) }, board), false);
  assert.equal(medicalBoardFits(plan, { ...board, fieldDrawing: { ...fieldDrawing, visualImage: "x".repeat(180 * 1024) } }), false);
});
