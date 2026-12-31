import { getContext, labels, mealRows, times } from "./nutrition-state.mjs";
import { indexInWeek, showDate, weekName } from "./nutrition-dates.mjs";
import { area, button, clean, context, form, hint, icon, input, lockIcon, notice, pressed, previewMeals, select } from "./nutrition-renderer.mjs";
import { profileOf } from "./nutrition-personal.mjs";
import { repeatFields } from "./nutrition-personal-forms.mjs";
import { mealArt } from "./nutrition-meal-art.mjs";

// Only this player's public meals or their in-progress meal fields enter the preview.
function projection(ctx, values, live = false) {
  const { date, plan, published, data, temp: { slot } } = ctx;
  const week = live ? plan?.live : ctx.week;
  const rows = mealRows(date, week, published);
  if (!live && values) {
    const i = rows.findIndex(row => row.k === slot);
    if (i >= 0) rows.splice(i, 1);
    rows.push({ k: slot, own: true, meal: [
      values.ptime || "", values.pplace || "", values.ptitle || labels[slot], values.pnote || "", values.pamount || "", values.palt || "",
    ] });
    rows.sort((a, b) => a.meal[0].localeCompare(b.meal[0]));
  }
  return `<h4>${showDate(date)}</h4>${context(published)}${previewMeals(rows, data, published)}`;
}

export function personalForm(ctx) {
  const { date, week, temp, player, published } = ctx;
  const profile = profileOf(ctx);
  const day = week?.[indexInWeek(date)] || {};
  const k = temp.slot;
  const own = day[k];
  const club = published?.m[k];
  const v = own || club || [times[k], "", "", ""];
  const list = labels.flatMap((title, i) => day[i] && i !== k ? [] : [[i, title + (published?.m[i] ? " · replaces club" : "")]]);
  const name = clean(player.name);
  const reminder = [profile.diet, profile.allergy, profile.alternative].filter(Boolean).join(" · ");
  const team = club ? `<div class="pack plan-baseline">${mealArt(k)}<div><small>Team ${labels[k].toLowerCase()} · ${clean(club[0])} · ${clean(club[1])}</small><b>${clean(club[2])}</b></div></div>` : "";
  const fields = (reminder ? notice(lockIcon + " " + clean(reminder), "warnbox") : "") +
    (own ? "" : select("Meal", "personalSlot", list, k)) + team +
    input("Meal title", "ptitle", v[2], 60) +
    `<div class="spread">${input("Time", "ptime", v[0], 5, "time")}${input("Location or pickup", "pplace", v[1], 58)}</div>
    <div class="spread">${input("Portion · optional", "pamount", v[4], 38)}${input("Alternative · optional", "palt", v[5], 75)}</div>` +
    area("Note to " + name + " · optional", "pnote", own ? v[3] : "", 200, 2) +
    repeatFields(ctx) + hint(lockIcon + (week ? " Only this player will see the meal and note after sharing." :
      " Saving creates a private draft for " + weekName(date) + ". The player app stays unchanged."));
  const editor = form(own ? "Edit personal " + labels[k].toLowerCase() : club ? "Adapt club meal" : "Add personal meal", name + " · " + showDate(date), fields,
    "Save to draft", "savePersonal", own ? button(club ? "Restore club meal" : "Remove", "removeMeal", k, "danger") : "", "cancelPersonal");
  const initial = { ptime: v[0], pplace: v[1], ptitle: v[2], pnote: own ? v[3] : "", pamount: v[4], palt: v[5] };
  return `<div class="personal-editor">${editor}
    <section class="projection-pane" aria-label="Player view"><div class="between">
      <h4 class="pack">${icon("eye")} Player view</h4>
      <div class="segment" role="group" aria-label="Player version">
        ${button("In app now", "mealPreview", "live", "", pressed(false))}
        ${button("Draft", "mealPreview", "draft", "", pressed(true))}
      </div></div>
      <div class="meal-projection">${projection(ctx, initial)}</div>
      <small class="pack">${lockIcon} Visible only to ${name} after sharing</small>
    </section></div>`;
}

function setSegment(query, action, key) {
  const selected = query(`[data-act="${action}"][data-key="${key}"]`);
  selected?.parentElement.querySelectorAll("button").forEach(b => b.setAttribute("aria-pressed", String(b === selected)));
}

export function bindPlanControls({ on, query, ui }, weekTable) {
  function project(live) {
    const panel = query(".meal-projection");
    const editor = query('form[data-submit="savePersonal"]');
    if (!panel || !editor) return;
    setSegment(query, "mealPreview", live ? "live" : "draft");
    panel.innerHTML = projection(getContext(ui), Object.fromEntries(new FormData(editor)), live);
  }

  on("input", ({ target }) => {
    if (target.form?.dataset.submit === "savePersonal" && target.name !== "personalSlot" && target.type !== "checkbox") project(false);
  });
  // The shared editor can carry unsaved fields into a different unoccupied slot.
  on("change", ({ target }) => {
    if (target.name === "personalSlot") project(false);
  });
  on("click", ({ target }) => {
    const control = target.closest("button[data-act]");
    if (!control || control.disabled || ui.tab !== "plans") return;
    const { act, key } = control.dataset;
    if (act === "pick") {
      ui.planRosterOpen = false;
      ui.planPersonalOnly = false;
    }
    if (act === "toggleRoster") {
      const roster = query("#n-plan-roster");
      if (!roster) return;
      ui.planRosterOpen = roster.hidden;
      roster.hidden = !ui.planRosterOpen;
      control.setAttribute("aria-expanded", String(ui.planRosterOpen));
      if (ui.planRosterOpen) {
        const list = query(".squadlist");
        const selected = list.querySelector('[aria-pressed="true"]');
        if (selected && !selected.hidden) list.scrollTop = selected.offsetTop - list.offsetTop;
        query(".player-search")?.focus({ preventScroll: true });
      }
    }
    if (act === "planMeals") {
      ui.planPersonalOnly = !ui.planPersonalOnly;
      control.setAttribute("aria-pressed", String(ui.planPersonalOnly));
      query(".plan-table").innerHTML = weekTable(getContext(ui));
    }
    if (act === "mealPreview") project(key === "live");
  });
  on("keydown", ({ key, target }) => {
    if (key === "Escape" && target.closest("#n-plan-roster")) {
      const control = query('[data-act="toggleRoster"]');
      control?.click();
      control?.focus();
    }
  });
}
