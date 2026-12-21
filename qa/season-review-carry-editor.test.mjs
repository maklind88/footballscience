import assert from "node:assert/strict";
import test from "node:test";
import { carryPreviewChoice, renderCarryPicker } from "../src/modules/season-review/carry-editor.mjs";

const candidate = {
  key: "selection-01", title: "Press <together>", detail: "Plan & review",
  history: [{ action: "Prior private check-in" }],
};
const fields = cadence => ({
  cadence: { value: cadence }, dueDate: { value: "2032-02-29" },
  intervalDays: { valueAsNumber: 8 }, firstMatch: { valueAsNumber: 15 },
});

test("A private carry picker identifies the selected seasons without disclosing other data or preselecting entries", () => {
  const state = { season: { label: "My <season>" }, model: { reflections: [{ text: "Unrelated note" }] } };
  const target = { label: "2031/32", startsOn: "2031-07-01", endsOn: "2032-06-30" };
  const html = renderCarryPicker(state, { target, candidates: [candidate] });
  assert.match(html, /Only you/);
  assert.match(html, /My &lt;season&gt;/);
  assert.match(html, /2031\/32/);
  assert.match(html, /1 Jul 2031 – 30 Jun 2032/);
  assert.match(html, /Press &lt;together&gt;/);
  assert.match(html, /Plan &amp; review/);
  assert.doesNotMatch(html, /<together>|selection-01|Prior private check-in|Unrelated note|<input[^>]+checked/);
  assert.match(html, /name="confirmed"[^>]+disabled/);
});

test("Carry preview and saved values use the same schedule even after editing hidden fields", () => {
  const form = fields("custom");
  const { html, item } = carryPreviewChoice(form, candidate);
  form.dueDate.value = "2032-04-19";
  form.intervalDays.valueAsNumber = 16;
  assert.deepEqual(item, { key: candidate.key, cadence: "custom", dueDate: "2032-02-29", intervalDays: 8 });
  assert.match(html, /New linked follow-up · 29 Feb 2032 · Every 8 days/);
  assert.match(html, /Press &lt;together&gt;/);
  assert.doesNotMatch(html, /<together>|Prior private check-in|selection-01/);
  for (const [cadence, label] of [["", "Once"], ["weekly", "Weekly"], ["fortnightly", "Every 2 weeks"], ["monthly", "Monthly"]]) {
    const preview = carryPreviewChoice(fields(cadence), candidate);
    assert.deepEqual(preview.item, { key: candidate.key, cadence, dueDate: "2032-02-29" });
    assert.ok(preview.html.includes("29 Feb 2032 · " + label));
  }
});

test("Match previews never carry a hidden calendar date or a custom interval", () => {
  const { html, item } = carryPreviewChoice(fields("matches-5"), { ...candidate, item: { status: "open" } });
  assert.deepEqual(item, { key: candidate.key, cadence: "matches-5", dueDate: "", firstMatch: 15 });
  assert.match(html, /Move open follow-up · After match 15 · Every 5 matches/);
  assert.doesNotMatch(html, /29 Feb|8 days/);
});
