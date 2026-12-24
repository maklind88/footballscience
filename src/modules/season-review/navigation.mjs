import { reflectionList } from "./search.mjs";

export function changeSeason(state, season, page = "reflections") {
  state.selected.clear();
  Object.assign(state, { season, page, selecting: false, showAllDue: false, filters: {}, returnTo: null });
}

// A follow-up keeps its ID when a check-in moves it to the next date or match.
export function reminderSeason(model, reminder) {
  if (!reminder?.id || reminder.teamId !== model.teamId || reminder.clubId !== model.clubId) return;
  const item = model.followUps.find(f => f.id === reminder.id);
  if (item?.status !== "open" || item.seasonId !== reminder.seasonId ||
      item.dueDate !== (reminder.dueDate ?? "") || (item.nextMatch ?? 0) !== (reminder.nextMatch ?? 0)) return;
  return model.seasons.find(s => s.id === item.seasonId);
}

function reveal(element) {
  if (!element) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: "start", behavior: "instant" });
}

export function jump(root, id) {
  if (/^(index|b\d+)$/.test(id)) reveal(root.querySelector("#sr-block-" + id));
}

function scrollParent(root) {
  const { defaultView: win, scrollingElement } = root.ownerDocument;
  for (let node = root.parentElement; node; node = node.parentElement) {
    if (/(auto|scroll)/.test(win.getComputedStyle(node).overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return scrollingElement;
}

function toggleReader(root, state, render) {
  const toolbar = root.querySelector(".sr-reader-tools");
  const edge = toolbar.getBoundingClientRect().bottom;
  const anchor = Array.from(root.querySelectorAll(".srd-body [id]"))
    .find(el => el.getBoundingClientRect().bottom > edge);
  const top = anchor?.getBoundingClientRect().top;
  const scroller = scrollParent(root);
  const offscreen = root.querySelector(".sr-original").getBoundingClientRect().top > root.ownerDocument.defaultView.innerHeight - 100;
  const contents = root.querySelector(".srd-index");
  const indexScroll = contents.scrollTop;
  const expanded = [...contents.querySelectorAll("details")].map(el => el.open);
  state.selecting = !state.selecting;
  render();
  const index = root.querySelector(".srd-index");
  index.querySelectorAll("details").forEach((el, i) => { el.open = expanded[i]; });
  index.scrollTop = indexScroll;
  root.querySelector("[data-sr-action=select-mode]").focus({ preventScroll: true });
  if (offscreen && state.selecting) return root.querySelector(".sr-original").scrollIntoView({ block: "start" });
  if (anchor) scroller.scrollTop += root.querySelector("#" + anchor.id).getBoundingClientRect().top - top;
}

function returnPoint(root, state, control) {
  const { page, filters, season } = state;
  const { srAction, ref } = control.dataset;
  const expanded = root.querySelector("[data-sr-filters] details")?.open;
  return { page, filters, seasonId: season.id, srAction, ref, expanded, showAllDue: state.showAllDue, scroll: scrollParent(root).scrollTop };
}

function restore(root, state, render) {
  const point = state.returnTo;
  const season = state.model.seasons.find(s => s.id === point.seasonId);
  changeSeason(state, season, point.page);
  state.filters = point.filters;
  state.showAllDue = point.showAllDue;
  render();
  const details = root.querySelector("[data-sr-filters] details");
  if (details) details.open = point.expanded;
  const control = [...root.querySelectorAll("[data-sr-action]")].find(el =>
    el.dataset.srAction === point.srAction && el.dataset.ref === point.ref);
  if (control?.closest("details")) control.closest("details").open = true;
  control?.focus({ preventScroll: true });
  scrollParent(root).scrollTop = point.scroll;
}

export function revealDue(root) {
  const heading = root.querySelector(".sr-agenda-due h3");
  if (heading) {
    heading.tabIndex = -1;
    reveal(heading);
  }
}

export function revealFollow(root, id, index) {
  const row = [...root.querySelectorAll("[data-sr-item]")].find(el => el.dataset.srItem === id);
  const entry = row?.querySelector(`[data-sr-entry="${Number(index)}"]`);
  if (entry) entry.closest("details").open = true;
  reveal(entry || row);
}

export function updateResults(root, state, scroll = false) {
  const results = root.querySelector("[data-sr-results]");
  results.innerHTML = reflectionList(state);
  if (scroll) reveal(results);
}

export function navigate(root, state, control, render, message) {
  const { srAction: action, ref } = control.dataset;
  const { model } = state;
  const top = () => root.parentElement.scrollIntoView({ block: "start" });
  const season = id => model.seasons.find(s => s.id === id);
  if (action === "select-mode") return toggleReader(root, state, render);
  if (action === "toggle-due") {
    state.showAllDue = !state.showAllDue;
    render();
    root.querySelector("[data-sr-action=toggle-due]")?.focus({ preventScroll: true });
    return;
  }
  if (action === "jump") return jump(root, ref);
  if (action === "return" && state.returnTo) return restore(root, state, render);
  if (action === "search-page") {
    state.filters.page = Number(ref);
    return updateResults(root, state, true);
  }
  if (action === "back" || action === "open-season") {
    const target = season(action === "back" ? state.homeSeasonId : ref);
    if (!target) return message("This season is no longer available.");
    changeSeason(state, target, ["reflections", "coaches"].includes(state.page) ? state.page : "summary");
    render();
    return top();
  }
  if (action === "original" || action === "search-block") {
    const [sourceId, blockId] = ref.includes("/") ? ref.split("/") : [model.document?.seasonId, ref];
    const target = state.parsedBySeason?.has(sourceId) ? season(sourceId) : null;
    if (!target) return message("This original is no longer available.");
    const point = state.returnTo || returnPoint(root, state, control);
    changeSeason(state, target, "reader");
    state.returnTo = point;
    render();
    return blockId && blockId !== "index" ? jump(root, blockId) : top();
  }
  if (action === "search-follow" || action === "open-follow") {
    const [id, index] = ref.split("/");
    const item = model.followUps.find(f => f.id === id);
    const target = season(item?.seasonId);
    if (!target) return message("This follow-up is no longer available.");
    const point = action === "search-follow" ? returnPoint(root, state, control) : state.returnTo;
    changeSeason(state, target, "follow");
    state.showAllDue = true;
    state.returnTo = point;
    render();
    return revealFollow(root, id, index);
  }
  if (action === "page") {
    if (state.page === "reader") {
      state.selecting = false;
      state.selected.clear();
    }
    state.page = ref;
    state.returnTo = null;
    render();
    top();
  }
}
