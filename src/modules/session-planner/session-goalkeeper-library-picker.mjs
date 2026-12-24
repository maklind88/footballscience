import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { renderSetPieceToolIcon } from "../set-pieces-room/tool-icons.mjs";
import { openGoalkeeperDesign } from "./session-goalkeeper-design.mjs";
import { goalkeeperPitches, renderGoalkeeperPitch } from "./session-goalkeeper-pitch.mjs";

function renderItem(item, index) {
  const { title, minutes, diagram, objective, setup, equipment } = item;
  const pitch = goalkeeperPitches.find((entry) => entry.id === diagram?.pitch);
  const description = objective || setup || equipment;
  const name = escapeHtml(title);
  return `
    <article class="gk-library-item">
      ${pitch ? `<button type="button" class="gk-library-thumb" data-gk-library-preview="${index}"
        aria-label="Preview diagram for ${name}" aria-haspopup="dialog">${renderGoalkeeperPitch(diagram)}</button>`
        : `<span class="gk-library-placeholder" aria-hidden="true">${renderSetPieceToolIcon("library")}</span>`}
      <div>
        <h3>${name}</h3>
        <small>${minutes} min${pitch ? " · " + pitch.label : ""}</small>
        ${description ? `<p>${escapeHtml(description)}</p>` : ""}
      </div>
      <button type="button" data-gk-use-template="${index}" aria-label="Use ${name}">Use</button>
    </article>`;
}

// Picking a template is read-only until the user explicitly chooses Use.
export function openGoalkeeperLibraryPicker({ exercises, use }) {
  const dialog = document.createElement("dialog");
  dialog.className = "session-gk-library";
  dialog.setAttribute("aria-labelledby", "sessionGKLibraryTitle");
  dialog.innerHTML = `
    <header>
      <h2 id="sessionGKLibraryTitle">GK Library</h2>
      <button type="button" data-gk-library-close>Close</button>
    </header>
    <div class="gk-library-search" ${exercises.length ? "" : "hidden"}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.8"/><path d="m16 16 5 5"/></svg>
      <input type="search" aria-label="Search GK exercises" placeholder="Search GK exercises" autofocus>
    </div>
    <p role="alert" hidden></p>
    <div class="gk-library-results"></div>`;
  const search = dialog.querySelector("input");
  const results = dialog.querySelector(".gk-library-results");
  const warning = dialog.querySelector("[role=alert]");
  const entries = exercises.map((item, index) => ({
    index, text: [item.title, item.objective, item.setup, item.equipment].join(" ").toLowerCase(),
  }));
  const batch = 20;

  function filter() {
    if (!entries.length) {
      results.innerHTML = `<div class="gk-library-empty">${renderSetPieceToolIcon("library")}
        <h3>No saved exercises yet</h3><p>Open a goalkeeper exercise and choose <strong>Save to GK Library</strong> to reuse it here.</p></div>`;
      return;
    }
    const query = search.value.trim().toLowerCase();
    const matches = entries.filter((entry) => entry.text.includes(query));
    let shown = 0;
    results.innerHTML = matches.length ? "" : '<p class="gk-library-empty">No matching exercises.</p>';
    results.scrollTop = 0;
    function showBatch() {
      const next = matches.slice(shown, shown + batch);
      results.insertAdjacentHTML("beforeend", next.map(({ index }) => renderItem(exercises[index], index)).join(""));
      shown += next.length;
      if (shown >= matches.length) return;
      const more = document.createElement("button");
      more.textContent = "Show more";
      more.addEventListener("click", () => {
        const firstNew = matches[shown].index;
        more.remove();
        showBatch();
        results.querySelector(`[data-gk-use-template="${firstNew}"]`)?.focus();
      });
      results.append(more);
    }
    showBatch();
  }

  search.addEventListener("input", filter);
  dialog.addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    if (button.hasAttribute("data-gk-library-close")) return dialog.close();
    if (button.hasAttribute("data-gk-library-preview")) {
      openGoalkeeperDesign({ block: exercises[button.dataset.gkLibraryPreview], editable: false });
      return;
    }
    if (!button.hasAttribute("data-gk-use-template")) return;
    if (use(exercises[button.dataset.gkUseTemplate])) {
      dialog.close();
      document.querySelector('#sessionPlannerWorkspace [data-session-gk-field="title"]')?.focus({ preventScroll: true });
    } else {
      warning.hidden = false;
      warning.textContent = "Could not add this exercise. Reopen GK Library and try again.";
    }
  });
  dialog.addEventListener("close", () => dialog.remove(), { once: true });
  filter();
  document.body.append(dialog);
  dialog.showModal();
}
