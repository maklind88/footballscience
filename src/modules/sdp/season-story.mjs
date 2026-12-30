import { displayDate, e } from "./ui.mjs";
import { voiceEntries } from "./staff-voice.mjs";

// Only approved categories of formal data can be selected. No document/DOM cloning.
export function storySections(plan, groups, includes) {
  const sections = [];
  function add(label, items, optIn = false) {
    if (!items.length) return;
    sections.push({ label, entries: items.map(({ text, caption, date }, i) => ({
      text, caption: [caption, date && displayDate(date)].filter(Boolean).join(" · "),
      key: sections.length + "-" + i, checked: !optIn && i === 0,
    })) });
  }
  const profile = plan.profile || {};
  const about = (label, text) => { if (text) add(label, [{ text, caption: "Current profile" }], true); };
  about("Professional ambitions", profile.ambitions);
  about("Super strengths", profile.strengths);
  const collected = n => groups.flatMap(g => g.fields[n].map(v => ({ ...v, caption: g.name })))
    .sort((a,b) => b.date.localeCompare(a.date));
  add("Where we started", collected(0));
  add("Key development moments", plan.history.filter(h => includes(h.date) && ["Milestone", "Completed"].includes(h.type))
    .reverse().map(h => ({ date: h.date, text: h.title, caption: h.type === "Completed" ? "Focus archived" : "Milestone" })));
  add("What we tried", collected(1));
  add("Experiments & discoveries", collected(3));
  add("Evidence of change", collected(2));
  add("In their own words", voiceEntries(plan, includes).map(v =>
    ({ date: v.date, text: "“" + v.text + "”", caption: v.question })), true);
  add("Looking ahead", collected(4));
  return sections;
}

export function storyPicker(sections) {
  if (!sections.length) return "";
  return `<div data-story>
    <button type="button" data-story-action="select">Review PDF</button>
    <div data-selection hidden>
      <h3>Season Story</h3>
      <small>Only the name, period and selected entries will appear. Your own drafts, leadership reflections and files are excluded.</small>
      ${sections.map(s => `<fieldset><legend>${e(s.label)}</legend>
        ${s.entries.map(v => `<label class="sd-check"><input type="checkbox" data-entry="${v.key}" ${v.checked ? "checked" : ""}>
          <span><small>${e(v.caption)}</small>${e(v.text)}</span></label>`).join("")}</fieldset>`).join("")}
      <div class="sd-tools"><button type="button" data-story-action="cancel">Back</button>
        <button type="button" class="primary" data-story-action="preview">Preview selection</button></div>
    </div>
    <div data-preview hidden></div>
  </div>`;
}

const printStyles = `
  @page { size: A4; margin: 17mm 17mm 18mm; @bottom-left { content:"FOOTBALL SCIENCE    /    STAFF DEVELOPMENT"; font: 8pt Arial; color:#536583; }
    @bottom-right { content:counter(page); font: 9pt Arial; color:#294164; } }
  * { box-sizing:border-box; }
  body { margin:0; font:11pt/1.5 Arial, sans-serif; color:#172c47; overflow-wrap:anywhere; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  header { border-top:5px solid #2266ba; padding:13pt 0 11pt; border-bottom:1px solid #abbcd2; break-inside:avoid; }
  header div { display:flex; justify-content:space-between; gap:1rem; flex-wrap:wrap; }
  b, small { font-size:9pt; color:#4e637f; }
  b { font-weight:bold; color:#1059a8; letter-spacing:.1em; text-transform:uppercase; }
  h1 { font-size:26pt; line-height:1.1; margin:11pt 0 0; letter-spacing:-.04em; }
  h2 { margin:11pt 0 2pt; font-size:14pt; letter-spacing:-.02em; break-after:avoid; }
  article { margin:0 0 5pt; break-inside:avoid; }
  article small { break-after:avoid; display:block; }
  p { margin:2pt 0 0; white-space:pre-wrap; orphans:3; widows:3; }
  @media screen { body { padding: clamp(12px, 4vw, 30px); background:white; } }
`;

export function storyDocument(name, period, sections, selected) {
  const blocks = sections.map(s => {
    const entries = s.entries.filter(v => selected.has(v.key));
    if (!entries.length) return "";
    return `<section><h2>${e(s.label)}</h2>${entries.map(v =>
      `<article><small>${e(v.caption)}</small><p>${e(v.text)}</p></article>`).join("")}</section>`;
  }).join("");
  if (!blocks) return "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Season Story</title>
    <style>${printStyles}</style></head><body>
    <header><div><b>Football Science / Season Story</b><small>${e(period)}</small></div><h1>${e(name)}</h1></header>
    ${blocks}</body></html>`;
}

export function bindStory(el, getSections) {
  el.addEventListener("click", event => {
    const control = event.target.closest("[data-story-action]");
    if (!control) return;
    const mode = control.dataset.storyAction;
    const panel = control.closest("[data-story]");
    const selection = panel.querySelector("[data-selection]");
    const preview = panel.querySelector("[data-preview]");
    const error = el.querySelector("[data-error]");
    const season = el.querySelector("[name=passportSeason]");
    error.textContent = "";
    if (mode === "print") {
      preview.querySelector("iframe").contentWindow.print();
      return;
    }
    preview.replaceChildren();
    if (mode === "preview") {
      const selected = new Set([...selection.querySelectorAll("[data-entry]:checked")].map(i => i.dataset.entry));
      const { name, sections, focusName } = getSections(season.value);
      const period = [season.selectedOptions[0].textContent, focusName].filter(Boolean).join(" · ");
      const html = storyDocument(name, period, sections, selected);
      if (!html) { error.textContent = "Choose at least one entry."; return; }
      preview.innerHTML = `<div class="sd-tools"><button type="button" data-story-action="select">Edit selection</button>
        <button type="button" class="primary" disabled data-story-action="print">Print / Save PDF</button></div>
        <small>Choose Save as PDF in the print dialog. Only the preview below is printed.</small>
        <iframe sandbox="allow-same-origin allow-modals" title="Season Story preview"></iframe>`;
      const frame = preview.querySelector("iframe");
      frame.addEventListener("load", () => {
        if (frame.contentDocument?.querySelector("article")) preview.querySelector("[data-story-action=print]").disabled = false;
      });
      frame.srcdoc = html;
    }
    const choosing = mode === "select";
    el.querySelector(".sd-report").hidden = mode !== "cancel";
    panel.querySelector(":scope > button").hidden = mode !== "cancel";
    season.disabled = mode !== "cancel";
    preview.hidden = mode !== "preview";
    selection.hidden = !choosing;
    el.scrollTop = 0;
    panel.querySelector(choosing ? "[data-entry]" : mode === "preview" ? "[data-preview] button" : ":scope > button").focus({preventScroll:true});
  });
}
