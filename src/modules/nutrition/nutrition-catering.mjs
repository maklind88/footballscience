import { addDays, shortDate, showDate, validDate, weekDays, weekName, weekStart } from "./nutrition-dates.mjs";
import { labels } from "./nutrition-state.mjs";
import { button, clean, icon, pen, pressed, tag } from "./nutrition-renderer.mjs";
import { NutritionInputError } from "./nutrition-actions.mjs";
import { cateringPaper, downloadCatering, excelPreview, portions, printCatering } from "./nutrition-catering-exports.mjs";

const filters = { all: "All", todo: "To order", review: "Review", ordered: "Ordered" };
const statuses = ["todo", "ordered", "review"];
const modes = ["PDF", "Excel", "confirm"];
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });
const picked = (ctx, row) => !!ctx.temp.picked?.includes(row.id);
const status = r => tag(filters[statuses[r.order]], ["plain", "shared", "wait"][r.order]);
const summary = rows => `${rows.length} meal${rows.length === 1 ? "" : "s"} · ${portions(rows)}`;
const currentFilter = ctx => Object.hasOwn(filters, ctx.temp.filter) ? ctx.temp.filter : "all";
const nav = (ctx, props, date = ctx.date) => ({ tab: "calendar", view: "catering", date, temp: { ...ctx.temp, ...props } });
const back = (ctx, props) => nav(ctx, { edit: "", mode: "", ...props });
const dates = ctx => ctx.temp.single ? [ctx.date] : weekDays(ctx.date);
const bySupplier = (ctx, row) => ctx.temp.vendor == null || ctx.temp.vendor === row.supplier;
const inFilter = (ctx, row) => bySupplier(ctx, row) && (currentFilter(ctx) === "all" || currentFilter(ctx) === statuses[row.order]);
const warn = message => { throw new NutritionInputError(message); };

// Project only club order fields. Roster size is an explicit suggestion, never an assumed order.
export function cateringRows(data, range) {
  return range.flatMap(date => labels.flatMap((_, slot) => {
    const meal = data.d[date]?.m[slot];
    if (!meal) return [];
    const [time, place, title, , order] = meal;
    const saved = data.catering?.[date]?.[slot];
    // A later change of defaults cannot describe an earlier supplier commitment.
    const details = saved || (order === 0 ? data.serviceDefaults?.[slot] : null);
    return [{ date, slot, id: `${date}/${slot}`, time, place, title, order,
      supplier: details?.supplier?.trim() || "", count: details?.count || "",
      deadlineDate: saved?.deadlineDate || addDays(date, -1), deadline: details?.deadline || "16:00" }];
  }).sort((a, b) => a.time.localeCompare(b.time)));
}

function selectedRows(ctx, mode) {
  const list = cateringRows(ctx.data, dates(ctx)).filter(r => inFilter(ctx, r));
  const selected = list.filter(r => picked(ctx, r));
  if (mode === "confirm") return selected.filter(r => r.order !== 1);
  return selected;
}

function problem(row) {
  if (!row.supplier || row.supplier.length > 100 || /[\x00-\x1f]/.test(row.supplier)) return "Enter a supplier name of up to 100 characters.";
  if (!Number.isInteger(row.count) || row.count < 1 || row.count > 9999) return "Enter 1 to 9,999 portions.";
  if (!validDate(row.deadlineDate) || !row.deadlineDate.startsWith("20") || !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.deadline) ||
      row.deadlineDate > row.date || (row.deadlineDate === row.date && row.deadline >= row.time)) {
    return "Choose an order deadline before the meal.";
  }
}

function heading(title, subtitle, action = "caBack") {
  return `<div class="ca-tools pack">${button(icon("left"), action, "", "arrow", 'aria-label="Back"')}
    <div><h2>${title}</h2><small>${subtitle}</small></div></div>`;
}

