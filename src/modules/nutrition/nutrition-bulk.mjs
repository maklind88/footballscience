import { addDays, showDate, weekDays, weekday, weekName, weekStart } from "./nutrition-dates.mjs";
import { names, times } from "./nutrition-state.mjs";
import { area, button, checkbox, clean, form, hint, icon, input, pressed, select, tag } from "./nutrition-renderer.mjs";
import { clubWeek, defaultMeal, gameSource, mealCount, reviewMenu } from "./nutrition-bulk-model.mjs";
export { saveBulk } from "./nutrition-bulk-model.mjs";

const views = ["importMenu", "copyMenu", "clubTemplates", "defaults", "focus"];
const countLabel = count => count + (count === 1 ? " meal" : " meals");
const dateField = (label, name, date) => input(label, name, date, 10, "date");

export function bulkAction(ctx, action, key, fields) {
  if (views.includes(action)) {
    const temp = {};
    if (action === "copyMenu" && /^[0-3]$/.test(key)) {
      temp.single = true;
      temp.slot = Number(key);
    }
    return { tab: "calendar", view: action, temp };
  }
  if (!views.includes(ctx.view)) return;
  const { view, temp } = ctx;
  if (action === "copyKind") return { view, temp: { single: key === "meal" } };
  if (action === "useClubWeek") return { view, temp: { index: Number(key) } };
  if (action === "useGameDay") return { view, temp: { game: key } };
  if (action === "previewMenu") {
    reviewMenu(ctx, fields);
    return { view, temp: { ...temp, fields, review: true, replace: false } };
  }
  if (action === "menuPolicy") return { view, temp: { ...temp, replace: key === "replace" } };
  if (action === "editBulk") return { view, temp: { ...temp, review: false, replace: false } };
}

function importPage({ data, temp }) {
  const fields = temp.fields || {};
  const breakfast = defaultMeal(data, 0);
  const placeholder = `<div class="nb-note"><b>Date | Breakfast | Lunch | Snack | Dinner</b>
    <small>Use YYYY-MM-DD or M/D/YYYY. Separate cells with tabs or pipes. To import lunches only, use Date | Lunch.</small></div>`;
  const fallback = names.some((_, k) => !defaultMeal(data, k)) ?
    input("Location for meals without a default", "menuPlace", fields.menuPlace, 100) : "";
  const optional = breakfast ?
    checkbox("Add standard breakfast where missing · " + clean(breakfast[2]), "addBreakfast", fields.addBreakfast) :
    hint("Save a standard breakfast under Meal defaults to include it automatically.");
  return form("Import menu", "Paste a week or month from Excel or a catering sheet.",
    placeholder + area("Paste menu", "menuTable", fields.menuTable, 50000, 7) +
    hint("Blank cells keep existing meals. Meal defaults supply serving times and locations.") + fallback + optional,
    "Preview import", "previewMenu", button("Meal defaults", "defaults", "", "ghost"));
}

function copyPage(ctx) {
  const { date, temp, day } = ctx;
  const fields = temp.fields || {};
  const { single } = temp;
  const meals = Object.entries(day.m).map(([key, m]) => [Number(key), names[key] + " · " + m[2]]);
  const choices = `<div class="segment" role="group" aria-label="Copy from">
    ${button("Whole week", "copyKind", "week", "", pressed(!single))}
    ${button("Single meal", "copyKind", "meal", "", pressed(single))}</div>`;
  const title = single ? showDate(date) : weekName(date);
  if (!(single ? meals.length : mealCount(clubWeek(ctx)))) {
    return form("Copy meals", title, choices + hint("Choose a date with meals in the calendar first."));
  }
  const from = fields.from || addDays(single ? date : weekStart(date), single ? 1 : 7);
  const source = single ? select("Meal to repeat", "copySlot", meals, Number(fields.copySlot ?? temp.slot ?? meals[0][0])) :
    hint("Copy each club meal to the same weekday in the selected period.");
  const days = weekDays(date).map((iso, i) =>
    checkbox(weekday(iso), "weekday" + i, temp.fields ? fields["weekday" + i] : !single || i < 5));
  return form("Copy meals", title,
    choices + source + `<div class="nb-pair">${dateField("From", "from", from)}
      ${dateField("Through", "to", fields.to || addDays(from, 6))}</div>
      <fieldset><legend>Repeat on</legend><div class="pack">${days.join("")}</div></fieldset>` +
      hint("Choose up to 62 days. New drafts have their own order status. Player plans stay unchanged."),
    "Preview copies", "previewMenu");
}

