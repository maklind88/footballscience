import assert from "node:assert/strict";
import test from "node:test";
import { extractPartB, parseDocument, renderDocument, validateImport } from "../src/modules/season-review/document.mjs";

const title = "# Del B – Sample 2031";
const example = [
  title, "", "## 1. North", "", "### 1.1 Maple", "- A **tall** leaf.", "- The *small* leaf.", "#### Cuttings",
  "> Roots & stems.", "", "### 1.2 Cedar", "1. First", "2. Second", "### 1.3 Ash", "Tree heights",
  "| Tree | Size |", "|---|---|", "| Cedar | 5 |", "| Ash | 8 |", "## 2. East", "Wind patterns.",
  "## Horizon", "### Rainfall", "## Choices", "### Grove", "- [ ] Count trees. Se 1.1–1.3.",
  "- [ ] Compare. Se 1.1, 1.3 och 2.", "- [ ] Water. Se Rainfall.", "- [ ] Keep. Se Horizon.", "",
].join("\n");

test("Only the exact source from the Part B title is eligible, including original line endings", () => {
  for (const body of [example, example.replaceAll("\n", "\r\n"), example.trimEnd()]) {
    assert.equal(extractPartB(body), body);
    assert.equal(extractPartB("\uFEFF# Preface\n## Del A – Guide\nRead this.\n---\n\n" + body), body);
  }
  for (const input of [null, {}, title, "", "## Intro", example.repeat(2), example + "## Del A\n",
    example + "# Preface", example + "\uFFFD", example + "\0", example + "x".repeat(150001)]) {
    assert.throws(() => extractPartB(input), /Part B/);
  }
});

test("Headings, stable source IDs and named and numbered references preserve the source context", () => {
  const { headings, areas, blocks, checklist, year } = parseDocument(example);
  assert.equal(year, "2031");
  assert.deepEqual(areas, ["1. North", "2. East"]);
  assert.equal(headings[2].text, "1.1 Maple");
  const quote = blocks.find(block => block.kind === "quote");
  assert.equal(quote.section, "1.1");
  assert.equal(quote.area, "1. North");
  assert.equal(quote.id, "b9");
  assert.equal(new Set(blocks.map(block => block.id)).size, blocks.length);
  assert.deepEqual(parseDocument(example.replaceAll("\n", "\r\n")).blocks, blocks);
  assert.deepEqual(checklist.map(item => item.references), [["1.1", "1.2", "1.3"], ["1.1", "1.3", "2"], ["Rainfall"], ["Horizon"]]);
});

test("Preview has no selectable controls and all links stay within the document", () => {
  const parsed = parseDocument(example);
  const html = renderDocument(parsed);
  assert.doesNotMatch(html, /<(?:input|button|form)\b/);
  assert.match(html, /<strong>tall<\/strong>/);
  assert.match(html, /<em>small<\/em>/);
  assert.match(html, /<blockquote [^>]*>Roots &amp; stems\./);
  assert.match(html, /<ol start="1">/);
  assert.match(html, /<th>Tree<\/th><th>Size<\/th>/);
  assert.match(html, /<td>Ash<\/td><td>8<\/td>/);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  for (const [, ref] of html.matchAll(/ href="([^"]+)"/g)) {
    assert.ok(ref.startsWith("#sr-block-") && ids.includes(ref.slice(1)));
  }
  for (const { id } of parsed.headings.slice(1)) assert.ok(html.includes('href="#sr-block-' + id + '"'));
  const selected = [parsed.checklist[0].id, parsed.tables[0].id];
  const active = renderDocument(parsed, { selectable: true, selected });
  assert.equal(active.match(/ checked>/g).length, 2);
  assert.equal(active.match(/data-sr-select=/g).length, parsed.blocks.length - parsed.headings.length);
  assert.deepEqual([...active.matchAll(/data-sr-select="(b\d+)" [^>]* checked>/g)].map(m => m[1]).sort(), selected.sort());
});

test("Imported syntax cannot turn into markup, links, attributes or external image loads", () => {
  const malicious = [
    title, '## 1. "><script>attack()</script>', '### 1.1 <iframe>', '<em><svg onload="attack()">',
    '- [ ] <img src="tracking">. Se 1.1.', '> **</strong><link rel="preload">**', '*<form>*',
    '| Printable | <script> |', '|---|---|', '| &lt; | </td><script> |', '[Open](javascript:attack())',
  ].join("\n");
  const html = renderDocument(parseDocument(malicious), { selectable: true });
  assert.doesNotMatch(html, /<(?:script|iframe|svg|link|img|form)\b|href="javascript:|<[^>]+ onload="/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /&amp;lt;/);
});

function completeExample() {
  return [title, ...Array.from({ length: 6 }, (_, i) => "## " + (i + 1) + ". Section " + (i + 1)),
    ...Array.from({ length: 78 }, (_, i) => "### Item " + i),
    ...Array.from({ length: 20 }, () => "| X | Y |\n|---|---|\n| A | B |\n"),
    ...Array.from({ length: 22 }, (_, i) => "- [ ] Suggestion " + i + ". Se 1.")].join("\n");
}

test("One-off import verifies the required structure and rejects incomplete or already checked lists", () => {
  const complete = completeExample();
  const parsed = validateImport(complete);
  assert.equal(parsed.tables.length, 20);
  assert.equal(parsed.checklist.length, 22);
  for (const input of ["# Instructions\n" + complete, complete.replace("## 1.", "## 6."), complete.replace("### Item", "Item"),
    complete.replace("|---|---|", "broken"), complete.replace("- [ ]", "- [x]"), complete.split("\n").slice(0, -1).join("\n")]) {
    assert.throws(() => validateImport(input), /Part B/);
  }
});
