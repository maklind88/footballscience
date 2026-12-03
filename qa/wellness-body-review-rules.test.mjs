import assert from "node:assert/strict";
import { test } from "node:test";
import rules from "../api/_lib/wellness-body-review-rules.cjs";

const { normalizeWellnessReviewRules, evaluateWellnessReviewRules } = rules;
const report = (date, actions) => ({ date, bodyReport: { sensations: actions } });
const area = (id, intensity, overrides) => ({ id, intensity, region: "left-knee", type: "sharp-pain", ...overrides });

test("review rules are disabled until Medical configures them", () => {
  const input = [report("2026-12-01", [area("r1", 6)])];
  assert.deepEqual(evaluateWellnessReviewRules(input), []);
  for (const bad of [{ disclaimer: true }, { increasingBy: 11 }, { persistentFor: 1 },
    { functionalLimits: ["noticeable"] }, { new: "true" }]) assert.equal(normalizeWellnessReviewRules(bad), null);
});

test("configured reasons combine per sensation and persistence fires only on reaching the configured day", () => {
  const history = [
    report("2026-12-01", [area("r1", 3, { status: "new" })]),
    report("2026-12-02", [area("r2", 5, { status: "ongoing", previousId: "r1", impact: "significant" })]),
    report("2026-12-03", [area("r3", 5, { status: "ongoing", previousId: "r2" })]),
  ];
  const settings = { new: true, increasingBy: 2, persistentFor: 2, functionalLimits: ["significant"], linkedInjury: true };
  assert.deepEqual(evaluateWellnessReviewRules(history.reverse(), settings, { linkedInjuries: new Set(["r2"]) }), [
    { id: "r2", date: "2026-12-02", reasons: ["increasing", "persistent", "functional-limitation", "linked-injury"] },
    { id: "r1", date: "2026-12-01", reasons: ["new"] },
  ]);
});

test("an unrelated point does not imply a prior injury and resolved symptoms do not produce alerts", () => {
  const history = [
    report("2026-12-01", [area("r1", 9, { status: "resolved" })]),
    report("2026-12-03", [area("r2", 6, { status: "recurrent", previousId: "r1" })]),
  ];
  assert.deepEqual(evaluateWellnessReviewRules(history, { recurring: true, new: true, linkedInjury: true,
    persistentFor: 2, increasingBy: 1 }), [{ id: "r2", date: "2026-12-03", reasons: ["recurrent"] }]);
});