function clubTemplates(ctx) {
  const { data, date, temp } = ctx;
  if (temp.game) return gameTemplate(ctx);
  const kit = data.clubWeeks?.[temp.index];
  if (kit) {
    return form(clean(kit.name), countLabel(mealCount(kit.week)) + " · Each meal keeps its weekday",
      dateField("Week containing", "target", temp.fields?.target || addDays(weekStart(date), 7)),
      "Preview menu", "previewMenu", "", "clubTemplates");
  }
  const count = mealCount(clubWeek(ctx));
  const entry = (label, sub, action, id) => `<div class="between nb-entry">
    <div><h4>${clean(label)}</h4><small>${clean(sub)}</small></div>
    ${button("Use template" + icon("right"), action, id, "inline", `aria-label="Use template · ${clean(label)}"`)}</div>`;
  const saved = (data.clubWeeks || []).map(({ name, week }, i) =>
    entry(name, countLabel(mealCount(week)), "useClubWeek", i)).join("");
  const games = ["home", "away"].map((kind, index) => {
    const { source } = gameSource(ctx, !!index);
    return entry(index ? "Away game" : "Home game", source ? "From " + showDate(source) : "Start from meal defaults", "useGameDay", kind);
  }).join("");
  const body = count ? input("Template name", "clubName", "Club week · " + weekName(date), 60) :
    hint("Add meals to the selected week to save it as a template.");
  return form("Club templates", weekName(date) + " · " + countLabel(count), body,
    count ? "Save week" : "", count ? "saveClubWeek" : "") +
    (saved ? `<section><h3>Club weeks</h3>${saved}</section>` : "") +
    `<section><h3>Match days</h3>${games}</section>
      <div class="pack">${button("Meal defaults", "defaults")}${button("Single meal templates", "mealTemplates")}</div>`;
}

function gameTemplate(ctx) {
  const { date, temp } = ctx;
  const away = temp.game === "away";
  const { source, meals } = gameSource(ctx, away);
  const fields = temp.fields || {};
  const items = names.map((label, k) => {
    const [time, place, title] = meals[k] || [times[k], "", ""];
    return `<fieldset class="nb-card"><legend>${icon(label)}${label}</legend>
        ${input("Meal", "gameTitle" + k, fields["gameTitle" + k] ?? title, 100)}
        <div class="nb-pair">${input("Time", "gameTime" + k, fields["gameTime" + k] ?? time, 5, "time")}
          ${input("Location", "gamePlace" + k, fields["gamePlace" + k] ?? place, 100)}</div></fieldset>`;
  }).join("");
  return form(away ? "Away game" : "Home game", source ? "Based on " + showDate(source) : "Start from meal defaults",
    dateField("Game date", "target", fields.target || date) +
    hint("Check times and locations against kick-off. Leave the meal name blank to skip a slot.") +
    `<div class="nb-grid">${items}</div>`, "Preview menu", "previewMenu", "", "clubTemplates");
}

