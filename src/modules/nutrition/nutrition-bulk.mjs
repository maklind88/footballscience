import { addDays, showDate, weekDays, weekday, weekName, weekStart } from "./nutrition-dates.mjs";
import { labels, names, times } from "./nutrition-state.mjs";
import { area, button, checkbox, clean, form, hint, icon, input, pressed, select, tag } from "./nutrition-renderer.mjs";
import { clubWeek, defaultMeal, gameSource, mealCount, reviewMenu } from "./nutrition-bulk-model.mjs";
export { saveBulk } from "./nutrition-bulk-model.mjs";

const views = ["importMenu", "copyMenu", "clubTemplates", "defaults", "focus"];
const countLabel = count => count + (count === 1 ? " meal" : " meals");
const dateField = (label, name, date) => input(label, name, date, 10, "date");

export function bulkAction(ctx, action, key, fields) {
  if (views.includes(action)) {
    const temp = {};
    if (action === "copyMenu" && ["day", "standard"].includes(key)) temp[key] = true;
    if (action === "copyMenu" && /^[0-7]$/.test(key)) {
      temp.single = true;
      temp.slot = Number(key);
    }
    return { tab: "calendar", view: action, temp };
  }
  if (!views.includes(ctx.view)) return;
  const { view, temp } = ctx;
  if (action === "copyKind") return { view, temp: { single: key === "meal", day: key === "day", standard: key === "standard" } };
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
  const lunch = defaultMeal(data, 1);
  const placeholder = `<div class="nb-note"><b>Date | Breakfast | Lunch | Snack</b>
    <small>Date and meal headings can be in any order. Paste Excel cells or use | between columns.</small>
    <details><summary>Supported dates and meals</summary>
      <small>Use YYYY-MM-DD or M/D/YYYY. Choose from ${labels.join(", ")}.</small>
      <b>Date | Lunch | Dinner | Travel snack</b></details></div>`;
  const columns = select("If your sheet has no headings", "menuColumns",
    [["auto", "Suggest lunch or a full day"], ["full", "Date + Breakfast, Lunch, Snack, Dinner"],
      ...labels.map((name, i) => [String(i), "Date + " + name])], fields.menuColumns || "auto");
  const fallback = input("Location for meals without a default", "menuPlace", fields.menuPlace, 100);
  const options = `<details${fields.lunchPlace || fields.lunchTime ? " open" : ""}>
    <summary>Lunch time and location</summary><div class="nb-pair">
      ${input("Lunch time", "lunchTime", fields.lunchTime ?? lunch?.[0] ?? times[1], 5, "time")}
      ${input("Lunch location", "lunchPlace", fields.lunchPlace ?? lunch?.[1], 100)}</div>
      ${hint("Applies to this import only. Leave blank to use defaults.")}</details>`;
  const optional = breakfast ?
    checkbox("Add standard breakfast where missing · " + clean(breakfast[2]), "addBreakfast", fields.addBreakfast) :
    hint("Save a standard breakfast under Meal defaults to include it automatically.");
  return form("Import menu", "Paste a week or month from Excel or a catering sheet.",
    placeholder + area("Paste menu", "menuTable", fields.menuTable, 50000, 4) + columns +
    hint("Blank cells keep existing meals. Meal defaults supply serving times and locations.") + fallback + options + optional,
    "Preview import", "previewMenu", button("Meal defaults", "defaults", "", "ghost"));
}

