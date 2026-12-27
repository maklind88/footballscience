import { defaultEscapeHtml as escape } from "../../core/default-escape-html.mjs";
import { bank, templates } from "./rehab-calendar.mjs";
import { exerciseFilterLabel as label } from "./medical-rtp-exercise-catalog-renderer.mjs";
import { getMedicalExerciseBodyAreas, getMedicalExerciseDemonstration } from "./medical-rtp-exercise-media.mjs";
import { mountMedicalExerciseVideo, stopMedicalExerciseVideos } from "./medical-exercise-video-controller.mjs";

function choice(entry, template) {
  const areas = getMedicalExerciseBodyAreas(entry);
  const item = template || { catalog: entry.id, name: entry.name, area: areas[0] || "" };
  const video = getMedicalExerciseDemonstration(entry)?.videoId;
  const phases = entry?.phases || [];
  const keywords = [item.name, ...areas, ...(entry?.equipment || []), ...phases.map(label)].join(" ").toLowerCase();
  return { entry, item, areas, phases, keywords, video };
}

const catalog = bank.map(entry => choice(entry));
const filter = (key, name, options) => `<select aria-label="${name}" data-filter="${key}">
  <option value="">All ${name.toLowerCase()}s</option>${options.map(x =>
    `<option value="${escape(x)}">${escape(label(x))}</option>`).join("")}</select>`;

function toolbar(hasSaved) {
  return `<div class="rx-picker-tools">
    <div class="rx-picker-search"><input data-filter="query" type="search" aria-label="Search exercise bank"
      placeholder="Name, area or equipment" autocomplete="off"></div>
    ${filter("area", "Body area", [...new Set(catalog.flatMap(x => x.areas))].sort())}
    ${filter("stage", "Stage", ["rehab", "modified", "full", "match"])}
    <label><input type="checkbox" data-filter="video">With video</label>
  </div>
  <div class="rx-picker-sources">
    <div role="group" aria-label="Exercise source">
      ${hasSaved ? `<button type="button" data-source="bank" aria-label="Exercise Bank">Exercise Bank</button>
        <button type="button" data-source="saved" aria-label="Program templates">Program templates</button>` : "<strong>Exercise Bank</strong>"}
    </div>
    <small role="status"></small>
    <button type="button" data-reset hidden>Clear filters</button>
  </div>
  <div class="rx-picker-list" role="group" aria-label="Exercises"></div>
  <section class="rx-picker-detail" aria-label="Exercise preview"></section>`;
}

function thumbnail(video) {
  return `<img src="https://i.ytimg.com/vi/${escape(video)}/hqdefault.jpg" alt="" loading="lazy"
    decoding="async" referrerpolicy="no-referrer">`;
}

function row({ item, areas, video }, index) {
  const info = [areas.map(label).join(" / "), item.dose].filter(Boolean).join(" · ");
  return `<button type="button" data-result="${index}" aria-pressed="false">
    <span class="rx-picker-thumb" aria-hidden="true">${video ? thumbnail(video) : ""}</span>
    <span><strong>${escape(item.name)}</strong><small>${escape(info || "Program template")}</small></span>
  </button>`;
}

function preview({ entry, item, video, phases, areas }) {
  const fact = (title, value) => value ? `<dt>${title}</dt><dd>${escape(value)}</dd>` : "";
  return `<button type="button" data-results>Exercises</button>
    <div class="rx-picker-info">
      ${video ? `<div data-demo><button type="button" data-watch aria-label="Watch demonstration" title="Watch demonstration">${thumbnail(video)}<span></span></button></div>` : ""}
      <h4>${escape(item.name)}</h4>
      ${entry?.intent ? `<p>${escape(entry.intent)}</p>` : ""}
      <dl>${fact("Body area", areas.map(label).join(" / "))}
        ${fact("Stage", phases.map(label).join(" / "))}
        ${fact("Equipment", entry?.equipment?.join(", "))}
        ${fact("Template dose", item.dose)}</dl>
      ${entry?.holdRules?.length ? `<details><summary>Stop or review if</summary>
        <ul>${entry.holdRules.map(rule => `<li>${escape(rule)}</li>`).join("")}</ul></details>` : ""}
    </div>
    <div class="rx-picker-action"><button type="button" class="rx-primary" data-choose>Next: Set dose</button></div>`;
}

