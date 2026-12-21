import { expect, test } from "@playwright/test";
import { createGameSimulatorEngineStateProxy } from "../src/modules/game-simulator/engine-state-proxy.mjs";

test("simulator engines follow the current state when a snapshot replaces it", () => {
  const first = { elapsed: 0, running: true };
  let current = first;
  const state = createGameSimulatorEngineStateProxy(() => current);
  state.elapsed = 3;
  expect(first.elapsed).toBe(3);

  const marker = Symbol("marker");
  current = { elapsed: 7, [marker]: "new" };
  expect(state.elapsed).toBe(7);
  expect("running" in state).toBe(false);
  expect("elapsed" in state).toBe(true);
  expect(Reflect.ownKeys(state)).toEqual(["elapsed", marker]);
  expect({ ...state }).toEqual(current);
  state.elapsed = 8;
  expect(current.elapsed).toBe(8);
  expect(first.elapsed).toBe(3);
});

test("simulator engines tolerate absent state without retaining writes", () => {
  let current = null;
  const state = createGameSimulatorEngineStateProxy(() => current);
  state.elapsed = 3;
  expect(state.elapsed).toBeUndefined();
  expect("elapsed" in state).toBe(false);
  expect(Object.keys(state)).toEqual([]);
  current = { running: false };
  expect(Object.hasOwn(state, "elapsed")).toBe(false);
  expect({ ...state }).toEqual({ running: false });
});
