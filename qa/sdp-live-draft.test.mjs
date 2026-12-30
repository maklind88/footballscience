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

test("Explicit corrections withdraw only a single adjacent proposal and never cross a question", () => {
  const read = words => conversationDraft("sv-SE").read(words, context);
  const first = read("Anna ska skicka klippen på fredag. Nej, vi stryker det. Alex ska skicka klippen på torsdag.");
  assert.deepEqual(first.result.actions.map(a => a.quote), ["Alex ska skicka klippen på torsdag."]);
  assert.equal(first.suggested, "");
  assert.match(first.result.corrections[0], /Anna.*stryker/);
  assert.equal(read("Jo will prepare the clips. No, scratch that.").result.actions.length, 0);
  assert.equal(read("Jo will prepare the clips. Are we meeting? Scratch that.").result.actions.length, 1);
  assert.equal(read("Jo will prepare the clips. Scratch that. Jo will prepare the clips.").result.actions.length, 1);
  const mixed = read("Lee will send it and Jo will review it. Scratch that.");
  assert.equal(mixed.result.actions.length, 2);
  assert.equal(mixed.result.corrections.length, 1);
});

test("A booking and a task keep independent dates and owners in both directions", () => {
  const read = words => conversationDraft("sv-SE").read(words, context).result;
  const sv = read("Vi ses i morgon klockan 10:00 och Anna ska förbereda klippen.");
  assert.deepEqual(sv.actions, [{quote:"Anna ska förbereda klippen.", owner:"", dueDate:""}]);
  assert.equal(sv.bookings[0].date, "2026-12-24");
  assert.equal(sv.bookings[0].time, "10:00");
  const en = read("Jo will prepare clips in two days and we meet again in one week at 10:00.");
  assert.equal(en.actions[0].dueDate, "2026-12-25");
  assert.equal(en.actions[0].owner, "staff");
  assert.equal(en.bookings[0].date, "2026-12-30");
  assert.equal(read("Vi ses om två veckor klockan 15:00.").bookings[0].date, "2027-01-06");
  assert.equal(read("Vi ses om två eller tre veckor klockan 15:00.").bookings[0].date, "");
});

test("A short reply keeps the following insight in the original words", () => {
  const words = "Vad var viktigast idag? Det blev bra. Det viktigaste är att vi får med de yngre.";
  const draft = conversationDraft("sv-SE").read(words, context);
  assert.equal(draft.questions[0].reply, words.split("? ")[1]);
  assert.equal(draft.suggested, "Det viktigaste är att vi får med de yngre.");
});
