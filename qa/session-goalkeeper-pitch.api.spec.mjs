import { test, expect } from "@playwright/test";
import {
  goalkeeperMarkLimit, goalkeeperPitches, isValidGoalkeeperDiagram, renderGoalkeeperPitch,
} from "../src/modules/session-planner/session-goalkeeper-pitch.mjs";

const server = { type: "server", x: 0, y: 100 };
const player = { type: "player", number: "11", x: 73.5, y: 64 };
const arrow = { type: "arrow", x: 50, y: 80, x2: 51, y2: 20 };
const box = (marks) => ({ pitch: "box", marks });

test("GK exercise diagrams accept only the supported pitch, bounded coordinates and tool fields", () => {
  const marks = [server, player, arrow, ...["keeper", "ball", "cone"].map((type) => ({ type, x: 50, y: 50 }))];
  for (const { id } of goalkeeperPitches) expect(isValidGoalkeeperDiagram({ pitch: id, marks })).toBe(true);
  expect(isValidGoalkeeperDiagram(box(Array(goalkeeperMarkLimit).fill(server)))).toBe(true);
  for (const value of [
    null, { pitch: "grass" }, { pitch: "other", marks }, { ...box(marks), html: "" },
    box(Array(goalkeeperMarkLimit + 1).fill(server)), box(Array(1)), box([null]),
    box([{ ...server, type: "custom" }]), box([{ ...server, number: "7" }]),
    box([{ ...server, x: -1 }]), box([{ ...server, y: "5" }]), box([{ ...arrow, y2: 101 }]),
    box([{ ...arrow, x2: NaN }]), box([{ ...arrow, x: Infinity }]),
  ]) expect(isValidGoalkeeperDiagram(value)).toBe(false);
  for (const number of [0, 9, "0", "01", "7.5", "100", "9<script>"]) {
    const diagram = box([{ ...player, number }]);
    expect(isValidGoalkeeperDiagram(diagram)).toBe(false);
    expect(renderGoalkeeperPitch(diagram)).not.toContain("<script>");
  }
});

test("the diagram draws a zoomed penalty area by default, a full half or unmarked grass", () => {
  const defaultPitch = renderGoalkeeperPitch();
  expect(defaultPitch).toContain('data-gk-pitch="box"');
  expect(defaultPitch).toContain("pitch-goal-reference.png");
  expect(defaultPitch).toContain("A9.15 9.15");
  expect(defaultPitch).not.toContain('width="65"');
  const half = renderGoalkeeperPitch({ pitch: "half", marks: [] });
  expect(half).toContain('width="65" height="52.5"');
  expect(half).toContain("pitch-goal-reference.png");
  const grass = renderGoalkeeperPitch({ pitch: "grass", marks: [] });
  expect(grass).not.toMatch(/<image|<path|<circle/);
});

test("GK pitch keeps visible role labels and reserves indexed hit targets for editing", () => {
  const diagram = box([server, player, arrow, { type: "keeper", x: 50, y: 26 }]);
  const preview = renderGoalkeeperPitch(diagram);
  for (const label of ["S", "GK", "11"]) expect(preview).toContain(`>${label}</text>`);
  expect(preview).not.toContain("data-gk-mark-index");
  const editor = renderGoalkeeperPitch(diagram, { interactive: true });
  expect([...editor.matchAll(/data-gk-mark-index="(\d+)"/g)].map((m) => m[1])).toEqual(["0", "1", "2", "3"]);
});
