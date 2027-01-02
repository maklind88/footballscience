import { dateLabel, isValidDate, weekDates, weekRangeLabel } from "./performance-overview.mjs";

const ratings = ["sleepQuality", "fatigue", "stress", "soreness"];

function testResults(data, week) {
  const rows = data?.wellness;
  const days = weekDates(week);
  if (data?.ok !== true || data.week !== week || !Array.isArray(rows) || rows.length > days.length ||
      new Set(rows.map(row => row?.date)).size !== rows.length) throw new Error("Invalid test week");
  for (const row of rows) {
    if (row?.source !== "player" || !days.includes(row.date) || "playerId" in row ||
        !ratings.every(key => typeof row[key] === "string" && /^[1-5] \/ 5$/.test(row[key])) ||
        ratings.reduce((total, key) => total + Number(row[key][0]), 0) / 4 !== row.wellnessScore ||
        (row.editedAt !== undefined && (typeof row.editedAt !== "string" || !Number.isFinite(Date.parse(row.editedAt))))) {
      throw new Error("Invalid test result");
    }
  }
  if (!rows.length) return '<p role="status" class="pr-placeholder">No test check-ins this week.</p>';
  return `<div class="pr-table-wrap" tabindex="0" role="region" aria-label="Test check-ins">
    <table class="pr-table pr-checkin-table" aria-label="Test Spelare ratings"><thead><tr>
      <th scope="col">Day</th><th scope="col">Wellness</th><th scope="col">Sleep quality</th>
      <th scope="col">Fatigue</th><th scope="col">Stress</th><th scope="col">Soreness</th>
    </tr></thead><tbody>${rows.sort((a, b) => b.date.localeCompare(a.date)).map(row => `<tr>
      <th scope="row">${dateLabel(row.date)}</th><td><strong>${row.wellnessScore} / 5</strong>${row.editedAt ? "<small>Edited</small>" : ""}</td>
      ${ratings.map(key => `<td>${row[key]}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}

// Keep the test request, results and controls entirely outside the team reports
// and the RPE form. Refreshing the test must preserve unsaved selections.
export function createWellnessTest(root, getToken, active) {
  let current;

  function reset() {
    current?.lifetime.abort();
    current?.request?.abort();
    current?.toggle.remove();
    current?.panel.remove();
    current = undefined;
  }

  function build(week) {
    const doc = root.ownerDocument;
    const toggle = doc.createElement("button");
    toggle.type = "button";
    toggle.className = "pr-source";
    toggle.textContent = "Test Spelare";
    toggle.dataset.prFocus = "wellness-test";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", "pr-wellness-test");
    const panel = doc.createElement("section");
    panel.id = "pr-wellness-test";
    panel.className = "pr-panel pr-checkin-section";
    panel.hidden = true;
    panel.setAttribute("aria-labelledby", "pr-wellness-test-title");
    panel.innerHTML = `<header class="pr-panel-head"><div>
      <h2 id="pr-wellness-test-title">Test Spelare · Wellness</h2>
      <p>${weekRangeLabel(weekDates(week).map(date => ({ date })))} · Read only · Excluded from team reports</p></div>
      <button type="button" class="pr-source" data-pr-focus="wellness-test-refresh">Refresh test</button>
    </header><div aria-live="polite"></div>`;
    const content = panel.lastElementChild;
    const refresh = panel.querySelector("button");
    const state = { week, toggle, panel, lifetime: new AbortController() };
    doc.defaultView.addEventListener("platform:user-change", reset, { signal: state.lifetime.signal });
    doc.defaultView.addEventListener("pagehide", reset, { signal: state.lifetime.signal });
    const visible = () => current === state && active() && root.contains(panel) && !panel.hidden;

    async function load() {
      if (state.request || !visible()) return;
      const controller = new AbortController();
      state.request = controller;
      refresh.disabled = true;
      content.textContent = "Loading test check-ins…";
      try {
        const token = await getToken();
        if (!visible() || controller.signal.aborted) return;
        if (!token) return reset();
        const params = new URLSearchParams({ view: "wellness-test", week });
        const response = await fetch(`/api/performance-load-plan?${params}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12000)]),
        });
        if (!visible() || controller.signal.aborted) return;
        if (response.status === 401 || response.status === 403) return reset();
        if (!response.ok) throw new Error("Test unavailable");
        const data = await response.json();
        if (visible() && !controller.signal.aborted) content.innerHTML = testResults(data, week);
      } catch {
        if (visible() && !controller.signal.aborted) content.textContent = "Test check-ins unavailable. Refresh to try again.";
      } finally {
        if (state.request === controller) {
          state.request = null;
          refresh.disabled = false;
        }
      }
    }

    refresh.addEventListener("click", load);
    toggle.addEventListener("click", () => {
      if (current !== state || !active()) return;
      panel.hidden = !panel.hidden;
      toggle.setAttribute("aria-expanded", String(!panel.hidden));
      if (!panel.hidden) return load();
      state.request?.abort();
      state.request = null;
      content.replaceChildren();
    });
    return state;
  }

  function mount(view) {
    if (view?.phase !== "ready" || view.playerId || view.canViewWellnessTest !== true ||
        !isValidDate(view.week) || !active()) return reset();
    const tools = root.querySelector("[data-pr-checkin-tools]");
    if (!tools) return reset();
    if (current?.week !== view.week) reset();
    current ??= build(view.week);
    tools.append(current.toggle);
    tools.after(current.panel);
  }

  return { mount, reset };
}