// The picker only returns a prescription draft. The existing schedule form owns the write.
export function mountExercisePicker(root, plan, state, choose) {
  const saved = templates(plan).map(x => choice(bank.find(t => t.id === x.catalog), x));
  root.innerHTML = toolbar(saved.length);
  const list = root.querySelector(".rx-picker-list");
  const detail = root.querySelector(".rx-picker-detail");
  const search = root.querySelector("input[type=search]");
  const reset = root.querySelector("[data-reset]");
  const count = root.querySelector('[role="status"]');
  const filters = [...root.querySelectorAll("[data-filter]")];
  const sources = [...root.querySelectorAll("[data-source]")];
  let matches;
  function select(index, showDetail = false) {
    stopMedicalExerciseVideos(detail);
    state.index = index;
    list.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
    if (matches[index]) list.children[index].setAttribute("aria-pressed", "true");
    detail.innerHTML = matches[index] ? preview(matches[index]) : "";
    root.classList.toggle("show-preview", showDetail);
    if (showDetail) detail.querySelector("[data-results]")?.focus({ preventScroll: true });
  }
  function refresh(restore = false) {
    const query = state.query?.trim().toLowerCase() || "";
    matches = (state.source === "saved" ? saved : catalog).filter(x =>
      x.keywords.includes(query) && (!state.area || x.areas.includes(state.area))
      && (!state.stage || x.phases.includes(state.stage)) && (!state.video || x.video));
    reset.hidden = !(query || state.area || state.stage || state.video);
    for (const button of sources) {
      const selected = button.dataset.source === (state.source || "bank");
      button.setAttribute("aria-pressed", String(selected));
      if (selected && count.parentNode !== button) button.append(count);
    }
    count.textContent = String(matches.length);
    root.classList.toggle("is-empty", !matches.length);
    list.innerHTML = matches.length ? matches.map(row).join("") : "<p>No matching exercises</p>";
    select(restore ? state.index || 0 : 0);
    list.scrollTop = restore ? state.scroll || 0 : 0;
  }
  function restoreFilters() {
    for (const el of filters) {
      if (el.type === "checkbox") el.checked = Boolean(state.video);
      else el.value = state[el.dataset.filter] || "";
    }
  }
  root.addEventListener("keydown", event => {
    if (event.altKey || event.ctrlKey || event.metaKey || !matches.length) return;
    const index = event.target.dataset.result;
    if (event.target === search && event.key === "ArrowDown") {
      event.preventDefault();
      list.children[state.index].focus();
    } else if (index !== undefined && ["ArrowUp", "ArrowDown"].includes(event.key)) {
      event.preventDefault();
      const next = Number(index) + (event.key === "ArrowDown" ? 1 : -1);
      if (matches[next]) {
        list.children[next].focus();
        if (detail.clientWidth) select(next);
      }
    }
  });
  root.addEventListener("input", event => {
    const el = event.target;
    if (!el.dataset.filter) return;
    state[el.dataset.filter] = el.type === "checkbox" ? el.checked : el.value;
    refresh();
  });
  root.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    const data = button.dataset;
    if (data.source) {
      state.source = data.source;
      refresh();
    } else if ("reset" in data) {
      Object.assign(state, { query: "", area: "", stage: "", video: false });
      restoreFilters();
      refresh();
      search.focus();
    } else if ("result" in data) {
      state.scroll = list.scrollTop;
      select(Number(data.result), true);
    } else if ("results" in data) {
      select(state.index);
      list.scrollTop = state.scroll;
      list.children[state.index]?.focus({ preventScroll: true });
    } else if ("watch" in data) {
      void mountMedicalExerciseVideo(detail.querySelector("[data-demo]"), matches[state.index].entry, escape, root);
    } else if ("choose" in data) {
      if (list.clientHeight) state.scroll = list.scrollTop;
      choose(matches[state.index].item);
    }
  });
  root.addEventListener("error", event => {
    if (event.target.matches?.("img") && event.target.closest(".rx-picker-thumb, [data-watch]")) event.target.remove();
  }, true);
  restoreFilters();
  refresh(true);
  search.focus({ preventScroll: true });
}
