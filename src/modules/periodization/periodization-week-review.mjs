import { isTeamTraining } from "./periodization-plan-check.mjs";
import { weekDates } from "./periodization-templates.mjs";
import { showCoverage } from "./periodization-coverage.mjs";
import { insightFold } from "./periodization-insights.mjs";
import { bindDeliveryReview } from "./periodization-delivery-panel.mjs";

export function trainingWeek(start, getEvents) {
  const seen = new Set();
  return weekDates(start).flatMap(date => {
    const training = getEvents(date).filter(event => event?.date === date && isTeamTraining(event));
    return training.filter(event => {
      if (!event.id || seen.has(event.id)) return false;
      seen.add(event.id);
      return true;
    }).map(event => ({ id: event.id, date, time: event.time, title: event.title, multiple: training.length > 1 }));
  });
}

function rowLabel(event, getDay) {
  const day = getDay(event.date);
  const date = new Date(event.date + "T12:00:00");
  const label = date.toLocaleDateString("en-US", { weekday: "short" }) + " " + date.getDate();
  const md = String(day.matchDay || "").replace(/^Match Day\s*/, "MD");
  const focus = (day.subPhases?.length ? day.subPhases : day.matchPhases)?.join(", ") || "";
  const session = event.multiple ? [event.time, event.time && event.title === "Training" ? "" : event.title].filter(Boolean).join(" · ") : "";
  return { label, md, focus, session };
}

// The Performance comparison has separate permissions. Coaches without GPS
// access can still review the day-level notes, once per training date.
function showNotesOnly(section, panel, options) {
  if (!options.getInsightsScope?.()) return false;
  const days = trainingWeek(section.dataset.weekFocus, options.getEvents);
  const unique = new Map(days.map(day => [day.date, day]));
  if (!unique.size) return false;
  panel.innerHTML = '<div class="pwr-detail">' + Array.from(unique.values(), event => {
    const { label, md, focus } = rowLabel(event, options.getDay);
    const title = [label, md, focus, event.multiple ? "Shared day notes" : "Session notes"].filter(Boolean).join(" · ");
    return insightFold(event.date, options.escape, title);
  }).join("") + '</div>';
  return true;
}

function rowHtml(event, index, view, options) {
  const { escape } = options;
  const { label, md, focus, session } = rowLabel(event, options.getDay);
  const cell = view.metric.cells[index];
  const day = [md, session].filter(Boolean).join(" · ");
  const values = cell.status ? `<span class="pwr-reason">${escape(cell.status)}</span>` :
    `<span>${cell.gps}</span><span>${cell.difference}</span>`;
  return `<button type="button" class="pwr-line" data-week-session="${index}" aria-pressed="${index === view.index}">
    <span>${escape(label)}<small>${escape(day)}</small></span>
    <span>${escape(focus || "–")}</span><span>${cell.count || "–"}</span>
    <span>${cell.target || "–"}</span>${values}<i aria-hidden="true"></i></button>`;
}

function showDetail(view, options) {
  const { panel, events, index, metric } = view;
  for (const row of panel.querySelectorAll("[data-week-session]")) {
    row.setAttribute("aria-pressed", String(Number(row.dataset.weekSession) === index));
  }
  const event = events[index];
  const { label, md, focus, session } = rowLabel(event, options.getDay);
  const title = [label, md, session, focus].filter(Boolean).join(" · ");
  const { count, status, target } = metric.cells[index];
  const info = count ? count + (count === 1 ? " matched player" : " matched players") :
    [status, target ? "Plan only" : ""].filter(Boolean).join(" · ");
  const notes = options.getInsightsScope?.()
    ? insightFold(event.date, options.escape, event.multiple ? "Session notes for this day" : "Session notes") : "";
  panel.querySelector(".pwr-detail").innerHTML = `
    <div><strong>${options.escape(title)}</strong><small>${options.escape(info)}</small></div>
    ${notes}`;
}

function showList(view, options) {
  const { panel, events, metric } = view;
  const count = metric.cells.filter(cell => cell.count).length;
  panel.innerHTML = `
    <div class="pwr-line pwr-head"><span>Session</span><span>Focus</span><span>Players</span>
      <span>Target</span><span>GPS</span><span>Diff.</span></div>
    ${events.map((event, i) => rowHtml(event, i, view, options)).join("")}
    <div class="pwr-detail" aria-live="polite"></div>
    <small class="pwr-foot">GPS averages · ${count} of ${events.length} ${events.length === 1 ? "session" : "sessions"} comparable · Training only</small>`;
  showDetail(view, options);
}

function setMode(section, mode) {
  section.querySelector("[data-week-plan]").hidden = mode !== "plan";
  section.querySelector(".pwr-toolbar label").hidden = true;
  for (const tab of section.querySelectorAll("[data-week-mode]")) {
    tab.setAttribute("aria-pressed", String(tab.dataset.weekMode === mode));
  }
  for (const panel of section.querySelectorAll("[data-week-review], [data-week-coverage]")) {
    panel.hidden = !panel.hasAttribute("data-week-" + mode);
    panel.replaceChildren();
  }
}

