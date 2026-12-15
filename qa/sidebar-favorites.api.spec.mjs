import { expect, test } from "@playwright/test";
import { createPlatformNavigationRenderer } from "../src/modules/platform/navigation-renderer.mjs";
import { createSidebarFavorites } from "../src/modules/platform/sidebar-favorites.mjs";

const primary = ["schedule", "idp", "medical-team", "analysis-room"].map(id => ({ id, title: id }));
const more = ["scouting", "staff", "sdp", "game-model"].map(id => ({ id, title: id }));
const items = [...primary, ...more];
const ids = list => list.map(item => item.id);

function fixture() {
  const keys = new Map();
  const actor = { id: "coach" };
  const team = { id: "red" };
  const localStorage = { getItem: k => keys.get(k), setItem: (k, v) => keys.set(k, v) };
  const create = () => createSidebarFavorites({
    win: { localStorage }, getCurrentUser: () => actor, getActiveTeam: () => team,
  });
  return { model: create(), keys, actor, team, localStorage, create };
}

test("Sidebar pins keep one canonical trigger, promote up to three items and preserve displaced destinations", () => {
  const { model } = fixture();
  model.arrange(primary, more, "schedule");
  for (const id of ["scouting", "medical-team", "game-model"]) expect(model.toggle(id, items)).toBe(true);
  expect(model.toggle("staff", items)).toBe(false);
  const layout = model.arrange(primary, more, "scouting");
  expect(ids(layout.primaryWorkspaces)).toEqual(["game-model", "medical-team", "scouting", "schedule"]);
  expect(ids(layout.overflowWorkspaces)).toEqual(["idp", "analysis-room", "staff", "sdp"]);
  expect(ids(layout.favorites.recent)).toEqual(["schedule"]);
  const renderer = createPlatformNavigationRenderer();
  const html = renderer.renderWorkspaceList({ ...layout, isPlatformNav: true, activeWorkspaceId: "idp" });
  expect(html).toContain("platform-nav-more-trigger is-active");
  expect(html).toContain('data-sidebar-pin="scouting"');
  expect(html).not.toContain('data-sidebar-pin="sdp"');
  for (const { id } of items) expect(html.split('data-open-workspace="' + id + '"')).toHaveLength(2);
  for (const id of layout.favorites.pins) expect(model.toggle(id, items)).toBe(true);
  expect(model.arrange(primary, more).primaryWorkspaces).toEqual(primary);
});

test("Sidebar defaults survive malformed storage and account, team or access changes", () => {
  const { model, actor, team, create, keys } = fixture();
  model.arrange(primary, more, "scouting");
  expect(model.toggle("scouting", items)).toBe(true);
  expect(model.toggle("sdp", items)).toBe(false);
  expect(model.toggle("private", items)).toBe(false);
  expect(create().arrange(primary, more).favorites.pins).toEqual(["scouting"]);
  expect(model.arrange(primary, more.slice(1), "schedule").favorites).toMatchObject({ pins: [], recent: [] });
  team.id = "blue";
  expect(model.arrange(primary, more).favorites.pins).toEqual([]);
  team.id = "red";
  actor.id = "other";
  expect(model.arrange(primary, more).favorites.pins).toEqual([]);
  actor.id = "coach";
  const key = [...keys.keys()][0];
  keys.set(key, JSON.stringify(["sdp", "private", "idp", "idp", "medical-team"]));
  expect(create().arrange(primary, more).favorites.pins).toEqual(["idp", "medical-team"]);
  keys.set(key, "invalid");
  expect(create().arrange(primary, more).favorites.pins).toEqual([]);
  expect(create().arrange(primary, []).favorites).toBeUndefined();
});

test("Blocked storage leaves navigation functional and a stale scope cannot update another user's favorites", () => {
  const { model, localStorage, actor } = fixture();
  localStorage.getItem = localStorage.setItem = () => { throw new Error("Storage unavailable"); };
  model.arrange(primary, more);
  expect(model.toggle("scouting", items)).toBe(true);
  expect(model.arrange(primary, more).primaryWorkspaces[0].id).toBe("scouting");
  actor.id = "other";
  expect(model.toggle("scouting", items)).toBe(false);
  expect(model.arrange(primary, more).primaryWorkspaces).toEqual(primary);
});
