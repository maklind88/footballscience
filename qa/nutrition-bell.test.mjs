import assert from "node:assert/strict";
import test from "node:test";
import { createNutritionBell } from "../src/modules/platform/nutrition-bell.mjs";
import { isUnreadNotice } from "../src/modules/home/home-notifications.mjs";

function setup() {
  const user = { id: "staff", role: "performance", teamId: "team-ncc-first", status: "active" };
  const team = { id: "team-north-carolina-courage" };
  const state = { granted: true, actor: user.id, opened: [], changes: 0 };
  const win = new EventTarget();
  win.platformAuthStore = { getCurrentUser: () => ({ id: state.actor }), isDevMode: () => state.preview };
  win.addEventListener("platform:open-nutrition", event => state.opened.push(event.detail));
  const api = {
    doc: { defaultView: win }, getTeam: () => team, getUser: () => user, getActive: () => "nutrition",
    getWorkspaces: () => state.granted ? [{ id: "nutrition" }] : [],
  };
  const bell = createNutritionBell({
    api, scope: () => JSON.stringify([user.id, team.id]), onChange: () => state.changes++,
  });
  const row = { id: "request", playerId: "private", date: "2027-01-06", week: "2027-01-04", text: "secret" };
  const send = changes => win.dispatchEvent(new CustomEvent("platform:nutrition-notices", {
    detail: { actorId: "staff", teamId: "team-north-carolina-courage", rows: [row], ...changes },
  }));
  return { state, team, user, win, bell, row, send };
}

test("Unread requests stay private, deduplicate and open only by ID while Nutrition is already active", () => {
  const { state, bell, row, send } = setup();
  send({ rows: [row, row, null] });
  send();
  assert.equal(state.changes, 1);
  assert.equal(bell.rows().length, 1);
  const [item] = bell.rows();
  assert.equal(item.sticky, true);
  assert.equal(isUnreadNotice(item), true);
  assert.match(item.detail, /6 Jan 2027/);
  assert.doesNotMatch(JSON.stringify(item), /private|secret/);
  bell.open("missing");
  assert.deepEqual(state.opened, []);
  bell.open(row.id);
  assert.deepEqual(state.opened, [{ id: row.id }]);
  assert.equal(bell.rows().length, 1);
  send({ rows: [] });
  bell.open(row.id);
  assert.deepEqual(bell.rows(), []);
  assert.equal(state.opened.length, 1);
  assert.equal(state.changes, 2);
});

test("Unassigned staff, mismatched or late sessions, and wrong teams cannot publish bell items", () => {
  const { state, user, bell, send } = setup();
  state.granted = false;
  send();
  state.granted = true;
  send({ actorId: "other" });
  send({ teamId: "other" });
  state.preview = true;
  send();
  state.preview = false;
  state.actor = "stale";
  send();
  assert.equal(state.changes, 0);
  state.actor = user.id;
  user.teamId = "specific-team";
  send();
  assert.deepEqual(bell.rows(), []);
  send({ teamId: user.teamId });
  assert.equal(bell.rows().length, 1);
});

test("Scope changes, page exit and grant revocation invalidate pending requests before activation", () => {
  for (const revoke of [
    ({ state }) => state.granted = false,
    ({ state }) => state.actor = "other",
    ({ user }) => user.clubId = "different",
    ({ user }) => user.role = "coach",
    ({ team }) => team.id = "other",
    ({ win }) => win.dispatchEvent(new Event("pagehide")),
  ]) {
    const f = setup();
    f.send();
    assert.equal(f.bell.rows().length, 1);
    revoke(f);
    f.bell.open(f.row.id);
    assert.deepEqual(f.state.opened, []);
    assert.deepEqual(f.bell.rows(), []);
  }
});
