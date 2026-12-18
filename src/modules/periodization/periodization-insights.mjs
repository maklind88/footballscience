const stamp = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

export function insightFold(date, escape, label = "Session notes") {
  return `<details class="periodization-disclosure" data-insight-fold="${escape(date)}">
    <summary>${escape(label)}<small>Session Planner</small></summary>
    <div data-insight-content aria-live="polite"></div>
  </details>`;
}

export function insightDates(days, escape) {
  const buttons = days.map(day => `<button type="button" data-insight-date="${escape(day.date)}" aria-pressed="false">
    <time datetime="${escape(day.date)}">${stamp.format(Date.parse(day.date))} <b>${escape(day.md)}</b></time>
  </button>`).join("");
  return `<div class="ptc-dates" data-insight-dates>
    <strong>Previous Session Insights</strong>
    <div role="group" aria-label="Planned dates">${buttons}</div>
    <div data-insight-content aria-live="polite" hidden></div>
  </div>`;
}

function showNotes(panel, date, notes) {
  const doc = panel.ownerDocument;
  const heading = doc.createElement("strong");
  heading.textContent = "Session Planner · " + stamp.format(Date.parse(date)) + " · Full day";
  panel.replaceChildren(heading);
  for (const { label, title, note } of notes) {
    const block = doc.createElement("div");
    block.className = "periodization-session-note-item";
    const name = doc.createElement("b");
    const body = doc.createElement("span");
    name.textContent = [label, /^(new exercise|empty block|not set)$/i.test(title) ? "" : title]
      .filter(Boolean).join(" · ") || "Session block";
    body.textContent = note;
    block.append(name, body);
    panel.append(block);
  }
  if (!notes.length) panel.append("No block notes for this day.");
}

// Never use the local Sessions working copy for this restricted cross-workspace view.
export function bindSessionInsights(board, options, win) {
  if (!board?.addEventListener || !options?.getInsightsScope) return;
  const requests = new WeakMap();

  function clear(panel) {
    requests.get(panel)?.abort();
    requests.delete(panel);
    panel.replaceChildren();
    panel.hidden = true;
  }

  async function load(container, date) {
    const panel = container.querySelector("[data-insight-content]");
    clear(panel);
    const scope = options.getInsightsScope();
    if (!scope) return;
    const request = new AbortController();
    requests.set(panel, request);
    const current = () => requests.get(panel) === request && panel.isConnected &&
      (!container.matches("details") || container.open) && options.getInsightsScope() === scope;
    panel.hidden = false;
    panel.textContent = "Loading session notes...";
    try {
      const token = await options.getToken();
      if (!current()) return;
      if (!token) return clear(panel);
      const response = await fetch("/api/app-state?periodizationInsights=" + encodeURIComponent(date), {
        headers: { Authorization: "Bearer " + token }, cache: "no-store", signal: request.signal,
      });
      if (!current()) return;
      if (response.status === 401 || response.status === 403) {
        revoke();
        return;
      }
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!current()) return;
      if (data?.ok !== true || data.date !== date || !Array.isArray(data.notes)) throw new Error();
      showNotes(panel, date, data.notes);
    } catch {
      if (current()) panel.textContent = "Session notes are unavailable.";
    } finally {
      if (requests.get(panel) === request) {
        if (!current()) clear(panel);
        else requests.delete(panel);
      }
    }
  }

  board.addEventListener("toggle", ({ target }) => {
    if (!target.matches?.("[data-insight-fold]")) return;
    if (!target.open) clear(target.querySelector("[data-insight-content]"));
    else load(target, target.dataset.insightFold);
  }, true);
  board.addEventListener("click", ({ target }) => {
    const button = target.closest?.("[data-insight-date]");
    if (!button) return;
    const group = button.closest("[data-insight-dates]");
    const open = button.getAttribute("aria-pressed") !== "true";
    for (const item of group.querySelectorAll("[data-insight-date]")) {
      item.setAttribute("aria-pressed", String(open && item === button));
    }
    if (open) load(group, button.dataset.insightDate);
    else clear(group.querySelector("[data-insight-content]"));
  });
  function reset() {
    for (const panel of board.querySelectorAll("[data-insight-content]")) clear(panel);
    for (const fold of board.querySelectorAll("[data-insight-fold]")) fold.open = false;
    for (const button of board.querySelectorAll("[data-insight-date]")) button.setAttribute("aria-pressed", "false");
  }
  function revoke() {
    reset();
    for (const fold of board.querySelectorAll("[data-insight-fold]")) fold.remove();
    for (const group of board.querySelectorAll("[data-insight-dates]")) {
      group.removeAttribute("data-insight-dates");
      group.replaceChildren(...group.querySelectorAll("time"));
    }
  }
  win?.addEventListener?.("platform:user-change", revoke);
  win?.addEventListener?.("pagehide", reset);
}