function defaultsPage({ data }) {
  const items = names.map((name, k) => {
    const [time, place, title, details] = defaultMeal(data, k) || [times[k], "", "", ""];
    const service = data.serviceDefaults?.[k] || {};
    return `<fieldset class="nb-card">
      <legend>${icon(name)}${name}</legend>
      ${input("Standard meal", "defaultMeal" + k, title, 100)}
      <div class="nb-pair">${input("Time", "defaultTime" + k, time, 5, "time")}
        ${input("Location", "defaultPlace" + k, place, 100)}</div>
      ${area("Details · optional", "defaultDetails" + k, details, 400, 2)}
      <div class="nb-pair">
        <label>Portions<input type="number" min="1" max="9999" name="defaultCount${k}" value="${clean(service.count)}"></label>
        ${input("Supplier", "defaultSupplier" + k, service.supplier, 100)}</div>
      ${input("Order by · previous day", "defaultDeadline" + k, service.deadline, 5, "time")}
    </fieldset>`;
  }).join("");
  return form("Meal defaults", "For new meals and imports only. Existing menus stay unchanged.",
    hint("Set a standard meal with time and location, catering details, or both. Leave unused sections blank.") +
    `<div class="nb-grid">${items}</div>`, "Save defaults", "saveDefaults", button("Education", "tab", "education", "ghost"));
}

function focusPage({ date, data }) {
  const [title, details] = data.focus?.[weekStart(date)] || ["", ""];
  return form("Weekly focus", weekName(date), input("Focus for the team", "focusTitle", title, 70) +
    area("What players need to know", "focusInfo", details, 400, 4) +
    hint("Share the week to update players. Clear both fields to remove this focus."),
  "Save draft", "saveFocus");
}

function previewCell(cell, k, replace) {
  if (!cell) return '<span class="nb-empty">–</span>';
  const { incoming, old, same } = cell;
  const label = same ? tag("Unchanged", "plain") : !old ? tag("Add") :
    replace ? tag("Replace", "wait") : tag("Keep existing", "plain");
  const mealText = meal => clean([meal[2], meal[0], meal[1], meal[3]].filter(Boolean).join(" · "));
  return `<div class="nb-cell"><small class="nb-slot">${names[k]}</small>${label}
    <div>${mealText(incoming)}</div>
    ${old && !same ? `<small>Existing · ${mealText(old)}${old[4] ? " · Review order if replaced" : ""}</small>` : ""}</div>`;
}

function preview(ctx) {
  const { fields, replace } = ctx.temp;
  const { rows, conflicts, unchanged, writes, skipped } = reviewMenu(ctx, fields, replace);
  const toggle = conflicts ? `<div class="between nb-note"><b>Existing meals</b>
    <div class="segment" role="group" aria-label="Existing meals">
      ${button("Keep existing", "menuPolicy", "keep", "", pressed(!replace))}
      ${button("Replace", "menuPolicy", "replace", "", pressed(replace))}
    </div></div>` : "";
  const warning = skipped.length ? `<small class="amber">Skipped rows · ${skipped.join(", ")}.
    Check duplicate dates, empty rows, invalid columns or names over 100 characters.</small>` : "";
  const summary = `<div class="pack" aria-live="polite"><h4>${countLabel(writes.length)} to draft</h4>
    ${conflicts ? tag(conflicts + (conflicts === 1 ? " conflict" : " conflicts"), "wait") : ""}
    ${unchanged ? tag(unchanged + " unchanged", "plain") : ""}</div>`;
  const grid = rows.map(row => `<div class="nb-review"><b>${showDate(row.date)}</b>
    ${row.items.map((cell, i) => previewCell(cell, i, replace)).join("")}</div>`).join("");
  const title = ctx.view === "importMenu" ? "Preview import" : ctx.view === "copyMenu" ? "Preview copies" : "Preview menu";
  return form(title, "Players see changes after you share the new drafts.", summary + warning + toggle,
    "Add to drafts", "applyMenu", button("Edit selection", "editBulk", "", "ghost"), "close", !writes.length) +
    `<div class="nb-review nb-header"><span>Date</span>${names.map(name => "<span>" + name + "</span>").join("")}</div>${grid}`;
}

export function renderBulk(ctx) {
  if (!views.includes(ctx.view)) return "";
  const pages = { importMenu: importPage, copyMenu: copyPage, clubTemplates, defaults: defaultsPage, focus: focusPage };
  const html = ctx.temp.review ? preview(ctx) : pages[ctx.view](ctx);
  return `<div class="n-bulk">${html}</div>`;
}
