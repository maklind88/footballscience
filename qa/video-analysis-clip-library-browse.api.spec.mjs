import { expect, test } from "@playwright/test";
import { createClipLibraryBrowseController } from "../src/modules/video-analysis/controllers/clipLibraryBrowseController.js";

function fixture(listClips) {
  let state = { clips: [{ id: "timeline" }], clipLibrary: { selectedClipIds: ["old"] } };
  const getState = () => state;
  const store = { getState, update: fn => { state = fn(state); } };
  return { getState, browser: createClipLibraryBrowseController({ store, listClips, canLoad: () => true, getWindow: () => globalThis }) };
}

test("training and match scopes intersect with multiple authors", async () => {
  const { browser, getState } = fixture(async () => ({ clips:[
    { id:"a", owner_id:"coach", event_type:"match" }, { id:"b", owner_id:"coach", event_type:"training" },
    { id:"c", owner_id:"other", event_type:"training" }, { id:"d", owner_id:"second", event_type:"training" },
  ] }));
  browser.load({ scope:"training", ownerId:["coach","second"] });
  await expect.poll(() => getState().clipLibrary.browse?.clips.map(c => c.id)).toEqual(["b","d"]);
  browser.load({ scope:"match" });
  await expect.poll(() => getState().clipLibrary.browse?.clips.map(c => c.id)).toEqual(["a"]);
});

test("clip library can continue past a batch with no matches without changing the timeline", async () => {
  const offsets = [];
  const { browser, getState } = fixture(async (query) => {
    offsets.push(query.offset);
    return query.offset < 1000 ? { clips: [], pageSize: 200 } : { clips: [{ id: "found" }], pageSize: 1 };
  });
  browser.load({ search: "old match" });
  await expect.poll(() => getState().clipLibrary.browse?.status).toBe("ready");
  expect(getState().clipLibrary.browse).toMatchObject({ clips: [], hasMore: true });
  browser.load({}, { more: true });
  await expect.poll(() => getState().clipLibrary.browse?.clips.map(clip => clip.id)).toEqual(["found"]);
  expect(offsets).toEqual([0, 200, 400, 600, 800, 1000]);
  expect(getState().clipLibrary.selectedClipIds).toEqual([]);
  expect(getState().clips).toEqual([{ id: "timeline" }]);
});

test("a newer clip library search ignores old results even when the response cannot be aborted", async () => {
  let finishOld;
  let oldSignal;
  const old = new Promise(resolve => { finishOld = resolve; });
  const { browser, getState } = fixture((query, { signal }) => {
    if (query.search === "old") { oldSignal = signal; return old; }
    return Promise.resolve({ clips: [{ id: "new" }], pageSize: 1 });
  });
  browser.load({ search: "old" });
  browser.load({ search: "new" });
  await expect.poll(() => getState().clipLibrary.browse?.clips.map(clip => clip.id)).toEqual(["new"]);
  expect(oldSignal.aborted).toBe(true);
  finishOld({ clips: [{ id: "old" }], pageSize: 1 });
  await old;
  expect(getState().clipLibrary.browse.clips.map(clip => clip.id)).toEqual(["new"]);
});
