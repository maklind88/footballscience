import { defaultEscapeHtml as escapeHtml } from "../../core/default-escape-html.mjs";
import { uuidPattern } from "./medical-wellness-body-report-model.mjs";
import { dailyBoards } from "./medical-field-state.mjs";
import { createMedicalRehabFieldRenderer } from "./medical-rehab-field-renderer.mjs";
import { getSelectedMedicalProgramId } from "./medical-program-selection.mjs";
import { action, calendar, clipboardBar, copySelection, daily, issueDetails, label, monday, outsidePlan,
  pasteBlock, shift } from "./rehab-calendar.mjs";
import { createRehabDialog } from "./rehab-dialog.mjs";
import { mountRehabAgenda } from "./medical-player-rehab-agenda.mjs";

const clamp = (day, plan) => day < plan.startDate ? plan.startDate : day > plan.endDate ? plan.endDate : day;
const unavailable = "Could not load rehab. Try again.";
const endpoint = "/api/medical?view=rehab-schedule";

function mountProgram(panel, state, overlay, request, selected, remember) {
  const { player, plan } = state;
  const target = { playerId: player.id, planId: plan.id };
  const doc = panel.ownerDocument;
  const head = doc.createElement("div");
  head.className = "rx-header";
  const legacy = panel.querySelector(".rehab-session");
  const pitch = panel.querySelector(".medical-field-preview");
  const dayPanel = doc.createElement("div");
  dayPanel.className = "rehab-session rx-date";
  const notice = doc.createElement("div");
  notice.className = "rx-notice";
  notice.setAttribute("role", "status");
  const { renderFieldPreview } = createMedicalRehabFieldRenderer({ escapeHtml });
  const { dialog, show } = createRehabDialog(panel, state, save, item => request({
    ...target, action: "image", day: state.date, exerciseId: item.id,
    revision: state.days.find(x => x.day === state.date)?.revision,
  }));
  panel.prepend(head, notice);
  legacy.before(dayPanel);
  const active = () => head.isConnected && selected();
  let seq = 0;

  function updateClipboard() {
    head.querySelector(".rx-clipboard").innerHTML = clipboardBar(state);
  }

  function display() {
    remember(state.date, state.templates);
    const outside = outsidePlan(state.date, plan);
    panel.classList.toggle("rx-follow", !state.templates && (outside || Boolean(state.follow)));
    head.innerHTML = state.templates ? action("schedule", "Back to week", "rx-link") +
      "<strong>Program templates</strong><small>Not shared with player</small>" : calendar(state);
    legacy.hidden = !state.templates;
    dayPanel.hidden = state.templates;
    const old = panel.querySelector(".medical-field-preview");
    if (state.templates) {
      if (old !== pitch) old.replaceWith(pitch);
      dailyBoards.delete(overlay);
      return;
    }
    updateClipboard();
    dayPanel.innerHTML = daily(state);
    if (!pitch || !overlay) return;
    if (outside) {
      dailyBoards.delete(overlay);
      old.replaceWith(pitch.cloneNode(false));
      return;
    }
    const { date } = state;
    const row = state.days.find(x => x.day === date);
    const dayPlan = { ...plan, medicalBoard: { fieldDrawing: row?.drawing, exercises: [] } };
    const box = doc.createElement("template");
    box.innerHTML = renderFieldPreview({ plan: dayPlan, player });
    const preview = box.content.firstElementChild;
    if (date < state.today || row?.rest) {
      preview.querySelector("button[data-medical-open-board-plan]")?.remove();
      preview.querySelector(".medical-field-picture")?.removeAttribute("data-medical-open-board-plan");
    }
    old.replaceWith(preview);
    dailyBoards.set(overlay, { plan: dayPlan, label: label(date) + " · Staff only",
      save: drawing => active() && state.date === date && !state.templates &&
        save({ action: "board", drawing, revision: row?.revision ?? 0 }) });
  }

  let refreshing = false;
  panel.addEventListener("medical:refresh-schedule", async () => {
    if (!active() || !state.date || refreshing || head.inert || state.busy || dialog.open || state.templates) return;
    refreshing = true;
    try {
      await load(state.date, "", "", true);
    } finally {
      refreshing = false;
    }
  });

  async function load(date, message = "", focusKey = "", background = false) {
    const n = ++seq;
    const first = monday(date);
    const preview = panel.querySelector(".medical-field-preview");
    if (!background) {
      head.inert = dayPanel.inert = true;
      if (preview) preview.inert = true;
      notice.textContent = "Loading week...";
    }
    const current = () => seq === n && active() && (!background ||
      (date === state.date && !state.busy && !dialog.open && !state.templates));
    try {
      const data = await request({ ...target, first, last: shift(first, 6) });
      if (!current()) return;
      if (background && state.today === data.today && state.canReview === data.canReview &&
          state.connected === data.connected && JSON.stringify(state.days) === JSON.stringify(data.days)) return;
      if (!state.date && first !== monday(clamp(data.today, plan))) return load(clamp(data.today, plan));
      state.date = state.date ? date : clamp(data.today, plan);
      state.days = data.days;
      state.today = data.today;
      state.canReview = data.canReview;
      state.connected = data.connected;
      display();
      notice.textContent = data.connected ? message : "Player account not connected. Schedule is staff only.";
    } catch (error) {
      if (!current()) return;
      if (error.status === 401 || error.status === 403) {
        state.days = [];
        state.clipboard = null;
        state.date = "";
        head.replaceChildren();
        dayPanel.replaceChildren();
        if (preview) preview.replaceChildren();
        dailyBoards.delete(overlay);
      }
      const picker = head.querySelector('input[type="date"]');
      if (picker) picker.value = state.date;
      notice.innerHTML = escapeHtml(message + " " + unavailable) + action("retry:" + date, "Retry");
    } finally {
      if (!background && seq === n) {
        head.inert = dayPanel.inert = false;
        if (preview) preview.inert = false;
        if (focusKey && active() && doc.activeElement === doc.body) {
          head.querySelector(`[data-rx="${focusKey}"]`)?.focus({ preventScroll: true });
        }
      }
    }
  }

  async function save(command) {
    if (!active() || state.busy || outsidePlan(state.date, plan)) return false;
    const date = command.day || state.date;
    const revision = state.days.find(x => x.day === date)?.revision ?? 0;
    state.busy = true;
    const paste = command.action === "paste" && head.querySelector("[data-rx=paste]");
    if (paste) {
      paste.disabled = true;
      paste.textContent = "Pasting...";
    }
    try {
      const data = await request({ ...target, day: date, revision, ...command }, true);
      if (!active()) return false;
      const message = command.action === "review" ? "Reviewed" : command.action === "board" ?
        "Drawing saved for staff." : paste ? "Pasted to " + label(date) + " · Updated in FS Player." :
          "Saved · " + data.count + (data.count === 1 ? " day" : " days") + " updated in FS Player.";
      await load(date, data.connected ? message : "Saved");
      return true;
    } catch (error) {
      if (active()) {
        const target = dialog.open ? dialog.querySelector("[data-save-alert]") : notice;
        target.textContent = error.reason || "Could not confirm save. Reload the week to check.";
        if (!dialog.open) notice.insertAdjacentHTML("beforeend", action("retry", "Reload week"));
      }
      return false;
    } finally {
      if (paste?.isConnected) updateClipboard();
      state.busy = false;
    }
  }

  function click(event) {
    const button = event.target.closest("[data-rx]");
    if (!button || !active() || state.busy) return;
    const [key, index] = button.dataset.rx.split(":");
    const date = state.date || clamp(state.today, plan);
    if (key === "retry") return load(index || date);
    if (key === "copy-day" || key === "copy-exercise" || key === "clear-copy") {
      state.clipboard = key === "clear-copy" ? null : copySelection(state.days.find(x => x.day === date), index);
      updateClipboard();
      const week = head.querySelector(".rx-week");
      week.querySelector('[aria-pressed="true"]')?.focus({ preventScroll: true });
      if (state.clipboard) week.scrollIntoView({ block: "nearest" });
      return;
    }
    if (key === "paste") {
      if (!state.clipboard || pasteBlock(state)) return;
      const { source, sourceRevision, exerciseId } = state.clipboard;
      return save({ action: "paste", source, sourceRevision, exerciseId });
    }
    if (key === "jump") {
      const input = head.querySelector('input[type="date"]');
      input.value = date;
      try {
        input.showPicker();
      } catch {
        input.focus();
      }
      return;
    }
    if (key === "prev" || key === "next") return load(shift(date, key === "prev" ? -7 : 7), "", key);
    if (key === "today") return load(state.today, "", key);
    if (key === "plan") return load(clamp(date, plan), "", "jump");
    if (key === "schedule") {
      state.templates = false;
      return load(date);
    }
    if (key === "day" || key === "inspect") {
      state.date = index;
      state.follow = false;
    } else if (key === "follow") state.follow = !state.follow;
    else if (key === "templates") state.templates = true;
    else if (key === "rest" || key === "unset") return save({ action: key });
    else return show(key, index);
    notice.textContent = "";
    display();
    if (key === "day") head.querySelector('.rx-day[aria-pressed="true"]')?.focus({ preventScroll: true });
  }
  head.addEventListener("change", event => {
    const input = event.target;
    if (input.type !== "date" || !active() || state.busy) return;
    if (!input.value || !input.validity.valid) {
      input.value = state.date;
      return;
    }
    state.follow = false;
    void load(input.value, "", "jump");
  });
  for (const el of [head, dayPanel, notice]) el.addEventListener("click", click);
  return templates => {
    state.clipboard = null;
    state.templates = templates;
    if (templates) {
      state.follow = false;
      notice.textContent = "";
      return display();
    }
    return load(state.date || clamp(state.today, plan));
  };
}

