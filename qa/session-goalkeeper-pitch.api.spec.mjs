import { test, expect } from "@playwright/test";
import {
  goalkeeperInkColors, goalkeeperMarkLimit, goalkeeperPitches, goalkeeperStrokeTools, isValidGoalkeeperDiagram, renderGoalkeeperPitch,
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
  expect(defaultPitch).toContain("clip-path:polygon");
  expect(defaultPitch).not.toContain("session-goal-posts");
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

test("GK equipment, strokes and labels keep their settings alongside legacy marks", () => {
  const equipment = ["pole", "miniGoal", "dummy", "gate"].map((type) => ({ ...server, type }));
  const routes = goalkeeperStrokeTools.map((type) => ({ ...arrow, type, color: "red", size: 3 }));
  const pen = { type: "freehand", x: 12, y: 15, points: [{ x: 21, y: 25 }, { x: 50, y: 32 }] };
  const label = { type: "text", x: 0, y: 100, color: "yellow", text: "A & B <script>alert(1)</script>" };
  const marks = [server, player, arrow, ...equipment, ...routes, pen, label];
  expect(goalkeeperStrokeTools).toEqual(["arrow", "pass", "run", "shot", "line", "zone", "circle"]);
  expect(isValidGoalkeeperDiagram(box(marks))).toBe(true);
  for (const color of Object.keys(goalkeeperInkColors)) {
    const svg = renderGoalkeeperPitch(box([{ ...pen, size: 1, color }]));
    expect(svg).toContain(goalkeeperInkColors[color]);
    expect(svg).toContain('stroke-width="3"');
  }
  const svg = renderGoalkeeperPitch(box(marks));
  expect(svg).not.toContain("<script>");
  expect(svg).toContain("A &amp; B &lt;script&gt;alert(1)&lt;/script&gt;");
  expect(svg).not.toMatch(/NaN|undefined|Infinity|data-gk-mark-index/);
  expect(svg).toContain('stroke-width="9"');
  expect(svg).toContain('stroke-dasharray="13 13"');
  expect(svg).toContain("<ellipse");
});

test("only bounded, typed drawing details can be stored or interpolated into GK diagrams", () => {
  const pen = { type: "freehand", x: 10, y: 20 };
  const point = { x: 22, y: 20 };
  const label = { ...pen, type: "text", text: "L".repeat(32) };
  expect(isValidGoalkeeperDiagram(box([label, { ...pen, points: Array(100).fill(point) }]))).toBe(true);
  const invalid = [
    { ...server, color: "blue" }, { ...player, size: 1 }, { ...label, size: 2 },
    { ...arrow, type: "line", text: "test" }, { ...arrow, type: "zone", y2: -1 },
    ...["", 42, " A", "Z ", "X".repeat(33), "C\nB", "Z\u0000Y", "C\u202eB"].map((text) => ({ ...label, text })),
    ...["constructor", "__proto__", ["red"], '"><script>', "black", null].map((color) => ({ ...arrow, color })),
    ...[0, 1.5, "2", 4, NaN, null].map((size) => ({ ...arrow, size })),
    ...[null, [], Array(1), [null], Array(101).fill(point), [{ ...point, z: 3 }], [{ ...point, x: 120 }],
      [{ ...point, x: "0" }], [{ ...point, y: Infinity }]].map((points) => ({ ...pen, points })),
  ];
  for (const mark of invalid) {
    expect(isValidGoalkeeperDiagram(box([mark]))).toBe(false);
    expect(renderGoalkeeperPitch(box([mark]))).toContain("0 markers");
  }
});

test("GK shape outlines are interactive behind equipment with their original indices", () => {
  const marks = [server, { ...arrow, type: "zone" }, { ...arrow, type: "circle" }];
  const svg = renderGoalkeeperPitch(box(marks), { interactive: true });
  expect([...svg.matchAll(/data-gk-mark-index="(\d+)"/g)].map((m) => m[1])).toEqual(["1", "2", "0"]);
  expect(svg).toMatch(/<rect [^>]*fill-opacity="\.16" pointer-events="stroke"/);
  expect(svg).toMatch(/<ellipse [^>]*fill-opacity="\.16" pointer-events="stroke"/);
});
