import { maxXmlBytes, parseEventXml, previewEventRows } from "../services/eventXmlPreview.js";
import { videoAnalysisPhases } from "../constants/phases.js";
import { saveEventRows } from "../services/eventTimelineImport.js";
import { sameTagSession } from "../services/pendingTagOutcome.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { eventImportRows, groupEvents } from "./eventImportRows.js";
import { eventDestination } from "../services/eventDestination.js";
import { formatClipSourceRange } from "../timeline/timeline.clip-review.js";

const markup = `<header><strong>Import events</strong>
  <button type="button" title="Close" aria-label="Close">${icon("x")}</button></header>
  <section>
    <div class="fs-event-file">
      <span class="fs-event-format">XML</span>
      <div><strong data-file>Sportscode XML</strong><output role="status">Maximum file size: 5 MB</output></div>
      <label><span data-choose>Choose file</span><input aria-label="Sportscode XML" type="file" accept=".xml,application/xml,text/xml"></label>
      <button type="button" data-settings hidden aria-expanded="false">Import options ${icon("chevronDown")}</button>
    </div>
    <fieldset hidden aria-label="Import options">
      <label>When names match
        <select name="code" aria-label="When names match">
          <option value="subPhase">Use FS phases &amp; sub-phases</option>
          <option value="phase">Use FS phases only</option>
          <option value="tags">Keep Sportscode tags</option>
        </select>
        <span data-example="codes"></span>
      </label>
      <label>Time unit in file
        <select name="time" aria-label="Time unit in file"><option value="1000">Seconds</option><option value="1">Milliseconds</option></select>
        <span data-example="time"></span>
      </label>
      <label>Player names in notes
        <select aria-label="Player names in notes" name="label"></select>
        <span data-example="notes"></span>
      </label>
    </fieldset>
    <div class="fs-event-review" hidden>
      <div class="fs-event-toolbar">
        <div role="group" aria-label="Preview">
          <button type="button" data-view="codes">Codes <span></span></button>
          <button type="button" data-view="events">Events <span></span></button>
          <button type="button" data-view="issues">Invalid <span></span></button>
        </div>
        <label>${icon("search")}<input type="search" aria-label="Search preview"></label>
      </div>
      <div class="fs-event-table">
        <div class="fs-event-head">
          <label><input type="checkbox" data-master><span data-title></span></label>
          <span data-quantity></span><span data-destination>Save as</span><span data-phase></span>
        </div>
        <div class="fs-event-rows"></div>
        <div class="fs-event-pages" hidden>
          <button aria-label="Previous page" type="button" data-prev>${icon("chevronLeft")}</button>
          <span data-page></span>
          <button aria-label="Next page" type="button" data-next>${icon("chevronRight")}</button>
        </div>
      </div>
    </div>
  </section>
  <footer>
    <div class="fs-event-required is-missing" hidden>
      <label><span data-phase-summary></span>
        <select name="tagPhase" aria-label="Phase for custom tags"><option value="">Set missing phases</option></select>
      </label>
    </div>
    <p role="alert" hidden></p>
    <div class="fs-event-actions" hidden>
      <span data-selection></span>
      <progress aria-label="Events saved" hidden></progress>
      <button type="button" data-cancel>Cancel</button>
      <button type="button" data-save></button>
    </div>
  </footer>`;

