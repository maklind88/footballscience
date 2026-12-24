import test from "node:test";
import assert from "node:assert/strict";
import { conversationDraft } from "../src/modules/sdp/assistant-review.mjs";

const context = { today: "2026-12-23", staff: "Jo Smith", manager: "Lee Jones" };

test("Live questions and agreements are reusable only for the same final words, participants and date", () => {
  const draft = conversationDraft("sv-SE");
  const source = "Hur gick träningen? Vi tränade rest defence. Jo will send video tomorrow.";
  const first = draft.read(source, context);
  assert.equal(first.questions[0].question, "Hur gick träningen?");
  assert.equal(first.suggested, "Vi tränade rest defence.");
  assert.equal(first.result.actions[0].owner, "staff");
  assert.equal(first.result.actions[0].dueDate, "2026-12-24");
  assert.equal(draft.read(source, context), first);
  assert.equal(draft.read(source, { ...context, staff: "Kim Jones" }).result.actions[0].owner, "");
  assert.equal(draft.read(source, { ...context, today: "2026-12-25" }).result.actions[0].dueDate, "2026-12-26");
  const corrected = draft.read("Can you send the video tomorrow?", context);
  assert.equal(corrected.result.actions.length, 0);
  assert.equal(corrected.questions.length, 1);
  draft.clear();
  assert.notEqual(draft.read(corrected.source, context), corrected);
});
