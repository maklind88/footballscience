import { maxXmlBytes, parseEventXml, previewEventRows } from "../services/eventXmlPreview.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { formatClipSourceRange } from "../timeline/timeline.clip-review.js";

export function openEventImport(root, store, seek) {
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
        <label>Player label<select aria-label="Player label" name="label"></select></label>
      </fieldset>
      <output role="status"></output>
      <div class="fs-event-rows"></div>
      <button type="button" data-more hidden>Show more</button>
    </section>
    <footer>Preview only · No tags are written</footer>`;
  const find = selector => panel.querySelector(selector);
  const file = find("input"), mapping = find("fieldset"), player = find("[name=label]");
  const list = find(".fs-event-rows"), status = find("output"), more = find("[data-more]");
  const source = store.getState().video?.id;
  let parsed, version = 0;
  function render() {
    if (!parsed || !panel.open) return;
    const { events, issues, duplicates } = previewEventRows(parsed.rows, store.getState(), {
      field: find("[name=code]").value, scale: Number(find("[name=time]").value), group: player.value,
    });
    status.textContent = `${events.length} new · ${duplicates} duplicate${duplicates === 1 ? "" : "s"} · ${issues.length} invalid`;
    list.replaceChildren();
    const rows = [...issues,...events];
    let count = 0;
    function nextPage() {
      for (const item of rows.slice(count,count+40)) {
        const line = doc.createElement(item.issue ? "p" : "button");
        if (item.issue) line.textContent = `Row ${item.row}: ${item.issue}`;
        else {
          const range = doc.createElement("span");
          range.textContent = formatClipSourceRange(item.start,item.end);
          line.type = "button";
          line.title = "Go to event";
          line.textContent = [item.code,...item.players].join(" · ");
          line.append(range);
          line.onclick = () => {
            if (store.getState().video?.id !== source) return;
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
    mapping.hidden = more.hidden = true;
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
  mapping.onchange = render;
  find("header button").onclick = () => panel.close();
  panel.onkeydown = event => event.stopPropagation();
  const unsubscribe = store.subscribe(() => {
    const state = store.getState();
    if (!state.canEdit || state.video?.id !== source || !root.isConnected) panel.close();
  });
  panel.onclose = () => { version++; unsubscribe?.(); panel.remove(); };
  doc.body.append(panel);
  panel.showModal();
}