function entry(ctx, r, now) {
  const on = picked(ctx, r);
  const overdue = r.order !== 1 && (r.deadlineDate < ctx.today || (r.deadlineDate === ctx.today && r.deadline < now));
  const today = r.order !== 1 && r.deadlineDate === ctx.today;
  const label = `${labels[r.slot]} · ${showDate(r.date)}`;
  const action = r.order === 2 ?
    button("Review", "caEdit", r.id, "ca-review", `aria-label="Review order · ${label}"`) : status(r);
  return `<div class="ca-row${on ? " is-picked" : ""}">
    ${button(`<span>${on ? icon("ordered") : ""}</span>`, "caToggle", r.id, "ca-toggle", `${pressed(on)} aria-label="Select ${label}"`)}
    <div class="ca-label"><b>${clean(r.title)}</b><small>${labels[r.slot]} · ${clean(r.time)}</small></div>
    <div class="ca-vendor">${clean(r.supplier || "Add supplier")}<small>${clean(r.place)}</small></div>
    <div class="ca-qty"><b>${r.count || "—"}</b><span> portions</span></div>
    <div class="ca-due${overdue ? " late" : today ? " today" : ""}">${today ? "Today" : shortDate(r.deadlineDate)}
      <small>${clean(r.deadline)}${overdue ? " · Overdue" : ""}</small></div>
    <div class="ca-state">${action}</div>
    ${button(pen, "caEdit", r.id, "ghost ca-editbtn", `aria-label="Edit order · ${label}"`)}
  </div>`;
}

function overview(ctx) {
  const all = cateringRows(ctx.data, dates(ctx));
  const vendors = [...new Set(all.map(r => r.supplier))].sort();
  const scoped = all.filter(r => bySupplier(ctx, r));
  const vendorBar = vendors.length > 1 || ctx.temp.vendor != null ?
    `<div class="ca-filters pack" role="group" aria-label="Supplier">
      ${button("All suppliers", "caSupplierFilter", "", "", pressed(ctx.temp.vendor == null))}
      ${vendors.map(v => button(clean(v || "Supplier unset"), "caSupplierFilter", "/" + v, "", pressed(ctx.temp.vendor === v))).join("")}
    </div>` : "";
  const list = scoped.filter(r => inFilter(ctx, r));
  const pick = list.filter(r => picked(ctx, r));
  const open = pick.filter(r => r.order !== 1).length;
  const single = ctx.temp.single;
  const now = clock.format(new Date());
  const choices = Object.entries(filters).map(([key, label]) => {
    const n = key === "all" ? scoped.length : scoped.filter(r => statuses[r.order] === key).length;
    return button(`${label} <b>${n}</b>`, "caFilter", key, "", pressed(currentFilter(ctx) === key));
  }).join("");
  const shift = `<div class="pack">
    ${button(icon("left"), "caShift", "-1", "arrow", `aria-label="Previous ${single ? "day" : "week"}"`)}
    <b>${single ? showDate(ctx.date) : weekName(ctx.date)}</b>
    ${button(icon("right"), "caShift", "1", "arrow", `aria-label="Next ${single ? "day" : "week"}"`)}
    ${single ? button("Full week", "caWeek", "", "ghost") : weekStart(ctx.date) !== weekStart(ctx.today)
      ? button("This week", "caToday", "", "ghost") : ""}</div>`;
  const selectLabel = list.length < all.length ? "Select filtered meals" : single ? "Select day" : "Select week";
  const selection = button(pick.length === list.length ? "Clear selection" : selectLabel, "caSelect", "week", "ghost") +
    `<small aria-live="polite">${pick.length ? `${pick.length} selected · ${portions(pick)}` :
      (ctx.temp.reselect ? "Selection cleared. " : "") + "Select meals to export or mark ordered."}</small>`;
  const exports = pick.length ? button("PDF", "caPreview", "PDF") + button("Excel", "caPreview", "Excel") : "";
  const body = dates(ctx).map(date => {
    const group = list.filter(r => r.date === date);
    if (!group.length) return "";
    const selected = group.every(r => picked(ctx, r));
    return `<div class="ca-group between"><div class="pack"><b>${showDate(date)}</b><small>${summary(group)}</small></div>
      ${single ? "" : button(selected ? "Clear day" : "Select day", "caSelect", date, "ghost",
        `aria-label="${selected ? "Clear" : "Select"} ${showDate(date)}"`)}</div>${group.map(r => entry(ctx, r, now)).join("")}`;
  }).join("");
  const empty = all.length ? "No meals in this filter." + button("Show all meals", "caReset") :
    `No club meals planned for this ${single ? "day" : "week"}.` + button("Back to planner", "close");
  return heading("Catering", "Record orders placed with your supplier. Nothing is sent automatically.", "close") +
    `<div class="ca-tools between">${shift}<small>${summary(list)}</small></div>
    <div class="ca-filters pack" role="group" aria-label="Order status">${choices}</div>${vendorBar}` +
    (list.length ? `<div class="ca-tools between"><div class="pack">${selection}</div>
      <div class="pack">${exports}${open ? button(`Mark ordered · ${open}`, "caPreview", "confirm", "primary") : ""}</div></div>
      <div class="ca-head" aria-hidden="true"><span></span><span>Meal</span><span>Supplier / Location</span>
        <span class="ca-qty">Portions</span><span>Order by</span><span>Status</span></div>${body}` :
      `<div class="ca-empty">${empty}</div>`);
}

