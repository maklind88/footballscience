import test from "node:test";
import assert from "node:assert/strict";
import { bodyMapVariant, setBodyMapVariant } from "../src/modules/wellness/body-map-preference.mjs";

test("only the current viewer's model preference persists and shared devices default to female", () => {
  let id = "staff-a";
  const store = new Map();
  const win = {
    platformAuthStore: { getCurrentUser: () => ({ id }) },
    localStorage: {
      getItem: key => store.get(key), setItem: (key, value) => store.set(key, value),
      removeItem: key => store.delete(key),
    },
  };
  assert.equal(bodyMapVariant(win), "female");
  assert.equal(setBodyMapVariant(win, id, "neutral"), true);
  assert.deepEqual([...store.values()], ["neutral"]);
  id = "staff-b";
  assert.equal(bodyMapVariant(win), "female");
  assert.equal(setBodyMapVariant(win, "staff-a", "neutral"), false);
  assert.equal(setBodyMapVariant(win, id, "unknown"), false);
  id = "staff-a";
  assert.equal(bodyMapVariant(win), "neutral");
  assert.equal(setBodyMapVariant(win, id, "female"), true);
  assert.equal(store.size, 0);
  Object.defineProperty(win, "localStorage", { get() { throw Error("Storage blocked"); } });
  assert.equal(bodyMapVariant(win), "female");
  assert.equal(setBodyMapVariant(win, id, "neutral"), false);
});