function openLink(row, plans, text = "Open rehab") {
  if (!plans.some(x => x.plan.id === row.planId && x.player.id === row.playerId)) return "";
  return `<button type="button" data-medical-open-program-detail="${escapeHtml(row.planId)}" data-rx-open="${row.day}">${text}</button>`;
}

function participation(items, start, today, name, plans) {
  const through = [shift(start, 6), today].sort()[0];
  const groups = new Map();
  for (const { row, x } of items) {
    if (row.day < start || row.day > through) continue;
    const g = groups.get(row.planId) || { row, done: 0, issue: 0, planned: 0 };
    g[x.response?.state || "planned"]++;
    groups.set(row.planId, g);
  }
  const lines = [...groups.values()].map(({ row, done, issue, planned }) =>
    `<div class="rx-line"><b>${name(row)}</b><span>${done} completed · ${issue} problems · ${planned} no response</span>
      <span>${openLink(row, plans)}</span></div>`).join("");
  return `<div class="rx-bar"><h3>Rehab participation</h3><div>
    ${action("earlier", "", "rx-arrow reverse", 'aria-label="Previous rehab week"' + (start <= shift(today, -83) ? " disabled" : ""))}
    <strong>${label(start)} – ${label(through)}</strong>
    ${action("later", "", "rx-arrow", 'aria-label="Next rehab week"' + (through === today ? " disabled" : ""))}
    </div></div>${lines || "<p>No exercises due this week</p>"}`;
}

