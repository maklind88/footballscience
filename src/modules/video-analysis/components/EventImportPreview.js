import { maxXmlBytes, parseEventXml, previewEventRows } from "../services/eventXmlPreview.js";
import { videoAnalysisPhases } from "../constants/phases.js";
import { saveEventRows } from "../services/eventTimelineImport.js";
import { sameTagSession } from "../services/pendingTagOutcome.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { formatClipSourceRange } from "../timeline/timeline.clip-review.js";

export function openEventImport(root, store, seek, { repository, reload, active }) {
  const doc = root.ownerDocument, win = doc.defaultView;
  const panel = doc.createElement("dialog");
  panel.className = "fs-event-preview";
  panel.setAttribute("aria-label", "Import events");
  panel.innerHTML = `<header><strong>Import events</strong>
    <button type="button" title="Close" aria-label="Close">${icon("x")}</button></header>
    <section>
      <label>Sportscode XML<input type="file" accept=".xml,application/xml,text/xml"></label>
      <fieldset hidden><legend>Field mapping</legend>
        <label>Code<select aria-label="Code" name="code"><option value="subPhase">Sub-phase</option><option value="phase">Phase</option><option value="tags">Tag</option></select></label>
        <label>Start &amp; end<select aria-label="Start &amp; end" name="time"><option value="1000">Seconds</option><option value="1">Milliseconds</option></select></label>
        <label>Players in notes<select aria-label="Player label" name="label"></select></label>
        <label hidden>Phase for custom tags<select name="tagPhase"><option value="">Choose phase</option></select></label>
      </fieldset>
      <output role="status"></output>
      <label class="fs-event-select" hidden><input type="checkbox">Select all</label>
      <div class="fs-event-rows"></div>
      <button type="button" data-more hidden>Show more</button>
      <p role="alert" hidden></p>
      <div class="fs-event-actions" hidden>
        <button type="button" data-cancel>Cancel</button>
        <button type="button" data-save></button>
      </div>
    </section>`;
  const find = selector => panel.querySelector(selector);
  const file = find("input"), mapping = find("fieldset"), player = find("[name=label]");
  const list = find(".fs-event-rows"), status = find("output"), more = find("[data-more]");
  const all = find(".fs-event-select input"), phase = find("[name=tagPhase]");
  const actions = find(".fs-event-actions"), save = find("[data-save]"), cancel = find("[data-cancel]");
  const alert = find("[role=alert]"), close = find("header button");
  for (const label of videoAnalysisPhases) phase.add(new win.Option(label, label));
  const initial = store.getState();
  const current = () => panel.open && root.isConnected && active() && store.getState().canEdit
    && sameTagSession(initial, store.getState());
  const options = () => ({
    field: find("[name=code]").value, scale: Number(find("[name=time]").value),
    group: player.value, tagPhase: phase.value,
  });
  let parsed, version = 0, busy = false, stop = false;
  let events = [], selected = new Set();
  function syncSelection() {
    const needsPhase = events.some(item => item.kind === "tag" && selected.has(item.row));
    phase.parentElement.hidden = !needsPhase;
    all.checked = selected.size > 0 && selected.size === events.length;
    all.indeterminate = selected.size > 0 && !all.checked;
    save.disabled = busy || !selected.size || (needsPhase && !phase.value);
    save.textContent = `Save ${selected.size} to timeline`;
  }
  all.onchange = () => {
    selected = new Set(all.checked ? events.map(item => item.row) : []);
    for (const box of list.querySelectorAll("input")) box.checked = all.checked;
    syncSelection();
  };
  function render(retain = false) {
    if (!parsed || !panel.open) return;
    const preview = previewEventRows(parsed.rows, store.getState(), options());
    const { issues, duplicates } = preview;
    events = preview.events;
    selected = new Set(events.map(item => item.row).filter(row => !retain || selected.has(row)));
    actions.hidden = all.parentElement.hidden = !events.length;
    syncSelection();
    status.textContent = `${events.length} new · ${duplicates} duplicate${duplicates === 1 ? "" : "s"} · ${issues.length} invalid`;
    list.replaceChildren();
    const rows = [...issues,...events];
    let count = 0;
    function nextPage() {
      for (const item of rows.slice(count,count+40)) {
        const line = doc.createElement(item.issue ? "p" : "div");
        if (item.issue) line.textContent = `Row ${item.row}: ${item.issue}`;
        else {
          const check = doc.createElement("input");
          check.type = "checkbox";
          check.checked = selected.has(item.row);
          check.setAttribute("aria-label", `Select row ${item.row}: ${item.code}`);
          check.onchange = () => {
            if (check.checked) selected.add(item.row);
            else selected.delete(item.row);
            syncSelection();
          };
          const jump = doc.createElement("button");
          const range = doc.createElement("span");
          range.textContent = formatClipSourceRange(item.start,item.end);
          jump.type = "button";
          jump.title = "Go to event";
          jump.textContent = [item.kind === "tag" ? `Tag: ${item.code}` : item.code,...item.players].join(" · ");
          jump.append(range);
          line.append(check,jump);
          jump.onclick = () => {
            if (!current() || busy) return;
            panel.close();
            seek(item.start);
          };
        }
        list.append(line);
      }
      count += 40;
      more.hidden = count >= rows.length;
    }
    more.onclick = nextPage;
    nextPage();
  }
  file.onchange = async () => {
    const token = ++version;
    const selected = file.files[0];
    mapping.hidden = more.hidden = all.parentElement.hidden = actions.hidden = alert.hidden = true;
    phase.value = "";
    parsed = null;
    list.replaceChildren();
    status.textContent = "";
    if (!selected) return;
    if (selected.size > maxXmlBytes) { status.textContent = "Maximum file size: 5 MB."; return; }
    try {
      const xml = await selected.text();
      if (version !== token || !panel.open) return;
      parsed = parseEventXml(xml,win);
      player.replaceChildren(new win.Option("Ignore", ""));
      for (const name of parsed.groups) player.add(new win.Option(name, name));
      player.value = parsed.groups.find(name => /^players?$/i.test(name)) || "";
      mapping.hidden = false;
      render();
    } catch (error) {
      if (version === token) status.textContent = error.message;
    }
  };
  mapping.onchange = event => {
    alert.hidden = true;
    if (event.target === phase) syncSelection();
    else render(!all.checked && events.length > 0);
  };
  function lock(saving) {
    busy = mapping.disabled = file.disabled = list.inert = more.disabled = all.disabled = close.disabled = saving;
    cancel.textContent = saving ? "Stop" : "Cancel";
    save.disabled = saving;
  }
  save.onclick = async () => {
    if (busy || !current() || save.disabled) return;
    lock(true);
    stop = false;
    alert.hidden = true;
    let saved = 0;
    const progress = count => {
      saved = count;
      status.textContent = `Saved ${count} of ${selected.size}${stop ? " · Stopping..." : ""}`;
    };
    progress(0);
    try {
      const first = await saveEventRows({
        store, repository, reload, current, stopped: () => stop, progress,
      }, parsed.rows, options(), selected);
      if (!current()) return;
      const { timeline } = store.getState();
      store.setState({
        timeline: { ...timeline, laneMode: "all", staffIds: null, selectedClipIds: [] },
        message: `${saved} event${saved === 1 ? "" : "s"} saved to timeline.`,
      });
      panel.close();
      seek(first);
    } catch (error) {
      if (!current()) return;
      lock(false);
      const total = selected.size;
      render(true);
      alert.textContent = `${saved} of ${total} saved. ${error.message || "Import failed."}`;
      alert.hidden = false;
    }
  };
  cancel.onclick = () => {
    if (!busy) return panel.close();
    stop = true;
    cancel.textContent = "Stopping...";
  };
  panel.oncancel = event => { if (busy) { event.preventDefault(); cancel.click(); } };
  close.onclick = () => panel.close();
  panel.onkeydown = event => event.stopPropagation();
  const unsubscribe = store.subscribe(() => {
    if (!current()) panel.close();
  });
  panel.onclose = () => { version++; unsubscribe?.(); panel.remove(); };
  doc.body.append(panel);
  panel.showModal();
}
