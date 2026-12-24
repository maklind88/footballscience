import assert from "node:assert/strict";
import test from "node:test";
import { actionKey, agreements } from "../src/modules/sdp/assistant-agreements.mjs";

const context = { today: "2026-08-14", staff: "Alex Smith", manager: "Robin Berg" };
const parse = (...lines) => agreements(lines, context);

test("Only a clear subject and a commitment verb suggest an individual owner", () => {
  const result = parse(
    "Alex Smith will review the clips tomorrow.",
    "Vi bestämde att Robin ska skicka anteckningarna i morgon.",
    "We agreed that Alex will show the clips in 2 days.",
    "Robin Berg ansvarar för videon om 1 vecka.",
    "Vi ska planera passet i dag.",
    "We'll review the schedule tomorrow."
  );
  assert.deepEqual(result.actions.map(a => [a.owner, a.dueDate]), [
    ["staff", "2026-08-15"], ["manager", "2026-08-15"], ["staff", "2026-08-16"],
    ["manager", "2026-08-21"], ["shared", "2026-08-14"], ["shared", "2026-08-15"],
  ]);
});

test("Other surnames, compound subjects and pronouns remain unassigned", () => {
  const lines = [
    "Alex Johnson will prepare training tomorrow.",
    "Alex Smith and Robin Berg will discuss training tomorrow.",
    "Alex och Robin ska boka lokalen i morgon.",
    "Robin Andersson ska boka planen i dag.",
    "I’ll bring the video tomorrow.",
    "Du ska ta fram en ny plan i morgon.",
    "Jag skickar klippen om 2 dagar.",
  ];
  const { actions } = parse(...lines);
  assert.deepEqual(actions.map(a => a.quote), lines);
  assert.ok(actions.every(a => !a.owner));
  const same = agreements(["Alex will share the report.", "Alex Smith ska skicka en film."],
    { ...context, manager: "Alex Jones" });
  assert.deepEqual(same.actions.map(a => a.owner), ["", "staff"]);
});

test("Repeated suggestions are compared by wording after splitting independent clauses", () => {
  const result = parse(
    "Alex will send clips tomorrow and Robin Berg will book the pitch today.",
    "Alex will send clips tomorrow!",
    "ROBIN BERG will book the pitch, today…",
    "Alex ska dela planen och Robin ska ordna materialet.",
    "Robin ska ordna materialet!",
    "We agreed to use a new warm-up.", "We agreed to use a new warm-up!",
    "Vi ses i morgon kl 15:00.", "Vi ses i morgon kl 15:00!"
  );
  assert.deepEqual(result.actions.map(a => [a.quote, a.owner]), [
    ["Alex will send clips tomorrow", "staff"], ["Robin Berg will book the pitch today.", "manager"],
    ["Alex ska dela planen", "staff"], ["Robin ska ordna materialet.", "manager"],
  ]);
  assert.deepEqual(result.decisions, ["We agreed to use a new warm-up."]);
  assert.equal(result.bookings.length, 1);
  assert.equal(actionKey("  I’ll  prepare,  TODAY!"), actionKey("I'll prepare today."));
  assert.equal(actionKey("O\u0308va på försvar…"), actionKey("ÖVA PÅ FÖRSVAR."));
  assert.notEqual(actionKey("Run 1.5 km"), actionKey("Run 15 km"));
  assert.notEqual(actionKey("Visa två mål"), actionKey("Visa två mal"));
});

test("Suggestions, questions, conditions and negations are never confirmed actions or bookings", () => {
  const { actions, decisions, bookings } = parse(
    "We could meet again tomorrow.", "We won't meet again at 14:30.",
    "My suggestion is that Alex will present the update.",
    "Robin will attend if time allows.", "We haven't decided when we meet.",
    "Will Alex prepare the review?", "Let's meet again tomorrow at 15:00.",
    "Vi ska inte boka hallen.", "Vi ses kanske i morgon.",
    "Jag föreslår att Robin ska skriva rapporten.", "Vi ses om vi hinner.",
    "Vi är inte överens om övningen.", "Ska vi ses i dag?"
  );
  assert.deepEqual({ actions, decisions, bookings }, { actions: [], decisions: [], bookings: [] });
});

test("Unclear, conflicting, past or impossible dates need explicit review", () => {
  const result = parse(
    "Alex will share it next Friday.", "Robin ska boka hallen nästa måndag.",
    "Alex will prepare by 31 February 2027.", "Robin ska ordna planen 12 augusti.",
    "Jag skickar videon 25 augusti eller 28 augusti.",
    "Alex will send the video tomorrow or later.",
    "Robin ska skriva rapporten 2026-08-16 på tisdag.",
    "I will send the clips the day after tomorrow."
  );
  assert.equal(result.actions.length, 8);
  assert.ok(result.actions.every(a => a.dueDate === ""));
  const { bookings } = parse("Vi ses i morgon kl 14:00 eller 15:00.", "We meet again on 2026-08-21 at 2:30 pm.");
  assert.equal(bookings[0].time, "");
  assert.equal(bookings[1].date, "2026-08-21");
  assert.equal(bookings[1].time, "14:30");
});