function edit(ctx, r) {
  const count = ctx.roster.length;
  return heading("Order details", `${showDate(r.date)} · ${labels[r.slot]}`) +
    `<form class="editor ca-edit" data-submit="caSave" autocomplete="off">
      <div class="ca-info"><div class="between"><h3>${clean(r.title)}</h3>${status(r)}</div>
        <small>${clean(r.time)} · ${clean(r.place)}</small></div>
      ${ctx.temp.quick ? "<small>Confirm supplier and portions before marking this meal ordered. No order is sent.</small>" : ""}
      ${r.order === 2 ? '<div class="ca-warning">Check the revised order with your supplier.</div>' : ""}
      <div class="ca-fields">
        <label>Supplier<input name="caSupplier" required maxlength="100" value="${clean(r.supplier)}"></label>
        <label>Portions<input type="number" name="caCount" required min="1" max="9999" step="1" value="${r.count}"></label>
      </div>
      ${count ? `<div class="between"><small>Active roster · ${count} player${count === 1 ? "" : "s"}. Check attendance and add staff.</small>
        ${button("Use headcount", "caSuggested", count, "ghost")}</div>` : ""}
      <div class="ca-fields">
        <label>Order by<input type="date" name="caDate" required min="2000-01-01" max="${r.date}" value="${clean(r.deadlineDate)}"></label>
        <label>Deadline<input type="time" name="caTime" required value="${clean(r.deadline)}"></label>
      </div>
      <small>These details stay in Catering. Player menus are unchanged.</small>
      ${r.order ? "<small>Reopening changes the status only. Save any edits first and contact your supplier separately.</small>" : ""}
      <div class="error" role="alert"></div><div class="bar">
        <button type="submit" class="${r.order === 1 ? "primary" : ""}">Save details</button>
        ${r.order !== 0 ? '<button type="submit" formnovalidate data-submit="caReopen">Reopen order</button>' : ""}
        ${r.order !== 1 ? '<button type="submit" class="primary" data-submit="caOrdered">Mark ordered</button>' : ""}
      </div></form>`;
}