async function mountTeam(host, tab, today, request, getPlayer, current, plans) {
  const section = host.ownerDocument.createElement("section");
  section.className = "rx-reports";
  section.hidden = true;
  host.append(section);
  let start = monday(today);
  let generation = 0;
  section.addEventListener("medical:refresh-schedule", refresh);
  async function refresh() {
    const seq = ++generation;
    try {
      const data = await request({ first: tab === "season" ? shift(monday(today), -84) : shift(today, -29), last: today });
      if (!current() || seq !== generation) return;
      const items = data.days.flatMap(row => row.exercises.map(x => ({ row, x }))).reverse();
      const problems = items.filter(({ x }) => x.response?.state === "issue");
      const done = items.filter(({ x }) => x.response?.state === "done").length;
      const title = "<h3>Rehab <small>Last 30 days</small></h3>";
      const name = row => escapeHtml(getPlayer(row.playerId)?.name || "Player");
      if (tab === "signals") {
        section.innerHTML = problems.length ? title + problems.map(({ row, x }, i) =>
          "<article><div class='rx-bar'><b>" + name(row) + "</b>" + openLink(row, plans) + "</div>" +
          issueDetails(x, row.day, data.canReview || row.canReview, i) + "</article>").join("") : "";
      } else if (tab === "season") {
        if (!items.length) {
          section.replaceChildren();
          section.hidden = true;
          return;
        }
        section.hidden = false;
        const render = () => { section.innerHTML = participation(items, start, today, name, plans); };
        section.onclick = event => {
          const dir = event.target.closest("[data-rx]")?.dataset.rx;
          if (dir !== "earlier" && dir !== "later") return;
          start = shift(start, dir === "earlier" ? -7 : 7);
          render();
        };
        return render();
      } else {
        section.innerHTML = !done && !problems.length ? "" : title + items.filter(({ x }) => x.response)
          .map(({ row, x }) => `<div class="rx-line"><span>${label(row.day)} · ${name(row)}</span>
          <b>${escapeHtml(x.name)} · ${escapeHtml(x.dose)}</b><span>${x.response.state === "done" ? "Done" :
            x.response.reviewedAt ? "Problem reviewed" : "Problem"} ${openLink(row, plans)}</span></div>`).join("");
      }
      section.hidden = !section.innerHTML;
      section.onclick = async event => {
        const target = event.target.closest("[data-rx]");
        if (!target || target.disabled || !target.dataset.rx.startsWith("review:")) return;
        const problem = problems[Number(target.dataset.rx.split(":")[1])];
        if (!problem || !(data.canReview || problem.row.canReview)) return;
        target.disabled = true;
        const { row, x } = problem;
        try {
          const { playerId, planId, day, revision } = row;
          await request({ playerId, planId, day, revision, action: "review", exerciseId: x.id }, true);
          await refresh();
        } catch {
          target.textContent = "Review not confirmed. Reload";
          target.disabled = false;
          section.onclick = refresh;
        }
      };
    } catch (e) {
      if (!current() || seq !== generation) return;
      if (e.status === 403 || e.status === 401) {
        section.replaceChildren();
        section.hidden = true;
        return;
      }
      section.hidden = false;
      section.innerHTML = unavailable + action("retry", "Retry");
      section.onclick = refresh;
    }
  }
  await refresh();
}

