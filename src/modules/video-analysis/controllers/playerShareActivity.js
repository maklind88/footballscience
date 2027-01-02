import { playerHeaderIcon } from "../components/playerHeaderIcons.js";
import { escapeHtml } from "../components/renderHelpers.js";

const activities = new WeakMap();

function createActivity(doc) {
  const win = doc.defaultView;
  const area = doc.createElement("aside");
  area.className = "fs-share-activity";
  area.setAttribute("aria-label", "Player shares");
  const entries = new Map();
  const queue = [];
  let running = false;
  const compact = doc.createElement("button");
  compact.type = "button";
  compact.title = "Show player shares";
  compact.setAttribute("aria-label", compact.title);
  compact.className = "fs-share-compact";
  compact.innerHTML = `${playerHeaderIcon("share2")}<span></span>`;
  compact.onclick = () => area.classList.remove("is-compact");
  area.append(compact);
  function refreshCount() {
    compact.querySelector("span").textContent = String(entries.size);
    compact.classList.toggle("has-error", Boolean(area.querySelector('[data-state="failed"]')));
  }

  // A modal editor makes the rest of the page inert. Follow it without binding
  // transfers to a particular clip, and return to the page when the editor closes.
  function mount() {
    const editor = doc.querySelector("dialog[data-video-analysis-clip-editor][open]");
    const host = editor || doc.fullscreenElement || doc.body;
    if (area.parentNode !== host) host.append(area);
  }
  const observer = new win.MutationObserver(mount);
  observer.observe(doc.body, { childList: true });
  doc.addEventListener("fullscreenchange", mount);
  function beforeUnload(event) {
    if (!running && !queue.length) return;
    event.preventDefault();
    event.returnValue = "";
  }
  win.addEventListener("beforeunload", beforeUnload);
  const guard = win.setInterval(() => {
    for (const entry of entries.values()) {
      if (!entry.job.current()) remove(entry);
    }
  }, 1000);
  function remove(entry) {
    if (entries.get(entry.job.key) !== entry) return;
    entries.delete(entry.job.key);
    entry.dispose?.();
    entry.node.remove();
    refreshCount();
    if (!entries.size) {
      observer.disconnect();
      doc.removeEventListener("fullscreenchange", mount);
      win.removeEventListener("beforeunload", beforeUnload);
      win.clearInterval(guard);
      area.remove();
      activities.delete(doc);
    }
  }

  function show(entry, state, text) {
    const { node, job } = entry;
    node.dataset.state = state;
    const icon = state === "done" ? "check" : state === "failed" ? "refreshCw" : "clock";
    const action = state === "failed" ? "Retry" : state === "paused" ? "Resume"
      : state === "running" && job.pause ? "Pause after clip" : "";
    node.removeAttribute("role");
    node.removeAttribute("aria-label");
    node.innerHTML = `<div class="fs-transfer-line">${playerHeaderIcon(icon)}
      <div><strong></strong><p role="status"></p></div>
      ${action ? `<button type="button" data-transfer-action>${action}</button>` : ""}
      ${state === "running" ? `<button type="button" data-minimize aria-label="Minimize transfers" title="Minimize transfers">${playerHeaderIcon("minimize")}</button>` : ""}
      ${state !== "running" ? `<button type="button" data-dismiss aria-label="${state === "queued" ? "Cancel queued share" : "Dismiss"}" title="${state === "queued" ? "Cancel queued share" : "Dismiss"}">${playerHeaderIcon("x")}</button>` : ""}
    </div>`;
    node.querySelector("strong").textContent = entry.label;
    node.querySelector("strong").title = entry.label;
    node.querySelector('[role="status"]').textContent = text;
    node.querySelector("[data-minimize]")?.addEventListener("click", () => area.classList.add("is-compact"));
    refreshCount();
    const button = node.querySelector("[data-transfer-action]");
    if (button) button.onclick = () => {
      if (state === "running") {
        job.pause();
        button.textContent = "Pausing...";
        button.disabled = true;
      } else enqueue(entry);
    };
    node.querySelector("[data-dismiss]")?.addEventListener("click", () => remove(entry));
  }

  async function drain() {
    if (running) return;
    running = true;
    try {
      while (queue.length) {
        const entry = queue.shift();
        const { job, node } = entry;
        if (entries.get(job.key) !== entry) continue;
        show(entry, "running", "Preparing share...");
        const status = node.querySelector('[role="status"]');
        try {
          const result = await job.send(stage => {
            if (status.textContent !== stage) status.textContent = stage;
          });
          if (!job.current()) remove(entry);
          else if (result) {
            entry.dispose?.();
            entry.dispose = entry.reopen = null;
            show(entry, "done", result);
            win.setTimeout(() => remove(entry), 6000);
          } else show(entry, "paused", `Paused after ${job.confirmed} of ${job.total} clips.`);
        } catch (error) {
          if (!job.current()) { remove(entry); continue; }
          const prefix = job.total > 1 ? `${job.confirmed} of ${job.total} confirmed. ` : "";
          const reason = error?.name === "TimeoutError" ? "Sharing timed out. Retry to check the result."
            : error?.message || "Could not confirm delivery.";
          show(entry, "failed", prefix + reason);
          if (error?.reviewRequired && entry.reopen) {
            const button = node.querySelector("[data-transfer-action]");
            button.textContent = "Review again";
            button.onclick = () => {
              if (job.current()) {
                entry.dispose = null;
                entry.reopen();
              }
              remove(entry);
            };
          }
        }
      }
    } finally { running = false; }
  }

  function enqueue(entry) {
    if (!entry.reopen) {
      entry.dispose?.();
      entry.dispose = null;
    }
    show(entry, "queued", "Queued");
    queue.push(entry);
    void drain();
  }

  function review(entry, { dialog, heading, summary, confirmLabel, onBack }) {
    const { node } = entry;
    node.dataset.state = "review";
    node.setAttribute("role", "dialog");
    node.setAttribute("aria-label", heading);
    node.innerHTML = `<div class="fs-share-heading">
      <button type="button" data-fold aria-expanded="true" title="Minimize review">${playerHeaderIcon("minimize")}<strong>${escapeHtml(heading)}</strong></button>
      <button type="button" data-dismiss aria-label="Cancel share" title="Cancel share">${playerHeaderIcon("x")}</button>
      </div><section data-clip-confirmation>${summary}</section>
      <div class="fs-share-buttons"><button type="button" data-back>Back</button>
      <button type="button" data-send>${escapeHtml(confirmLabel)}</button></div>`;
    const fold = node.querySelector("[data-fold]");
    entry.fold = collapsed => {
      node.classList.toggle("is-folded", collapsed);
      fold.setAttribute("aria-expanded", String(!collapsed));
      fold.title = collapsed ? "Expand review" : "Minimize review";
      fold.querySelector("strong").textContent = collapsed ? entry.label : heading;
    };
    fold.onclick = () => entry.fold(!node.classList.contains("is-folded"));
    node.querySelector("[data-dismiss]").onclick = () => remove(entry);
    const back = node.querySelector("[data-back]");
    back.onclick = () => {
      if (!entry.job.current()) { remove(entry); return; }
      entry.dispose = null;
      remove(entry);
      doc.body.append(dialog);
      dialog.showModal();
      onBack?.();
    };
    node.onkeydown = event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      back.click();
    };
    node.querySelector("[data-send]").onclick = () => {
      node.onkeydown = null;
      node.classList.remove("is-folded");
      entry.fold = null;
      enqueue(entry);
    };
    back.focus({ preventScroll: true });
  }

  return {
    offer(options) {
      const { job, dialog, title, dispose, summary } = options;
      const pending = entries.get(job.key);
      if (pending) {
        if (pending.node.dataset.state === "done") return "This share was just delivered.";
        return "This share is already in Player shares. Finish or dismiss it there.";
      }
      for (const item of entries.values()) item.fold?.(true);
      const node = doc.createElement("section");
      node.className = "fs-share-item";
      const label = `${title} · ${job.names}`;
      const entry = { job, node, label, dispose, reopen: options.reopen };
      entries.set(job.key, entry);
      // Keep the draft detached for Back. No modal, media export or write is
      // needed to review the immutable selection.
      dialog.close();
      dialog.remove();
      mount();
      area.classList.remove("is-compact");
      area.prepend(node);
      refreshCount();
      if (summary) review(entry, options);
      else enqueue(entry);
      return "";
    },
  };
}

export function offerPlayerShare(options) {
  const doc = options.dialog.ownerDocument;
  if (!options.job.canSend()) return "Team access or player selection changed. Reopen sharing.";
  if (!activities.has(doc)) activities.set(doc, createActivity(doc));
  return activities.get(doc).offer(options);
}
