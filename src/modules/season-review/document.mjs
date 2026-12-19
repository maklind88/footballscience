// A deliberately small Markdown subset for the immutable season document.
// Block identifiers are line numbers in that version, independent of line endings.
// Never interpret links, HTML, image URLs, or other active content from the file.
const partTitle = /^# Del B [–—-] [^\n\r]+/gm;
const invalid = () => { throw new Error("Choose the original Season Review file with one complete Part B."); };

export function extractPartB(raw) {
  if (typeof raw !== "string" || raw.length > 150000 || /[\0\uFFFD]/.test(raw)) invalid();
  const source = raw.replace(/^\uFEFF/, "");
  const titles = [...source.matchAll(partTitle)];
  if (titles.length !== 1) invalid();
  const text = source.slice(titles[0].index);
  if (/^# /m.test(text.slice(1)) || /^#+ Del A\b/im.test(text) || !text.includes("\n## ")) invalid();
  return text;
}

function escape(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

const emphasis = /(\*{1,2})([^*\n]+)\1/g;
const plain = value => value.replace(emphasis, "$2");

function inline(value) {
  return escape(value).replace(emphasis, (_, stars, text) =>
    stars.length === 2 ? "<strong>" + text + "</strong>" : "<em>" + text + "</em>");
}

const columns = line => line.slice(1, -1).split("|").map(cell => cell.trim());
const isRow = line => line?.startsWith("|") && line.endsWith("|");

function readTable(lines, index) {
  const header = columns(lines[index]);
  const separator = columns(lines[index + 1]);
  if (header.length !== separator.length || !separator.every(cell => /^:?-{3,}:?$/.test(cell))) return null;
  const rows = [header];
  for (let i = index + 2; isRow(lines[i]); i++) {
    const cells = columns(lines[i]);
    if (cells.length !== header.length) return null;
    rows.push(cells);
  }
  return { kind: "table", rows, content: rows.map(row => row.join(" · ")).join("\n") };
}

function readLine(line, lines, index) {
  const heading = line.match(/^(#{1,4}) (.+)$/);
  if (heading) return { kind: "heading", level: heading[1].length, content: heading[2] };
  if (isRow(line) && isRow(lines[index + 1])) {
    const table = readTable(lines, index);
    if (table) return table;
  }
  if (line.startsWith("- [ ] ")) return { kind: "check", content: line.slice(6) };
  if (line.startsWith("- ")) return { kind: "list", content: line.slice(2) };
  if (line.startsWith("> ")) return { kind: "quote", content: line.slice(2) };
  const number = line.match(/^(\d{1,5})\. (.+)$/);
  if (number) return { kind: "ordered", number: Number(number[1]), content: number[2] };
  return { kind: "paragraph", content: line };
}

function linkReferences(block, targets, numbered) {
  block.references = [];
  const start = block.content.lastIndexOf(" Se ");
  if (start < 0) return;
  const text = block.content.slice(start + 4).replace(/\.$/, "");
  const refs = text.split(/, | och /);
  const result = new Set();
  for (const ref of refs) {
    if (targets.has(ref)) result.add(ref);
    else {
      const [from, to] = ref.split(/[–—-]/);
      const first = numbered.indexOf(from);
      const last = numbered.indexOf(to);
      if (first !== -1 && last > first) {
        for (const section of numbered.slice(first, last + 1)) result.add(section);
      }
    }
  }
  block.references = [...result];
}

export function parseDocument(text) {
  const lines = text.split(/\r?\n/);
  const areas = [], blocks = [], headings = [], checklist = [], tables = [];
  const targets = new Map();
  let area = "", section = "";
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    const block = readLine(line, lines, i);
    block.id = "b" + (i + 1);
    block.text = plain(block.content);
    if (block.kind === "heading") {
      const number = block.text.match(/^(\d+(?:\.\d+)*)\.? /)?.[1];
      if (block.level === 2) {
        area = number ? block.text : "";
        if (area) areas.push(area);
      }
      if (block.level <= 2 || number || (!area && block.level === 3)) section = number || block.text;
      if (!targets.has(section)) targets.set(section, block);
      headings.push(block);
    }
    if (block.kind === "table") {
      tables.push(block);
      i += block.rows.length;
    }
    if (block.kind === "check") checklist.push(block);
    blocks.push(Object.assign(block, { area, section }));
  }
  const numbered = [...targets.keys()].filter(ref => /^\d+(?:\.\d+)*$/.test(ref));
  const groups = [...new Set(checklist.map(item => item.section))];
  for (const block of checklist) {
    linkReferences(block, targets, numbered);
    if (groups.length === areas.length) block.area ||= areas[groups.indexOf(block.section)] || "";
  }
  const year = headings[0]?.text.match(/\b\d{4}\b/)?.[0] || "";
  return { areas, blocks, headings, checklist, tables, year };
}

// This one-off format is for the reviewed file only. Retain the exact input
// alongside a server-side content fingerprint, not a reconstructed text copy.
export function validateImport(text) {
  if (extractPartB(text) !== text) invalid();
  const parsed = parseDocument(text);
  const { headings, areas, tables, checklist, year } = parsed;
  if (!year || headings.length !== 85 || areas.length !== 6 || !areas.every((title, i) => title.startsWith((i + 1) + ". ")) ||
      tables.length !== 20 || checklist.length !== 22 || /^- \[[xX]\]/m.test(text)) invalid();
  return parsed;
}

// Keep the one-off Part B contract above for older servers. Future seasons
// can use a plain Markdown reflection or a combined file with a separate Part B.
export function extractSeasonOriginal(raw) {
  if (typeof raw !== "string" || raw.length > 150000 || /[\0\uFFFD]/.test(raw)) invalid();
  const source = raw.replace(/^\uFEFF/, "");
  const sections = [...source.matchAll(/^[ \t]*#[ \t]+(?:Del|Part)[ \t]+B\b[^\r\n]*/gim)];
  if (sections.length > 1) invalid();
  const text = sections.length ? source.slice(sections[0].index).trimStart() : source.trimStart();
  if (/^[ \t]*#+[ \t]+(?:Del|Part)[ \t]+A\b/im.test(text) || !/^# [^\s][^\r\n]*\r?\n/.test(text) ||
      /^[ \t]*#[ \t]/m.test(text.slice(1))) invalid();
  return text;
}

export function validateSeasonOriginal(text, season) {
  if (extractSeasonOriginal(text) !== text) invalid();
  const parsed = parseDocument(text);
  if (!parsed.blocks.some(b => b.kind !== "heading" && b.text.trim())) invalid();
  const years = [...parsed.headings[0].text.matchAll(/\b(?:19|20|21)\d{2}\b/g)].map(m => m[0]);
  if (years.length && !years.some(y => y >= season.startsOn.slice(0, 4) && y <= season.endsOn.slice(0, 4))) {
    throw new RangeError("The title year does not match this season.");
  }
  return parsed;
}

function contents(headings) {
  const chapters = [];
  for (const block of headings) {
    if (block.level <= 2 || !chapters.length) chapters.push({ block, children: [] });
    else chapters.at(-1).children.push(block);
  }
  const link = heading => '<a href="#sr-block-' + heading.id + '">' + escape(heading.text) + '</a>';
  const sections = chapters.filter(({ block }) => block.level !== 1);
  const entries = (sections.length ? sections : chapters).map(({ block, children }) =>
    '<li>' + link(block) + (children.length ? '<details><summary aria-label="Sections in ' + escape(block.text) +
      '"></summary><ol>' + children.map(h => '<li class="srd-level-' + h.level + '">' + link(h) + '</li>').join("") +
      '</ol></details>' : "") + '</li>');
  return '<nav id="sr-block-index" class="srd-index" aria-label="Contents" tabindex="-1">' +
    '<strong>Contents</strong><ol>' + entries.join("") + '</ol></nav>';
}

function tableContent(rows) {
  const cell = tag => item => "<" + tag + ">" + inline(item) + "</" + tag + ">";
  return '<div class="srd-scroll" tabindex="0" role="region" aria-label="Table"><table><thead><tr>' +
    rows[0].map(cell("th")).join("") + '</tr></thead><tbody>' +
    rows.slice(1).map(row => "<tr>" + row.map(cell("td")).join("") + "</tr>").join("") + '</tbody></table></div>';
}

function checkContent(block, targets) {
  if (!block.references.length) return inline(block.content);
  const start = block.content.lastIndexOf(" Se ") + 4;
  const suffix = block.content.slice(start);
  const body = suffix.replace(/\.$/, "").split(/(, | och |[–—-])/).map(part => {
    const target = block.references.includes(part) && targets.get(part);
    return target ? '<a href="#sr-block-' + target + '">' + escape(part) + '</a>' : escape(part);
  });
  return inline(block.content.slice(0, start)) + body.join("") + (suffix.endsWith(".") ? "." : "");
}

function blockHtml(block, selectable, selected, targets) {
  const { kind, level, id } = block;
  const tag = kind === "heading" ? "h" + level : kind === "table" ? "div"
    : kind === "quote" ? "blockquote" : ["list", "ordered", "check"].includes(kind) ? "li" : "p";
  const body = kind === "table" ? tableContent(block.rows) : kind === "check" ? checkContent(block, targets) : inline(block.content);
  const canSelect = selectable && kind !== "heading";
  const input = canSelect ? '<input type="checkbox" data-sr-select="' + id +
    '" aria-label="Select for follow-up · ' + escape(block.text.slice(0, 120)) + '"' + (selected.has(id) ? " checked" : "") + ">" : "";
  const top = level === 2 ? '<a href="#sr-block-index" aria-label="Back to contents" class="srd-top">↑</a>' : "";
  return "<" + tag + ' id="sr-block-' + id + '" tabindex="-1" class="srd-' + kind + (canSelect ? " srd-choose" : "") + '">' +
    input + body + top + "</" + tag + ">";
}

export function renderDocument(parsed, { selectable = false, selected = [] } = {}) {
  const selectedIds = new Set(selected);
  const targets = new Map();
  for (const heading of parsed.headings) {
    if (!targets.has(heading.section)) targets.set(heading.section, heading.id);
  }
  const html = [];
  let list = "";
  for (const block of parsed.blocks) {
    const group = ["ordered", "list", "check"].includes(block.kind) ? block.kind : "";
    if (list && group !== list) html.push(list === "ordered" ? "</ol>" : "</ul>");
    if (group && group !== list) html.push(group === "ordered"
      ? '<ol start="' + block.number + '">' : '<ul class="srd-' + group + 's">');
    list = group;
    html.push(blockHtml(block, selectable, selectedIds, targets));
  }
  if (list) html.push(list === "ordered" ? "</ol>" : "</ul>");
  return '<div class="sr-document">' + contents(parsed.headings) + '<article class="srd-body">' + html.join("") + '</article></div>';
}