function preview(ctx) {
  const mode = ctx.temp.mode;
  const rows = selectedRows(ctx, mode);
  if (!rows.length) return overview(ctx);
  const confirm = mode === "confirm";
  const incomplete = rows.filter(problem);
  const invalid = incomplete[0];
  const suppliers = [...new Set(rows.map(r => r.supplier).filter(Boolean))];
  const missing = rows.filter(r => !r.supplier).length;
  const info = [suppliers.length === 1 ? clean(suppliers[0]) : suppliers.length ? suppliers.length + " suppliers" : "",
    missing ? missing + " without supplier" : ""].filter(Boolean).join(" · ");
  const breakdown = statuses.map((key, i) => {
    const n = rows.filter(r => r.order === i).length;
    return n ? `${filters[key]} · ${n}` : "";
  }).filter(Boolean).join(" / ");
  const mixed = !confirm && suppliers.length > 1 ?
    `<div class="ca-warning" role="alert">This file includes multiple suppliers. Filter by supplier before sharing externally.</div>` : "";
  const controls = confirm ?
    `<small>Confirm only orders already placed with your supplier.</small>${invalid ?
      button("Complete order details", "caEdit", invalid.id, "primary") :
      button(`Confirm ordered · ${rows.length}`, "caConfirm", "", "primary")}` :
    `<div class="segment">${["PDF", "Excel"].map(m => button(m, "caPreview", m, "", pressed(mode === m))).join("")}</div>
      ${button(mode === "Excel" ? "Download Excel" : "Print / Save PDF", "caExport", mode, "primary")}`;
  return heading(confirm ? "Confirm orders" : `${mode} preview`, summary(rows) +
    " · Selected meals · " + info) +
    `<div class="ca-tools between"><b>${breakdown}</b><small>Nothing is sent to suppliers.</small></div>` +
    mixed + (invalid ? `<div class="ca-warning" role="alert">${incomplete.length} incomplete ·
      ${shortDate(invalid.date)} · ${labels[invalid.slot]} · ${problem(invalid)}
      ${confirm ? "" : button("Edit order", "caEdit", invalid.id, "ghost")}</div>` : "") +
    `<div class="ca-tools between">${controls}</div>
    <div class="ca-sheet">${mode === "Excel" ? excelPreview(rows) : cateringPaper(rows)}</div>`;
}

export function renderCatering(ctx) {
  const row = ctx.temp.edit && cateringRows(ctx.data, dates(ctx)).find(r => r.id === ctx.temp.edit);
  const html = row ? edit(ctx, row) : modes.includes(ctx.temp.mode) ? preview(ctx) : overview(ctx);
  return `<section class="nutrition-catering">${html}</section>`;
}

// The planner can confirm in one tap when valid order details already exist.
// Incomplete or outdated details use the same editor as Catering.
export function quickOrder(ctx, slot) {
  const row = cateringRows(ctx.data, [ctx.date]).find(r => r.slot === slot);
  if (!row) warn("Choose an existing meal.");
  if (problem(row)) return { view: "catering", temp: { edit: row.id, single: true, quick: true } };
  return { write: "updateOrder", temp: { slot, order: 1 } };
}

