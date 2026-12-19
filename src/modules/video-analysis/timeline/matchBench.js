import { playerHeaderIcon as icon } from "../components/playerHeaderIcons.js";
import { escapeHtml } from "../components/renderHelpers.js";
import { getClipStartMs, getClipEndMs } from "./timeline.selectors.js";
import { formatClipSourceRange, reviewClipLabel } from "./timeline.clip-review.js";
import { tagOwner } from "./timeline.staff.js";

// The draft queue never leaves the review. Staff delivery is a separate action
// for the current saved team clip, never for the queue or its destinations.
export function createBenchQueue({ getState, repository } = {}) {
  const queue = new Map();
  return function openBench(parent, active, entries, select, original = false) {
    const doc = parent.ownerDocument;
    const eligible = () => {
      if (!original || !repository?.sendBenchClip || !active.id || active.visibility !== "team") return false;
      const state = getState();
      return state.canEdit && state.staff?.viewerId && tagOwner(active) === state.staff.viewerId &&
        active.matchId === state.match?.id && active.videoId === state.video?.id &&
        state.clips.some(c => c.id === active.id && c.revision === active.revision && c.visibility === "team"
          && tagOwner(c) === state.staff.viewerId && c.startMs === active.startMs && c.endMs === active.endMs);
    };
    const clips = new Map(entries.map(({ clip }) => [clip.id, clip]));
    for (const id of queue.keys()) if (!clips.has(id)) queue.delete(id);
    const existing = queue.get(active.id);
    const panel = doc.createElement("dialog");
    panel.className = "fs-bench";
    panel.setAttribute("aria-label", "Match bench");
    panel.innerHTML = `<header><strong>Match bench</strong>
      <button type="button" aria-label="Close bench" title="Close bench" data-close>${icon("x")}</button></header>
      <div>${eligible() ? '<button type="button" data-mode>Share with staff</button>' : ""}
        <small>Preview only · Not sent · Clears on leaving clip review</small>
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
    const mode = panel.querySelector("[data-mode]");
    if (mode) {
      let preview = true, draft = message.value, staffMessage = "", pending = false;
      const requestId = doc.defaultView.crypto.randomUUID();
      const status = panel.querySelector("[role=status]");
      const hint = panel.querySelector("small");
      const previewText = hint.textContent;
      const saveDraft = add.onclick;
      mode.onclick = () => {
        if (preview) draft = message.value;
        else staffMessage = message.value;
        preview = !preview;
        mode.textContent = preview ? "Share with staff" : "Back to preview";
        panel.querySelector("fieldset").hidden = list.hidden = !preview;
        hint.textContent = preview ? previewText : "All staff on this video · Saved clip reference and message only. No player delivery.";
        message.value = preview ? draft : staffMessage;
        status.textContent = "";
        if (preview) render();
        else add.textContent = "Send to all staff";
        message.focus();
      };
      add.onclick = async () => {
        if (preview) return saveDraft();
        if (pending) return;
        if (!eligible()) {
          status.textContent = "Clip changed. Reopen the saved tag.";
          return;
        }
        pending = add.disabled = message.disabled = mode.disabled = true;
        status.textContent = "Sending…";
        try {
          const result = await repository.sendBenchClip({
            matchId: active.matchId, videoId: active.videoId, clipId: active.id, revision: active.revision,
            startMs: active.startMs, endMs: active.endMs, requestId, message: message.value.trim(),
          });
          if (!result.sent) throw new Error("Delivery not confirmed. Check the bench inbox.");
          status.textContent = "Sent to the staff bench inbox.";
        } catch (error) {
          status.textContent = error.message || "Check the bench inbox before retrying.";
          pending = add.disabled = message.disabled = mode.disabled = false;
        }
      };
    }
    panel.querySelector("[data-close]").onclick = dismiss;
    panel.oncancel = event => { event.preventDefault(); event.stopPropagation(); dismiss(); };
    for (const type of ["keydown", "input", "click"]) panel.addEventListener(type, e => e.stopPropagation());
    render();
    parent.append(panel);
    panel.showModal();
  };
}
