import assert from "node:assert/strict";
import test from "node:test";
import { teamCoversScoutingDraft } from "../src/core/scouting-review-coverage.mjs";
import { cloneScoutingState } from "../src/modules/scouting/scouting-state.mjs";

const hashString = value => "fixture-" + value;
const snapshot = { recordId: "a", name: "QA A" };
const additions = {
  nationalityCode: "SE", nationalityLabel: "Sweden", dateOfBirth: "2000-01-01", height: "176", weight: "70",
  bestRole: "GK", summary: "Synthetic", facts: [{ label: "Test", value: "1" }], metrics: [{ id: "m" }],
};
function fixture() {
  const local = cloneScoutingState({
    comparisonLab: { playerIds: ["a"] }, favoriteRecordIds: ["a", "b"],
    lists: [{ id: "list", name: "QA", recordIds: ["a", "b"] }],
    reports: [{ title: "Report", summary: "Keep" }],
    playerSnapshots: { a: snapshot, b: { recordId: "b", name: "QA B" } },
    shadowXi: { slots: { gk: ["a", "b"] } },
  });
  local.databaseFilters.countries = ["DK"];
  const draft = structuredClone(local);
  draft.profileTab = "reports";
  draft.profileRoleProfileId = "a";
  const team = structuredClone(local);
  team.activeTab = "database";
  team.marketIntel = {};
  team.comparisonLab.playerIds[1] = "b";
  team.shadowXi.boards[0].updatedAt = "2026-12-25T02:33:55.000Z";
  Object.assign(team.databaseFilters, { query: "GK", season: "2026", metricId: "g", metricIds: ["g"] });
  delete team.databaseFilters.countries;
  Object.assign(team.playerSnapshots.a, additions);
  return { local, team, draft };
}

function copy({ local, team, draft }) {
  const raw = JSON.stringify(local), pendingValue = JSON.stringify(draft);
  const registered = pendingValue ?? raw;
  return { raw, team: JSON.stringify(team), pendingValue, entry: { size: registered.length, hash: hashString(registered) } };
}
const covers = state => teamCoversScoutingDraft(copy(state), hashString);

test("checks both drafts against the team without modifying copies or consulting either base", () => {
  const input = copy(fixture());
  assert.notEqual(input.raw, input.pendingValue);
  Object.freeze(input.entry);
  Object.defineProperties(input, {
    original: { get() { throw Error("not evidence"); } },
    baseCandidate: { get() { throw Error("not evidence"); } },
  });
  Object.freeze(input);
  assert.equal(teamCoversScoutingDraft(input, hashString), true);
});

test("uses the raw bytes if no separate registered draft exists, including an older view", () => {
  const { local, team } = fixture();
  assert.equal(covers({ local, team: local }), true);
  assert.equal(covers({ local, team }), true);
  const input = copy({ local, team });
  assert.equal(teamCoversScoutingDraft({ ...input, pendingValue: null }, hashString), true);
  assert.equal(teamCoversScoutingDraft({ ...input, pendingValue: "" }, hashString), false);
});

test("requires the size and hash for the actual registered string, never a different copy", () => {
  const state = fixture();
  const input = copy(state);
  for (const entry of [undefined, {}, { ...input.entry, size: String(input.entry.size) },
    { ...input.entry, size: input.entry.size + 1 }, { ...input.entry, hash: "other" },
    copy({ ...state, draft: undefined }).entry]) {
    assert.equal(teamCoversScoutingDraft({ ...input, entry }, hashString), false);
  }
  assert.equal(teamCoversScoutingDraft(input, () => { throw Error("unavailable"); }), false);
});