export function createRehabMount({ getCurrentUser, getWorkspaceTeamId, getAccessToken, fetchImpl = fetch, getPlayer }) {
  const dates = new Map();
  let templatePlanId = "";
  let agendaSelection;
  let dispose;
  return (workspace, summary, tab, sameScope) => {
    dispose?.();
    if (!sameScope) dates.clear();
    if (!sameScope || tab !== "programs") templatePlanId = "";
    const agenda = workspace.querySelector?.("[data-rehab-agenda]");
    if (!sameScope || !agenda || agendaSelection?.planId !== agenda.dataset.rehabAgenda ||
        agendaSelection?.playerId !== agenda.dataset.rehabPlayer) agendaSelection = null;
    const hasTeamSchedule = ["programs", "history", "signals", "season", "availability"].includes(tab);
    if (!agenda && !hasTeamSchedule) return;
    const user = getCurrentUser?.();
    const teamId = getWorkspaceTeamId?.();
    const overview = workspace.querySelector?.("[data-rx-player]");
    const host = workspace.querySelector?.("[data-medical-operations-system]") || overview || agenda;
    if (!host?.isConnected || !summary?.clinicalDate || !uuidPattern.test(user?.id) || !teamId || !getAccessToken) return;
    const controller = new AbortController();
    const { signal } = controller;
    const current = () => !signal.aborted && host.isConnected && getCurrentUser()?.id === user.id &&
      getCurrentUser()?.role === user.role && getWorkspaceTeamId() === teamId;
    async function request(params, write = false) {
      const token = await getAccessToken();
      if (!current() || typeof token !== "string" || !/^[A-Za-z0-9._~-]{1,8192}$/.test(token)) throw Error();
      const payload = { teamId, ...params };
      const response = await fetchImpl(endpoint + (write ? "" : "&" + new URLSearchParams(payload)), {
        signal, method: write ? "POST" : "GET", redirect: "error", cache: "no-store", referrerPolicy: "no-referrer",
        headers: { Authorization: "Bearer " + token, ...(write ? { "Content-Type": "application/json" } : {}) },
        ...(write ? { body: JSON.stringify(payload) } : {}),
      });
      const data = await response.json();
      if (!current() || !response.ok || !data.ok) throw Object.assign(Error(), { status: response.status, reason: data.reason });
      return data;
    }
    let observer;
    dispose = () => { controller.abort(); observer?.disconnect(); };
    const plans = summary.activeCases;
    workspace.addEventListener("click", event => {
      const link = event.target.closest("[data-rx-open]");
      if (link) dates.set(link.dataset.medicalOpenProgramDetail, link.dataset.rxOpen);
    }, { capture: true, signal });
    if (agenda) {
      const item = plans.find(({ player, plan }) => player.id === agenda.dataset.rehabPlayer && plan.id === agenda.dataset.rehabAgenda);
      if (item) {
        agendaSelection ??= { planId: item.plan.id, playerId: item.player.id };
        mountRehabAgenda(agenda, item.plan, summary.clinicalDate, request, current, signal, agendaSelection);
      }
    }
    if (!hasTeamSchedule) return;
    if (tab === "programs" || overview) {
      const date = overview?.dataset.rxDate || summary.clinicalDate;
      const originals = new Map();
      function resetProgress() {
        for (const [label, original] of originals) label.replaceWith(original);
        originals.clear();
      }
      let generation = 0;
      async function refreshProgress() {
        const seq = ++generation;
        const data = await request({ first: date, last: date }).catch(() => null);
        if (!current() || seq !== generation) return;
        resetProgress();
        if (!data) return;
        for (const row of data.days) {
          if (!row.rest && !row.exercises.length) continue;
          const count = row.exercises.filter(x => x.response?.state === "done").length;
          const progress = row.rest ? "Rest day" : count + "/" + row.exercises.length + " completed";
          if (overview?.dataset.rxPlayer === row.playerId) {
            overview.hidden = false;
            overview.insertAdjacentHTML("beforeend", `<div class="rx-bar"><strong>Individual rehab · ${progress}</strong>${openLink(row, plans)}</div>`);
          }
          if (tab !== "programs" || overview) continue;
          const box = [...host.querySelectorAll("[data-medical-select-board-plan]")]
            .find(el => el.dataset.medicalSelectBoardPlan === row.planId)?.querySelector(".medical-rehab-exercises");
          const original = box?.querySelector("strong,button");
          if (!original) continue;
          const label = host.ownerDocument.createElement("strong");
          label.textContent = "Today · " + progress;
          originals.set(label, original);
          original.replaceWith(label);
        }
      }
      if (!overview) host.querySelector("[data-medical-programs-layout]")?.addEventListener(
        "medical:refresh-schedule", refreshProgress, { signal });
      void refreshProgress();
    }
    if (tab === "availability") return;
    if (tab !== "programs") return void mountTeam(host, tab, summary.clinicalDate, request, getPlayer, current, plans);
    const layout = host.querySelector("[data-medical-programs-layout]");
    if (!layout) return;
    const mounted = new WeakMap();
    let previous;
    function select(templatePanel) {
      const id = getSelectedMedicalProgramId(workspace, summary.activeCases);
      if (!templatePanel && previous === id) return;
      if (!id) {
        previous = templatePlanId = "";
        return;
      }
      const item = summary.activeCases.find(x => x.plan?.id === id);
      const panel = [...layout.querySelectorAll("[data-medical-rehab-program-panel]")].find(p => p.dataset.medicalRehabProgramPanel === id);
      if (!item || !panel || (templatePanel && templatePanel !== panel)) return;
      previous = id;
      if (!mounted.has(panel)) {
        const overlay = [...host.querySelectorAll("[data-medical-board-editor-overlay]")].find(p => p.dataset.medicalBoardEditorOverlay === id);
        const state = { ...item, days: [], today: summary.clinicalDate, date: dates.get(id) };
        mounted.set(panel, mountProgram(panel, state, overlay, request, () => current() &&
          getSelectedMedicalProgramId(workspace) === id, (day, templates) => {
            if (day) dates.set(id, day);
            templatePlanId = templates ? id : "";
          }));
      }
      void mounted.get(panel)(Boolean(templatePanel) || templatePlanId === id);
    }
    layout.addEventListener("medical:open-templates", event => select(event.target), { signal });
    observer = new MutationObserver(() => select());
    observer.observe(layout, { attributes: true, attributeFilter: ["data-medical-program-view"] });
    select();
  };
}