export function openEventImport(root, store, seek, { repository, reload, active }) {
  const doc = root.ownerDocument, win = doc.defaultView;
  const panel = doc.createElement("dialog");
  panel.className = "fs-event-preview";
  panel.setAttribute("aria-label", "Import events");
  panel.innerHTML = markup;
  const find = selector => panel.querySelector(selector);
  const file = find("[type=file]"), mapping = find("fieldset"), player = find("[name=label]");
  const review = find(".fs-event-review"), status = find("output"), settings = find("[data-settings]");
  const phase = find("[name=tagPhase]"), required = find(".fs-event-required");
  const actions = find(".fs-event-actions"), save = find("[data-save]"), cancel = find("[data-cancel]");
  const alert = find("[role=alert]"), close = find("header button");
  const summary = find("[data-selection]"), meter = find("progress");
  for (const label of videoAnalysisPhases) phase.add(new win.Option(label, label));
  const initial = store.getState();
  const current = () => panel.open && root.isConnected && active() && store.getState().canEdit
    && sameTagSession(initial, store.getState());
  const phases = new Map(), destinations = new Map(), selected = new Set();
  const options = () => ({
    field: find("[name=code]").value, scale: Number(find("[name=time]").value),
    group: player.value, phases, destinations,
  });
  let parsed, version = 0, busy = false, stop = false, events = [], codes = [], missing = [];
  const rows = eventImportRows(panel, {
    selected, phases, destinations, change: syncSelection,
    jump(start) {
      if (!current() || busy) return;
      panel.close();
      seek(start);
    },
  });
  function syncSelection() {
    const mapping = { phases, destinations };
    missing = codes.filter(group => !eventDestination(group, mapping).phase &&
      group.items.some(item => selected.has(item.row)));
    required.hidden = !missing.length;
    find("[data-phase-summary]").textContent = missing.length === 1 ? "1 code needs a phase" : `${missing.length} codes need a phase`;
    save.disabled = busy || !selected.size || missing.length > 0;
    const tags = codes.filter(group => eventDestination(group, mapping).kind === "tag").length;
    find("[data-example=codes]").textContent = `${codes.length - tags} mapped · ${tags} original tag${tags === 1 ? "" : "s"}`;
    summary.textContent = `${selected.size} of ${events.length} selected`;
    save.textContent = `Save ${selected.size} to timeline`;
  }
  function render(retain = false) {
    if (!parsed || !panel.open) return;
    const preview = previewEventRows(parsed.rows, store.getState(), options());
    const { issues, duplicates } = preview;
    events = preview.events;
    const keep = retain ? new Set(selected) : null;
    selected.clear();
    for (const item of events) if (!keep || keep.has(item.row)) selected.add(item.row);
    review.hidden = !events.length && !issues.length;
    actions.hidden = !events.length;
    status.textContent = `${events.length} new · ${duplicates} duplicate${duplicates === 1 ? "" : "s"} · ${issues.length} invalid`;
    codes = groupEvents(events, phases);
    rows.show(preview, codes);
    const example = events[0];
    const note = events.find(item => item.players.length);
    find("[data-example=time]").textContent = example
      ? formatClipSourceRange(example.start, example.end)
      : issues.some(item => item.issue === "Outside video") ? "Outside video" : "No new events";
    find("[data-example=notes]").textContent = note
      ? "Players: " + note.players.join(", ") : player.value ? "No names in new events" : "No player notes";
    syncSelection();
  }
  settings.onclick = () => {
    mapping.hidden = !mapping.hidden;
    settings.setAttribute("aria-expanded", String(!mapping.hidden));
  };
  file.onchange = async () => {
    const token = ++version;
    const source = file.files[0];
    if (!source) return;
    file.value = "";
    settings.hidden = mapping.hidden = required.hidden = review.hidden = actions.hidden = alert.hidden = true;
    settings.setAttribute("aria-expanded", "false");
    find("[data-file]").textContent = source.name;
    find("[data-choose]").textContent = "Change file";
    phase.value = "";
    phases.clear();
    destinations.clear();
    find("[name=code]").value = "subPhase";
    find("[name=time]").value = "1000";
    parsed = null;
    status.textContent = "Reading file...";
    if (source.size > maxXmlBytes) { status.textContent = "Maximum file size: 5 MB."; return; }
    try {
      const xml = await source.text();
      if (version !== token || !panel.open) return;
      parsed = parseEventXml(xml, win);
      player.replaceChildren(new win.Option("No player names", ""));
      for (const name of parsed.groups) player.add(new win.Option(name, name));
      player.value = parsed.groups.find(name => /^players?$/i.test(name)) || "";
      settings.hidden = false;
      render();
    } catch (error) {
      if (version === token) status.textContent = error.message;
    }
  };
  mapping.onchange = () => {
    alert.hidden = true;
    render(selected.size !== events.length);
  };
  phase.onchange = () => {
    if (!phase.value) return;
    for (const group of missing) phases.set(group.code, phase.value);
    phase.value = "";
    rows.renderPage();
    syncSelection();
  };
  function lock(saving) {
    busy = mapping.disabled = file.disabled = review.inert = settings.disabled = phase.disabled = close.disabled = saving;
    cancel.textContent = saving ? "Stop" : "Cancel";
    meter.hidden = !saving;
    save.hidden = saving;
    save.disabled = saving;
  }
  save.onclick = async () => {
    if (busy || !current() || save.disabled) return;
    lock(true);
    stop = false;
    alert.hidden = true;
    let saved = 0;
    meter.max = selected.size;
    const progress = (count, wait) => {
      saved = count;
      meter.value = count;
      summary.textContent = `Saved ${count} of ${selected.size}${wait ? " · Resuming in " + wait + "s" : ""}`;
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