export function bindWeekReview(board, options, win) {
  const views = new WeakMap();
  const delivery = bindDeliveryReview(options, win);
  function reset(section) {
    if (!section) return;
    options.focusPlanner?.close(section);
    views.delete(section);
    setMode(section, "plan");
  }
  function current(view) {
    return view?.section && views.get(view.section) === view && view.panel.isConnected && !view.section.hidden &&
      !view.panel.hidden && options.getScope() === view.scope;
  }
  function message(panel, text) {
    panel.innerHTML = '<p class="pwr-status" role="status"></p>';
    panel.firstElementChild.textContent = text;
  }

  async function showReview(section, retainedDelivery) {
    const review = section.querySelector("[data-week-review]");
    if (!review.hidden) return;
    views.delete(section);
    setMode(section, "review");
    // GPS and notes may finish loading or switch metrics during a tactical review.
    const panel = review.ownerDocument.createElement("div");
    review.append(panel);
    if (retainedDelivery) review.prepend(retainedDelivery);
    else if (options.getDeliveryScope?.()) delivery.mount(review, section.dataset.weekFocus);
    const scope = options.getScope?.();
    if (!scope) {
      if (!showNotesOnly(section, panel, options)) message(panel, "Performance review is unavailable for this account.");
      return;
    }
    const start = section.dataset.weekFocus;
    const events = trainingWeek(start, options.getEvents);
    if (!events.length) return message(panel, "No linked team training in Schedule.");
    const view = { section, panel, scope, events };
    views.set(section, view);
    message(panel, "Loading weekly review...");
    try {
      const { loadWeekComparison } = await import("./periodization-comparison.mjs");
      if (!current(view)) return;
      const metrics = await loadWeekComparison(start, events, async () => {
        const token = await options.getToken();
        return current(view) ? token : "";
      });
      if (!current(view)) return;
      const select = section.querySelector("[data-week-metric]");
      view.metrics = metrics;
      view.metric = metrics.find(metric => metric.key === "hsr") || metrics[0];
      view.index = Math.max(0, view.metric.cells.findIndex(cell => cell.count));
      select.innerHTML = metrics.map(m => `<option value="${m.key}">${m.name}</option>`).join("");
      select.value = view.metric.key;
      select.closest("label").hidden = false;
      showList(view, options);
    } catch (error) {
      if (!current(view)) return;
      if (error.status === 403 || error.status === 401) {
        if (!showNotesOnly(section, panel, options)) message(panel, "Performance review access denied.");
        return;
      }
      view.metric = { cells: events.map(() => ({ status: "GPS unavailable" })) };
      view.index = 0;
      showList(view, options);
    }
  }

  win?.addEventListener?.("platform:user-change", event => {
    const user = event.detail?.user;
    const currentUser = win.platformAuthStore?.getCurrentUser?.();
    const confirmed = user?.id && user.id === currentUser?.id && user.role === currentUser.role &&
      user.status === currentUser.status && user.status !== "paused";
    for (const section of board?.querySelectorAll?.("[data-week-focus]") || []) {
      if (!confirmed || !options.focusPlanner?.isCurrentFor?.(section)) reset(section);
    }
  });
  return {
    reset,
    resume(section, root) {
      if (delivery.belongsToCurrentCoach(root)) return showReview(section, root);
    },
    click(target) {
      if (target.closest("[data-delivery]")) return delivery.click(target);
      const section = target.closest("[data-week-focus]");
      const mode = target.closest("[data-week-mode]")?.dataset.weekMode;
      if (mode && mode !== "plan") options.focusPlanner?.close(section);
      if (mode === "plan") return reset(section);
      if (mode === "review") return showReview(section);
      if (mode === "coverage") {
        const panel = section.querySelector("[data-week-coverage]");
        if (!panel.hidden) return;
        setMode(section, mode);
        views.set(section, showCoverage(panel, section.dataset.weekFocus, options));
        return;
      }
      if (target.closest("[data-week-coverage]")) return views.get(section)?.click?.(target);
      const row = target.closest("[data-week-session]");
      if (!row) return;
      const view = views.get(section);
      if (!current(view)) return reset(section);
      view.index = Number(row.dataset.weekSession);
      showDetail(view, options);
    },
    change(select) {
      if (select.closest("[data-delivery]")) return delivery.change(select);
      const section = select.closest("[data-week-focus]");
      const view = views.get(section);
      if (select.closest("[data-week-coverage]")) return view?.change?.();
      if (!current(view)) return reset(section);
      view.metric = view.metrics.find(metric => metric.key === select.value);
      showList(view, options);
    },
  };
}
