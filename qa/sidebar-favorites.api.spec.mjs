import { expect, test } from "@playwright/test";
import { createPlatformNavigationRenderer } from "../src/modules/platform/navigation-renderer.mjs";
import { createSidebarFavorites } from "../src/modules/platform/sidebar-favorites.mjs";
import { createSidebarAccount } from "../src/modules/platform/sidebar-favorites-account.mjs";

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

test("Skunk Room cannot be promoted to the rail by a saved pin or recent shortcut", () => {
  const { model, create, keys } = fixture();
  const overflow = [...more, { id: "skunks", title: "Skunk Room" }];
  model.arrange(primary, overflow, "schedule");
  expect(model.toggle("scouting", items)).toBe(true);
  keys.set([...keys.keys()][0], JSON.stringify(["skunks"]));
  const restored = create();
  restored.arrange(primary, overflow, "skunks");
  const layout = restored.arrange(primary, overflow, "schedule");
  expect(layout.primaryWorkspaces).toEqual(primary);
  expect(layout.favorites.pins).toEqual([]);
  expect(layout.favorites.recent).toEqual([]);
  expect(restored.toggle("skunks", overflow)).toBe(false);
});

test("A saved Squad Room pin stays above newer favorites without duplicating the destination", () => {
  const { model, create } = fixture();
  const squad = { id: "player-profiles", title: "Squad Room" };
  const ordered = [squad, ...primary];
  model.arrange(ordered, more, "schedule");
  for (const id of [squad.id, "scouting", "staff"]) expect(model.toggle(id, [squad, ...items])).toBe(true);
  const layout = create().arrange(ordered, more, "scouting");
  expect(ids(layout.primaryWorkspaces)).toEqual([squad.id, "staff", "scouting", "schedule", "idp"]);
  expect(ids(layout.overflowWorkspaces)).not.toContain(squad.id);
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

function syncedFixture() {
  const local = fixture();
  const account = { pins: undefined, writes: [], offline: false };
  const readAccount = async owner => {
    if (account.offline) throw new Error("Offline");
    await account.beforeRead?.();
    return {
      pins: account.pins,
      async save(next, valid) {
        if (!valid()) throw new Error("Stale owner");
        account.writes.push([owner.userId, owner.teamId, next]);
        await account.beforeSave?.();
        account.pins = next;
      },
    };
  };
  const create = () => createSidebarFavorites({
    win: { localStorage: local.localStorage }, getCurrentUser: () => local.actor,
    getActiveTeam: () => local.team, readAccount,
  });
  return { ...local, account, create };
}

const layout = model => model.arrange(primary, more).favorites;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test("Initial pin import needs an absent account value and accessible local pins", async () => {
  const { model: legacy, account, create } = syncedFixture();
  layout(create());
  await settle();
  expect(account.writes).toEqual([]);
  layout(legacy);
  legacy.toggle("staff", items);
  const device = create();
  layout(device);
  await settle();
  await device.refresh();
  expect(account.writes).toEqual([["coach", "red", ["staff"]]]);
  account.pins = [];
  const second = create();
  layout(second);
  await settle();
  expect(layout(second).pins).toEqual([]);
  expect(account.writes).toHaveLength(1);
  expect(layout(create()).pins).toEqual([]);
});

test("Server pins are filtered before rendering and never grant access or write on navigation", async () => {
  const { account, create } = syncedFixture();
  account.pins = ["sdp", "unknown", "home", "staff", "staff", "scouting", "medical-team", "schedule"];
  const device = create();
  layout(device);
  await settle();
  expect(layout(device).pins).toEqual(["staff", "scouting", "medical-team"]);
  expect(account.writes).toEqual([]);
  expect(device.arrange(primary, [], "idp").favorites).toBeUndefined();
  expect(device.toggle("staff", items)).toBe(false);
});

test("Offline edits survive reload and reconcile with new remote pins without reviving stale pins", async () => {
  const { account, create } = syncedFixture();
  account.pins = ["schedule"];
  const first = create();
  layout(first);
  await settle();
  account.offline = true;
  first.toggle("scouting", items);
  await settle();
  expect(layout(first)).toMatchObject({ pins: ["scouting", "schedule"], syncFailed: true });
  const next = create();
  expect(layout(next).pins).toEqual(["scouting", "schedule"]);
  await settle();
  account.offline = false;
  account.pins = ["staff"];
  await next.refresh();
  expect(account.writes).toEqual([["coach", "red", ["scouting", "staff"]]]);
  expect(layout(next)).toMatchObject({ pending: false, syncFailed: false, pins: ["scouting", "staff"] });
});

test("Rapid edits while saving are delivered in order, including an unpin of the last favorite", async () => {
  const { account, create } = syncedFixture();
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const device = create();
  layout(device);
  await settle();
  account.beforeSave = () => wait;
  device.toggle("staff", items);
  await settle();
  device.toggle("staff", items);
  expect(account.writes).toHaveLength(1);
  release();
  await settle();
  expect(account.writes.map(row => row[2])).toEqual([["staff"], []]);
  expect(layout(device)).toMatchObject({ pending: false, pins: [] });
});

test("A delayed read cannot import another account's selections after a scope change", async () => {
  const { account, create, actor, team } = syncedFixture();
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  account.beforeRead = () => wait;
  const device = create();
  layout(device);
  device.toggle("staff", items);
  team.id = "other-team";
  actor.id = "other-account";
  layout(device);
  release();
  await settle();
  expect(layout(device).pins).toEqual([]);
  expect(account.writes).toEqual([]);
  device.toggle("scouting", items);
  await settle();
  expect(account.writes).toEqual([["other-account", "other-team", ["scouting"]]]);
});

test("The account adapter refuses mismatched or switched accounts and unconfirmed responses", async () => {
  const owner = { userId: "coach", teamId: "red" };
  let signedIn = "coach";
  const user = { id: "other", user_metadata: { fs_sidebar_v1_blue: ["idp"] } };
  const requests = [];
  const read = createSidebarAccount({
    platformAuthStore: {
      getCurrentUser: () => ({ id: signedIn }), getAccessToken: async () => "synthetic",
      getSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user } }) } }),
    },
    async fetch(url, options) {
      if (url === "/api/client-config") return Response.json({ ok: true, url: "https://qa.supabase.co", anonKey: "qa" });
      requests.push(JSON.parse(options.body));
      return Response.json(user);
    },
  });
  await expect(read(owner)).rejects.toThrow("Account changed");
  user.id = signedIn;
  const account = await read(owner);
  expect(account.pins).toBeUndefined();
  signedIn = "new-owner";
  await expect(account.save(["staff"], () => true)).rejects.toThrow("Account changed");
  expect(requests).toEqual([]);
  signedIn = "coach";
  await expect(account.save(["staff"], () => true)).rejects.toThrow("not confirmed");
  expect(requests).toEqual([{ data: { fs_sidebar_v1_red: ["staff"] } }]);
});