export function cateringAction(ctx, action, key, fields) {
  if (action === "catering") {
    const temp = { filter: Object.hasOwn(filters, key) ? key : "all" };
    const date = key?.slice(0, 10);
    if (validDate(date) && cateringRows(ctx.data, [date]).some(r => r.id === key)) {
      return { tab: "calendar", view: "catering", date, temp: { ...temp, edit: key, single: true } };
    }
    return { tab: "calendar", view: "catering", temp };
  }
  if (ctx.view !== "catering") return;
  if (action === "caBack" && ctx.temp.quick) return {};
  if (action === "caBack") return ctx.temp.edit ? nav(ctx, { edit: "" }) : back(ctx);
  const reset = { picked: [], reselect: !!ctx.temp.picked?.length };
  if (action === "caFilter" && Object.hasOwn(filters, key)) {
    return key === currentFilter(ctx) ? back(ctx) : back(ctx, { ...reset, filter: key });
  }
  if (action === "caSupplierFilter" || action === "caReset") {
    const vendor = action === "caReset" || !key ? undefined : key.slice(1);
    if (action === "caSupplierFilter" && vendor === ctx.temp.vendor) return back(ctx);
    return back(ctx, { ...reset, vendor, filter: action === "caReset" ? "all" : currentFilter(ctx) });
  }
  if (action === "caShift" && ["-1", "1"].includes(key)) {
    return nav(ctx, { ...reset, vendor: undefined }, addDays(ctx.date, Number(key) * (ctx.temp.single ? 1 : 7)));
  }
  if (action === "caWeek" || action === "caToday") {
    return nav(ctx, { ...reset, vendor: undefined, single: false }, action === "caToday" ? ctx.today : ctx.date);
  }
  if (action === "caPreview" && modes.includes(key)) {
    if (!selectedRows(ctx, key).length) warn("Select meals first.");
    return nav(ctx, { mode: key });
  }
  if (action === "caEdit") return nav(ctx, { edit: key });
  if (action === "caSelect" || action === "caToggle") {
    const list = cateringRows(ctx.data, dates(ctx)).filter(r => inFilter(ctx, r));
    const group = list.filter(r => action === "caToggle" ? r.id === key : key === "week" || r.date === key);
    const include = !group.every(r => picked(ctx, r));
    return nav(ctx, { reselect: false, picked: list.filter(r => group.includes(r) ? include : picked(ctx, r)).map(r => r.id) });
  }
  if (action === "caConfirm") return { write: action };
  if (action === "caExport" && key === ctx.temp.mode && ["Excel", "PDF"].includes(key)) {
    const rows = selectedRows(ctx, key);
    if (!rows.length) return back(ctx);
    try {
      if (key === "Excel") downloadCatering(rows);
      else printCatering(rows);
    } catch {
      warn("Could not open the export. Check browser permissions and try again.");
    }
  }
}

function persist(next, row, order) {
  const { date, slot, supplier, count, deadlineDate, deadline } = row;
  next.catering ??= {};
  next.catering[date] ??= {};
  next.catering[date][slot] = { count, supplier, deadlineDate, deadline };
  next.d[date].m[slot][4] = order;
}

export function saveCatering(ctx, op, fields, next) {
  if (ctx.view !== "catering") return;
  if (op === "caConfirm") {
    const rows = selectedRows(ctx, "confirm");
    if (ctx.temp.mode !== "confirm" || !rows.length || rows.some(problem)) warn("Complete the selected orders first.");
    for (const row of rows) persist(next, row, 1);
    return { ...back(ctx, { picked: [] }), message: `${rows.length} marked ordered · Player menus unchanged` };
  }
  if (!["caSave", "caOrdered", "caReopen"].includes(op)) return;
  const row = cateringRows(ctx.data, dates(ctx)).find(r => r.id === ctx.temp.edit);
  if (!row) warn("Choose a club meal.");
  if (op === "caReopen") {
    next.d[row.date].m[row.slot][4] = 0;
    if (ctx.temp.quick) return { message: "Order reopened · Supplier not contacted" };
    return { ...back(ctx), message: "Order reopened · Supplier not contacted" };
  }
  const updated = { ...row, supplier: fields.caSupplier?.trim(), count: Number(fields.caCount),
    deadlineDate: fields.caDate, deadline: fields.caTime };
  const issue = problem(updated);
  if (issue) warn(issue);
  const changed = ["count", "supplier", "deadlineDate", "deadline"].some(k => row[k] !== updated[k]);
  const order = op === "caOrdered" ? 1 : row.order === 1 && changed ? 2 : row.order;
  persist(next, updated, order);
  const message = order === 2 ? "Saved · Check the order with your supplier" : op === "caOrdered" ? "Order recorded" :
    "Order details saved";
  if (ctx.temp.quick) {
    const undo = op === "caOrdered" ? { date: row.date, slot: row.slot, previous: row.order, set: 1, hadDetails: true } : null;
    return { message, undo };
  }
  const nextView = { ...ctx, data: next };
  const remaining = selectedRows(nextView, ctx.temp.mode);
  const resume = ctx.temp.mode && remaining.length ? ctx.temp.mode : "";
  return { ...nav(ctx, { edit: "", mode: resume, picked: remaining.map(r => r.id) }), message };
}
