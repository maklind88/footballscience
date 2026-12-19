import assert from "node:assert/strict";
import test from "node:test";
import { reminderSeason } from "../src/modules/season-review/navigation.mjs";

const target = { id: "next" };
const scope = { teamId: "team", clubId: "club" };
const date = { id: "a", seasonId: target.id, dueDate: "2027-02-15" };
const match = { id: "b", seasonId: target.id, dueDate: "", nextMatch: 10 };
const model = {
  ...scope, seasons: [{ id: "home" }, target],
  followUps: [{ ...date, status: "open" }, { ...match, status: "open", cadence: "matches-5" }],
};

test("A private reminder targets only the same open occurrence in its own team and season", () => {
  assert.equal(reminderSeason(model, { ...scope, ...date }), target);
  assert.equal(reminderSeason(model, { ...scope, ...match }), target);
  for (const stale of [
    undefined, { ...date }, { ...scope, ...date, teamId: "other" }, { ...scope, ...date, clubId: "other" },
    { ...scope, ...date, seasonId: "home" }, { ...scope, ...date, dueDate: "2027-02-08" },
    { ...scope, ...match, nextMatch: 5 }, { ...scope, ...match, id: "missing" },
  ]) assert.equal(reminderSeason(model, stale), undefined);
  const closed = { ...model, followUps: [{ ...date, status: "closed" }] };
  assert.equal(reminderSeason(closed, { ...scope, ...date }), undefined);
  assert.equal(reminderSeason({ ...model, seasons: [] }, { ...scope, ...date }), undefined);
});