for (const source of ["local", "draft"]) {
  test("preserves all decisions and unknown fields from " + source, () => {
    const edits = [
      state => state.lists[0].recordIds.reverse(),
      state => state.reports[0].summary = "Changed",
      state => state.savedViews.push({ filters: { query: "keep" } }),
      state => state.favoriteRecordIds.reverse(),
      state => state.myTeam.slots.gk = ["b"],
      state => state.shadowXi.boards[0].slots.gk.reverse(),
      state => state.shadowXi.boards[0].createdAt = "2020-01-01T01:01:11Z",
      state => state.shadowXi.boards[0].updatedAt = "not-a-time",
      state => state.shadowXi.boards[0].meta.updatedAt = "2020-01-01T01:01:11Z",
      state => state.comparisonLab.playerIds[0] = "c",
      state => state.comparisonLab.playerIds[1] = "c",
      state => state.comparisonLab.playerIds.push(""),
      state => state.comparisonLab.metricId = "x",
      state => state.databaseFilters.league = "L",
      state => state.databaseFilters.countries = [{ choice: "DK" }],
      state => state.selectedRecordId = "b",
      state => state.marketIntel = { a: "Keep" },
      state => state.additional = { data: "Keep" },
      state => state.constructor = "Keep",
      state => Object.defineProperty(state, "__proto__", { enumerable: true, value: "Keep" }),
    ];
    for (const change of edits) {
      const state = fixture();
      change(state[source]);
      assert.equal(covers(state), false, change.toString());
    }
  });
}

test("never removes players, changes existing data or accepts unrecognised team additions", () => {
  for (const edit of [
    team => delete team.playerSnapshots.a,
    team => team.playerSnapshots.c = { recordId: "c" },
    team => team.playerSnapshots.a.name = "Changed",
    team => team.playerSnapshots.a.updatedAt = "2020-01-01T01:01:11Z",
    team => team.playerSnapshots.a.observation = "New",
    team => team.playerSnapshots.a.metrics = "not an array",
    team => team.marketIntel.a = "New",
    team => team.other = [],
    team => team.comparisonLab.playerIds[0] = "",
    team => team.comparisonLab.playerIds.reverse(),
    team => team.comparisonLab.playerIds[1] = " ",
    team => team.shadowXi.boards.push({ ...team.shadowXi.boards[0], id: "extra" }),
  ]) {
    const state = fixture();
    edit(state.team);
    assert.equal(covers(state), false, edit.toString());
  }
  for (const key of Object.keys(additions)) {
    const state = fixture();
    state.draft.playerSnapshots.a[key] = Array.isArray(additions[key]) ? [] : "previous";
    assert.equal(covers(state), false, key);
  }
});

test("existing player details and market records must match exactly, including sequence", () => {
  const { team } = fixture();
  team.marketIntel = { a: { notes: ["one", "two"] } };
  const local = structuredClone(team);
  assert.equal(covers({ local, team }), true);
  team.marketIntel.a.notes.reverse();
  assert.equal(covers({ local, team }), false);
  delete team.marketIntel;
  assert.equal(covers({ local, team }), false);
  local.marketIntel = {};
  assert.equal(covers({ local, team }), false);
});

test("invalid JSON, missing structure and corrupt copies fail closed without throwing", () => {
  for (const bad of [null, {}, [], { lists: [], reports: [] }, "text", 0]) {
    assert.equal(covers({ local: bad, team: bad }), false);
  }
  for (const key of ["reports", "comparisonLab", "playerSnapshots", "shadowXi", "myTeam", "lists"]) {
    const { local } = fixture();
    delete local[key];
    assert.equal(covers({ local, team: local }), false);
  }
  const input = copy(fixture());
  for (const key of ["raw", "pendingValue", "team"]) {
    for (const value of ["{bad", "null", "{}"] ) {
      const registered = key === "pendingValue" ? value : input.pendingValue;
      const entry = { size: registered.length, hash: hashString(registered) };
      assert.equal(teamCoversScoutingDraft({ ...input, [key]: value, entry }, hashString), false);
    }
  }
  assert.equal(teamCoversScoutingDraft(null, hashString), false);
});
