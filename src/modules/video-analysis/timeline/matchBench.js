import { playerHeaderIcon as icon } from "../components/playerHeaderIcons.js";
import { escapeHtml } from "../components/renderHelpers.js";
import { getClipStartMs, getClipEndMs } from "./timeline.selectors.js";
import { formatClipSourceRange, reviewClipLabel } from "./timeline.clip-review.js";

// This queue is scoped to one open review. It has no delivery or persistence path.
export function createBenchQueue() {
  const queue = new Map();
  return function openBench(parent, active, entries, select) {
    const doc = parent.ownerDocument;
    const clips = new Map(entries.map(({ clip }) => [clip.id, clip]));
    for (const id of queue.keys()) if (!clips.has(id)) queue.delete(id);
    const existing = queue.get(active.id);
    const panel = doc.createElement("dialog");
    panel.className = "fs-bench";
    panel.setAttribute("aria-label", "Match bench");
    panel.innerHTML = `<header><strong>Match bench</strong>
      <button type="button" aria-label="Close bench" title="Close bench" data-close>${icon("x")}</button></header>
      <div><small>Preview only · Not sent · Clears on leaving clip review</small>
        <strong>${escapeHtml(reviewClipLabel(active))}</strong>
        <span>${formatClipSourceRange(getClipStartMs(active), getClipEndMs(active))}</span>
        <fieldset><legend>Destination</legend>
          ${["Head coach","Bench"].map(name => `<label><input type="radio" name="destination" value="${name}"
            ${(existing?.destination || "Head coach") === name ? "checked" : ""}>${name}</label>`).join("")}
        </fieldset>
        <label>Coach message (optional)<textarea rows="3" maxlength="500"></textarea></label>
        <button type="button" data-add></button>
        <strong role="status"></strong><ol></ol>
      </div>`;
    const message = panel.querySelector("textarea");
    message.value = existing?.message || "";
    const list = panel.querySelector("ol");
    const add = panel.querySelector("[data-add]");
    const dismiss = () => { panel.close(); panel.remove(); };
    function render() {
      add.textContent = queue.has(active.id) ? "Update preview" : "Add to preview queue";
      panel.querySelector("[role=status]").textContent = `Review queue (${queue.size})`;
      list.replaceChildren();
      for (const [id, item] of queue) {
        const clip = clips.get(id);
        const li = doc.createElement("li");
        li.innerHTML = `<button type="button"><strong>${escapeHtml(reviewClipLabel(clip))}</strong>
          <span>${item.destination} · ${formatClipSourceRange(getClipStartMs(clip), getClipEndMs(clip))}</span>
          ${item.message ? `<span>${escapeHtml(item.message)}</span>` : ""}</button>
          <button type="button" aria-label="Remove from queue" title="Remove from queue">${icon("trash2")}</button>`;
        li.firstElementChild.onclick = () => { dismiss(); select(id); };
        li.lastElementChild.onclick = () => { queue.delete(id); render(); add.focus(); };
        list.append(li);
      }
    }
    add.onclick = () => {
      queue.set(active.id, { destination: panel.querySelector("input:checked").value, message: message.value.trim() });
      render();
    };
    panel.querySelector("[data-close]").onclick = dismiss;
    panel.oncancel = event => { event.preventDefault(); event.stopPropagation(); dismiss(); };
    for (const type of ["keydown", "input", "click"]) panel.addEventListener(type, e => e.stopPropagation());
    render();
    parent.append(panel);
    panel.showModal();
  };
}
