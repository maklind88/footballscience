import { lineupBoardColor, escapeLineupHtml as esc } from "./presentation-lineup-board.mjs";
import { buildUpLabels } from "./presentation-build-up.mjs";

function mediaOn(slide) {
  const media = slide.infoSlide;
  const results = [];
  if (media?.mediaId && media.mediaKind === "video" && !media.mediaSrc) results.push({ ...media, standalone: true });
  for (const box of slide.textBoxes || []) {
    if (box.kind === "video" && box.mediaId && !box.mediaSrc) results.push(box);
  }
  return results;
}

export function sessionCheck(model) {
  const rows = [], missing = new Set(), pending = new Set();
  const roster = new Set((model.presentationPlayers || []).map(player => player.id));
  let special = false, lineups = false, build = false;
  for (const slide of model.slides) {
    const layout = slide.infoSlide?.layout;
    special ||= layout === "lineups" || layout === "build-up";
    const boards = (slide.textBoxes || []).filter(box => box.kind === "lineup");
    if (boards.length || layout === "lineups") {
      lineups = true;
      const counts = boards.map(box => Object.values(box.lineup || {}).filter(id => roster.has(id)).length);
      rows.push({ name: slide.label, detail: boards.map((box,i) => lineupBoardColor(box) + " " + counts[i] + "/11").join(" · ") || "No lineups",
        warning: !boards.length || counts.some(count => count < 11) });
    }
    if (layout === "build-up") {
      build = true;
      rows.push({ name: "Build-up", detail: buildUpLabels.length + " steps · " + slide.infoSlide.title });
    }
    for (const video of mediaOn(slide)) {
      const loading = video.mediaStatus === "loading";
      (loading ? pending : missing).add(video.mediaId);
      rows.push({ name: loading ? "Checking video" : "Video unavailable", warning: true,
        detail: (video.mediaName || slide.label) + (loading ? " · Loading" : " · Missing on this device") });
    }
  }
  return { rows, missing, pending, special, lineups, build };
}

// Skip only references confirmed unavailable for this run. Never delete slides or files.
export function skipVideo(slide, ids) {
  return ids.has(slide?.infoSlide?.mediaId) && slide.infoSlide.layout === "video" && !slide.infoSlide.mediaSrc;
}

export function openSessionCheck({ documentRef, read, settings, onStart }) {
  const dialog = documentRef.createElement("dialog");
  dialog.className = "presentation-session-check";
  dialog.setAttribute("aria-label", "Presentation check");
  dialog.innerHTML = `<header><h2>Presentation check</h2><button type="button" aria-label="Close check" data-cancel>×</button></header>
    <div data-check-list aria-live="polite"></div>
    <fieldset><legend>Pitch</legend>
      <select aria-label="Pitch color"><option value="#174940">Grass</option><option value="#173855">Navy</option><option value="#303d44">Slate</option></select>
      <label><input type="checkbox" name="names"> Player names</label>
      <label><input type="checkbox" name="paths"> Movement paths</label>
    </fieldset>
    <p>Presenter shows coach notes on this screen. Choose Audience when sharing your screen.<span hidden data-skip-warning> Unavailable clips will be skipped in both views.</span></p>
    <footer><button type="button" data-cancel>Back to slides</button>
      <button type="button" data-mode="presenter">Presenter</button>
      <button type="button" class="session-primary" data-mode="audience">Audience</button></footer>`;
  const pitch = dialog.querySelector("select");
  const names = dialog.querySelector('[name="names"]'), paths = dialog.querySelector('[name="paths"]');
  pitch.value = settings.pitch;
  names.checked = settings.names;
  paths.checked = settings.paths;
  let signature = "";
  function refresh() {
    const model = read();
    const report = sessionCheck(model);
    const next = JSON.stringify([model.dateValue, model.meetingType, model.slides.map(s => s.id), report.rows, [...report.missing]]);
    const changed = next !== signature;
    if (changed) {
      signature = next;
      const rows = report.rows.length ? report.rows : [{ name: model.meetingLabel, detail: model.slides.length + " slides" }];
      dialog.querySelector("[data-check-list]").innerHTML = rows.map(row => `<div class="session-check-row${row.warning ? ' is-warning' : ''}">
        <i aria-hidden="true">${row.warning ? "!" : "✓"}</i><div><strong>${esc(row.name)}</strong><small>${esc(row.detail)}</small></div></div>`).join("");
      dialog.querySelector("fieldset").hidden = !report.lineups && !report.build;
      names.closest("label").hidden = !report.lineups;
      paths.closest("label").hidden = !report.build;
      const audience = dialog.querySelector('[data-mode="audience"]');
      const presenter = dialog.querySelector('[data-mode="presenter"]');
      const skip = report.missing.size > 0;
      audience.textContent = skip ? "Skip video & present" : "Audience";
      dialog.querySelector("[data-skip-warning]").hidden = !skip;
      presenter.disabled = audience.disabled = Boolean(report.pending.size);
    }
    return { ...report, changed };
  }
  function close() { dialog.close(); dialog.remove(); }
  dialog.addEventListener("cancel", () => dialog.remove());
  dialog.addEventListener("click", event => {
    if (event.target.closest("[data-cancel]")) return close();
    const mode = event.target.closest("[data-mode]")?.dataset.mode;
    if (!mode) return;
    const report = refresh();
    if (report.changed || report.pending.size) return;
    const options = { names: names.checked, paths: paths.checked, pitch: pitch.value };
    close();
    onStart(mode === "presenter", report.missing, options);
  });
  documentRef.body.append(dialog);
  refresh();
  dialog.showModal();
  return { refresh, close, dialog };
}
