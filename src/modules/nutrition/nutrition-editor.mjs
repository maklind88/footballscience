import { level, lunchRows, times } from "./nutrition-state.mjs";
import { breakfastRange } from "./nutrition-actions.mjs";
import { suggestedText } from "./nutrition-library.mjs";
import { weekStart } from "./nutrition-dates.mjs";

export const fields = form => form ? Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, v.trim()])) : {};

function showDetails(box, show) {
  if (!box) return;
  box.querySelector(".long").hidden = !show;
  box.querySelector("button").setAttribute("aria-expanded", String(show));
}

// Roster filtering must not rebuild the editor or clear a partially written meal or reply.
function rosterFilters(query, ui) {
  let term = "";
  let filter = "all";
  let week = "";
  function apply(restore = false) {
    const input = query(".player-search");
    const list = query(".squadlist");
    if (!list || !input) return;
    const rows = [...list.querySelectorAll(".person")];
    if (restore && filter !== "all" && !rows.some(row => row.dataset[filter] === "true")) filter = "all";
    const search = term.trim().toLowerCase().replace(/^#/, "");
    if (input.value !== term) input.value = term;
    for (const item of query(".plan-filters").querySelectorAll("button")) {
      item.setAttribute("aria-pressed", String(item.dataset.key === filter));
    }
    for (const row of rows) {
      const text = row.querySelector("b").textContent + " " + row.querySelector(".avatar").textContent;
      row.hidden = (filter !== "all" && row.dataset[filter] !== "true") || !text.toLowerCase().includes(search);
    }
    query(".no-match").hidden = rows.some(row => !row.hidden);
    if (!restore) list.scrollTop = 0;
  }
  return {
    restore() {
      const nextWeek = ui.tab === "plans" ? weekStart(ui.date) : "";
      if (nextWeek !== week) {
        week = nextWeek;
        filter = "all";
        term = "";
      }
      apply(true);
    },
    find(value) { term = value; apply(); },
    select(key) {
      if (key === "clear") term = "";
      filter = key === "clear" ? "all" : key;
      apply();
      if (key === "clear") query(".player-search")?.focus();
    },
  };
}

export function createEditor({ query, on, ui, render, blocked }) {
  let dirty = false;
  const roster = rosterFilters(query, ui);
  function tools(show) {
    const pop = query(".toolpop");
    if (!pop) return;
    pop.hidden = !show;
    query('[data-act="tools"]').setAttribute("aria-expanded", String(show));
  }

  function refreshSummary() {
    const message = query(".editor .message");
    if (!message) return;
    const values = fields(query("form"));
    if (ui.view === "paste") message.textContent = lunchRows(values.table, ui.data).summary;
    if (ui.view === "repeat" && values.from) message.textContent = breakfastRange(values, ui.data).summary;
  }

  function confirmLeave() {
    return !dirty || window.confirm("Leave without saving these edits?");
  }

  function updateNote(action, key, values) {
    const t = ui.temp;
    t.pairs[level(t)] = [values.one, values.long];
    if (action === "tone") t.c = Number(key);
    if (action === "extra") {
      t.extra = Number(values.extra);
      if (t.extra) t.md = t.game = false;
    }
    if (action === "game" || action === "md") {
      t[action] = !!values[action];
      if (t[action]) { t.extra = 0; t[action === "game" ? "md" : "game"] = false; }
    }
    if (action === "resetNote") delete t.pairs[level(t)];
    render({ view: "daynote", temp: t });
    dirty = true;
  }

  function localControl(action, key, values) {
    if (action === "planFilter") {
      roster.select(key);
      return true;
    }
    const editor = query("form")?.elements;
    if (action === "caSuggested" && ui.view === "catering") {
      editor.namedItem("caCount").value = key;
      dirty = true;
      return true;
    }
    if (action === "standard") {
      ["time", "place", "title", "details"].forEach((name, i) => { editor.namedItem(name).value = ui.data.b[i]; });
      dirty = true;
    } else if (action === "suggest") {
      [editor.namedItem("shortText").value, editor.namedItem("longText").value] = suggestedText[ui.edu];
      dirty = true;
    } else if (action === "tone" || action === "resetNote") updateNote(action, key, values);
    else if (action === "learn") {
      const box = query(".learn");
      box.dataset.pinned = box.dataset.pinned === "yes" ? "" : "yes";
      showDetails(box, !!box.dataset.pinned);
    } else return false;
    return true;
  }

  function change({ target }) {
    if (blocked() || !target.closest("form")) return;
    const { name, value } = target;
    if (ui.view === "daynote" && ["game", "md", "extra"].includes(name)) return updateNote(name, "", fields(target.form));
    if (name === "sourceDay" || name === "kit") {
      const { from, to } = fields(target.form);
      const selection = name === "kit" ? { k: Number(value) } : { source: value };
      render({ view: "create", temp: { ...ui.temp, from, to, ...selection } });
    }
    if (name === "kind" || name === "personalSlot") {
      const editor = target.form.elements;
      const slot = Number(value);
      const personal = name === "personalSlot";
      const published = ui.data.p[ui.date]?.m;
      const replacing = personal && (published?.[slot] || published?.[ui.temp.slot]);
      const existing = fields(target.form);
      if (replacing && dirty && !confirmLeave()) {
        target.value = String(ui.temp.slot);
        return;
      }
      const keep = dirty && !replacing;
      const timeField = personal ? "ptime" : "time";
      if (existing[timeField] === times[ui.temp.slot]) delete existing[timeField];
      render({ view: "meal", temp: { slot } });
      if (keep) {
        const form = query("form");
        for (const [k, v] of Object.entries(existing)) {
          if (k !== name && editor.namedItem(k)?.type !== "checkbox" && form.elements.namedItem(k)) form.elements.namedItem(k).value = v;
        }
        dirty = true;
      }
    }
    if (name === "foodKind") {
      const input = target.form.elements.namedItem("foodTime");
      if (input.value === input.defaultValue) input.value = input.defaultValue = times[Number(value)];
    }
    refreshSummary();
  }

  on("input", ({ target }) => {
    if (target.matches(".player-search")) return roster.find(target.value);
    if (!target.closest("form")) return;
    if (!["kind", "personalSlot", "kit"].includes(target.name)) dirty = true;
    refreshSummary();
  });
  on("change", change);
  on("pointerover", event => {
    if (event.pointerType === "mouse") showDetails(event.target.closest(".learn"), true);
  });
  on("pointerout", event => {
    const box = event.target.closest(".learn");
    if (box && !box.dataset.pinned && !box.contains(event.relatedTarget)) showDetails(box, false);
  });
  on("keydown", event => {
    if (event.key === "Enter" && event.target.matches(".player-search") && !event.isComposing) {
      const players = query(".squadlist").querySelectorAll(".person:not([hidden])");
      if (players.length === 1) players[0].click();
      return;
    }
    if (event.key !== "Escape") return;
    tools(false);
    const box = query(".learn");
    if (box) { box.dataset.pinned = ""; showDetails(box, false); }
  });
  return {
    tools, localControl, confirmLeave,
    reset() {
      dirty = false;
      roster.restore();
      refreshSummary();
    },
  };
}