function copyPage(ctx) {
  const { date, temp, day } = ctx;
  const fields = temp.fields || {};
  const { single, standard } = temp;
  const breakfast = defaultMeal(ctx.data, 0);
  const meals = Object.entries(day.m).map(([key, m]) => [Number(key), labels[key] + " · " + m[2]]);
  const week = !single && !standard && !temp.day;
  const choices = `<div class="segment" role="group" aria-label="Copy from">
    ${button("Whole week", "copyKind", "week", "", pressed(week))}
    ${button("Day", "copyKind", "day", "", pressed(temp.day))}
    ${button("Single meal", "copyKind", "meal", "", pressed(single))}
    ${button("Standard breakfast", "copyKind", "standard", "", pressed(standard))}</div>`;
  const title = standard ? "From meal defaults" : week ? weekName(date) : showDate(date);
  if (!(standard ? breakfast : week ? mealCount(clubWeek(ctx)) : meals.length)) {
    return form("Copy & repeat", title, choices + (standard ?
      hint("Save a standard breakfast first.") + button("Meal defaults", "defaults") :
      hint("Choose a date with meals in the calendar first.")));
  }
  const from = fields.from || (standard ? date : week ? addDays(weekStart(date), 7) : addDays(date, 1));
  const source = single ? select("Meal to repeat", "copySlot", meals, Number(fields.copySlot ?? temp.slot ?? meals[0][0])) :
    standard ? hint(clean([breakfast[2], breakfast[0], breakfast[1]].join(" · "))) :
    week ? hint("Copy each club meal to the same weekday in the selected period.") :
    hint("Repeat all meals from this day on each selected date.");
  const days = weekDays(date).map((iso, i) =>
    checkbox(weekday(iso), "weekday" + i, temp.fields ? fields["weekday" + i] : week || i < 5));
  const training = standard || single && Number(fields.copySlot ?? temp.slot ?? meals[0]?.[0]) === 0;
  return form("Copy & repeat", title,
    choices + source + `<div class="nb-pair">${dateField("From", "from", from)}
      ${dateField("Through", "to", fields.to || addDays(from, 6))}</div>
      <fieldset><legend>Repeat on</legend><div class="pack">${days.join("")}</div></fieldset>` +
      (single || standard ? `<div class="training-only"${training ? "" : " hidden"}>${checkbox("Scheduled training days only", "trainingOnly", fields.trainingOnly)}</div>` : "") +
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
  const items = labels.map((label, k) => {
    const [time, place, title] = meals[k] || [times[k], "", ""];
    return `<fieldset class="nb-card"><legend>${icon(names[k] || "Snack")}${label}</legend>
        ${input("Meal", "gameTitle" + k, fields["gameTitle" + k] ?? title, 100)}
        <div class="nb-pair">${input("Time", "gameTime" + k, fields["gameTime" + k] ?? time, 5, "time")}
          ${input("Location", "gamePlace" + k, fields["gamePlace" + k] ?? place, 100)}</div></fieldset>`;
  });
  const open = items.some((_, i) => i >= names.length && (fields["gameTitle" + i] || meals[i]));
  return form(away ? "Away game" : "Home game", source ? "Based on " + showDate(source) : "Start from meal defaults",
    dateField("Game date", "target", fields.target || date) +
    hint("This copies meals only. Match and travel details come from the team schedule. Check times and locations, then clear any meal name to skip it.") +
    `<div class="nb-grid">${items.slice(0, names.length).join("")}</div>
      <details${open ? " open" : ""}><summary>Extra meals and travel snacks</summary>
        <div class="nb-grid">${items.slice(names.length).join("")}</div></details>`, "Preview menu", "previewMenu", "", "clubTemplates");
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
  return `<div class="nb-cell${k >= names.length ? " nb-extra" : ""}"><small class="nb-slot">${labels[k]}</small>${label}
    <div>${mealText(incoming)}</div>
    ${old && !same ? `<small>Existing · ${mealText(old)}${old[4] ? " · Review order if replaced" : ""}</small>` : ""}</div>`;
}

function preview(ctx) {
  const { fields, replace } = ctx.temp;
  const { rows, conflicts, unchanged, writes, skipped, reasons, inferred } = reviewMenu(ctx, fields, replace);
  const toggle = conflicts ? `<div class="between nb-note"><b>Existing meals</b>
    <div class="segment" role="group" aria-label="Existing meals">
      ${button("Keep existing", "menuPolicy", "keep", "", pressed(!replace))}
      ${button("Replace", "menuPolicy", "replace", "", pressed(replace))}
    </div></div>` : "";
  const warning = skipped.length ? `<div class="nb-note amber" role="status">Skipped rows · ${skipped.join(", ")}
    ${reasons.map(reason => `<small>${reason}</small>`).join("")}</div>` : "";
  const summary = `<div class="pack" aria-live="polite"><h4>${countLabel(writes.length)} to draft</h4>
    ${conflicts ? tag(conflicts + (conflicts === 1 ? " conflict" : " conflicts"), "wait") : ""}
    ${unchanged ? tag(unchanged + " unchanged", "plain") : ""}</div>`;
  const grid = rows.map(row => `<div class="nb-review"><b>${showDate(row.date)}</b>
    ${row.items.map((cell, i) => i >= names.length && !cell ? "" : previewCell(cell, i, replace)).join("")}</div>`).join("");
  const title = ctx.view === "importMenu" ? "Preview import" : ctx.view === "copyMenu" ? "Preview copies" : "Preview menu";
  const mapping = inferred ? noticeMapping(inferred) : "";
  return form(title, "Players see changes after you share the new drafts.", mapping + summary + warning + toggle,
    "Add to drafts", "applyMenu", button("Edit selection", "editBulk", "", "ghost"), "close", !writes.length) +
    `<div class="nb-review nb-header"><span>Date</span>${names.map(name => "<span>" + name + "</span>").join("")}</div>${grid}`;
}

const noticeMapping = inferred => `<div class="nb-note amber">No headings · Check suggested columns
  <b>${clean(inferred)}</b>Use Edit selection to change these.</div>`;

export function renderBulk(ctx) {
  if (!views.includes(ctx.view)) return "";
  const pages = { importMenu: importPage, copyMenu: copyPage, clubTemplates, defaults: defaultsPage, focus: focusPage };
  const html = ctx.temp.review ? preview(ctx) : pages[ctx.view](ctx);
  return `<div class="n-bulk">${html}</div>`;
}
