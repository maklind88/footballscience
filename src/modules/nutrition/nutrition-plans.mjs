import { active, labels, mealRows, planStatus, record, times } from "./nutrition-state.mjs";
import { dateNumber, indexInWeek, shortDate, showDate, weekDays, weekName, weekStart, weekday } from "./nutrition-dates.mjs";
import { area, button, clean, context, form, hint, icon, input, lockIcon, mealInfo, notice, pressed, previewMeals, select, tag, weekStrip, why } from "./nutrition-renderer.mjs";
import { kitForm } from "./nutrition-library.mjs";

function rosterList({ roster, player, shared, data, date }) {
  const people = roster.map(({ id, name, number }) => {
    const plan = record(data, id, date);
    const alert = plan?.pending ? "New message" : plan?.alerts?.length ? "Review menu" : "";
    const initials = String(name).split(" ").slice(0, 2).map(word => word[0]).join("");
    return button(`<span class="avatar">${clean(number || initials)}</span><span><b>${clean(name)}</b>
      <small class="${alert ? "amber" : ""}">${alert || planStatus(plan)}</small></span>
      ${plan?.live ? '<span class="onmark">✓</span>' : ""}`, "pick", id, "person", pressed(player.id === id));
  }).join("");
  return `<div class="roster"><div class="between"><h4>Squad</h4><small>${shared} of ${roster.length} shared</small></div>
    <input class="player-search" type="search" aria-label="Find a player" placeholder="Name or number" autocomplete="off">
    <div class="squadlist">${people}</div><small class="no-match" role="status" hidden>No players found</small><small class="rfoot">Team meals are automatic. Personal plans are optional.</small></div>`;
}

function weekNav({ date, today }) {
  return `<div class="pack weeknav">
    ${button(icon("left"), "move", -7, "arrow", 'aria-label="Previous week"')}
    <b>${weekName(date)}</b>
    ${button(icon("right"), "move", 7, "arrow", 'aria-label="Next week"')}
    ${weekStart(date) !== weekStart(today) ? button("This week", "move", 0, "ghost") : ""}</div>`;
}

function weekCell(rows, slot) {
  const pieces = rows.filter(x => slot < 0 ? ![0, 1, 3].includes(x.k) : x.k === slot);
  const meals = pieces.map(({ meal, own }) => `<span class="dishline ${own ? "own" : ""}">
    ${own ? '<i aria-label="Personal">◆</i> ' : ""}${clean(meal[2])}${slot >= 0 ? `<small>${clean(meal[0])}</small>` : ""}</span>`).join("");
  return `<span class="wc"><small class="coltype">${labels[slot] || "Snacks"}</small>
    ${meals || '<span class="dashtext">—</span>'}</span>`;
}

function weekTable({ data, date, week, schedule }, compact = false) {
  const rows = weekDays(date).map(iso => {
    const day = data.p[iso];
    const items = mealRows(iso, week, day);
    const event = day || schedule(iso) || {};
    const activity = event.away ? "Away game" : event.md ? "MD−1" : event.activity?.split(" · ")[0];
    const meals = items.length ? [0, 1, 3, -1].map(slot => weekCell(items, slot)).join("") : '<span class="nomenus">No meals posted</span>';
    const stamp = `<span class="weekdate"><b>${day && day.c >= 0 ? `<span class="dot color${day.c}"></span> ` : ""}
      ${weekday(iso)} ${dateNumber(iso)}</b><small>${clean(activity)}</small></span>`;
    const label = showDate(iso) + " · " + (items.map(x => x.meal[2]).join(", ") || "No meals");
    return button(stamp + meals, "pickDay", iso, "weekrow" + (iso === date ? " current" : ""), `aria-label="${clean(label)}"`);
  }).join("");
  return `<div class="wtable${compact ? " handheld" : ""}"><div class="weekrow whead">
    <span>Day</span><span>Breakfast</span><span>Lunch</span><span>Dinner</span><span>Snacks</span>
    </div>${rows}</div>`;
}

function preview(ctx) {
  const { plan, data, date, published, player, wide, view } = ctx;
  const draft = view === "previewPlan" && plan?.draft;
  const week = draft || plan?.live;
  const rows = mealRows(date, week, published);
  const body = wide ? `<h4 class="subhead">${weekName(date)}</h4>${week ? '<div class="nlegend own">◆ Personal</div>' : ""}
    ${weekTable({ ...ctx, week }, true)}` :
    `${weekStrip(date)}<h4 class="mobtitle">${showDate(date)}</h4>${context(published)}${previewMeals(rows, data, published)}`;
  return `<div class="playerzone">
    <div class="between prebar"><div><b>${clean(player.name)} · ${draft ? "Draft preview" : "Player preview"}</b>
      <small>${weekName(date)}</small></div>${button("Back to plans", "close")}</div>
    <div class="phone"><div class="between"><h3>My meals</h3><div class="segment">
      ${button("Day", "phoneMode", "day", "", pressed(!wide))}
      ${button("Week", "phoneMode", "week", "", pressed(wide))}
    </div></div>${body}</div>
    ${active(draft) ? `<div class="reviewbar">${button("Review &amp; share with " + clean(player.name), "reviewShare", "", "primary")}</div>` : ""}
    </div>`;
}

function dayView({ date, week, published, data }) {
  const rows = mealRows(date, week, published);
  const items = rows.map(row => `<div class="detailmeal">
    <time>${clean(row.meal[0])}</time><div>
      <div class="pack"><small>${labels[row.k]}</small>${row.own ? tag(row.replaced ? "Replaces club meal" : "Personal") : tag("Club", "plain")}</div>
      <b>${clean(row.meal[2])}</b><small>${clean(row.meal[1])}</small>${mealInfo(row)}</div>
    ${week ? button(row.own ? "Edit" : "Adapt", "meal", row.k, "ghost") : ""}</div>`).join("");
  return `${weekStrip(date)}<div class="between subhead"><h4>${showDate(date)}</h4>
    ${week ? button("＋ Add meal", "newMeal", "", "primary") : ""}</div>${context(published)}
    ${items || notice("No meals posted for this day.")}${why(data, published)}`;
}

function linkNotice(player) {
  if (player.linked === false) return notice("No linked FS Player account. Published meals will be available when this player connects.", "warnbox");
  if (player.linked === null) return notice("Could not check the FS Player account link. Refresh before sharing.", "warnbox");
  return "";
}

function overview(ctx) {
  const { date, player, plan, week, view, data } = ctx;
  const name = clean(player.name);
  const mode = view === "day";
  const alerts = plan?.alerts || [];
  const messages = plan?.chat || [];
  const share = plan?.draft ? button(plan.live ? "Share changes" : "Share week", "reviewShare", "", "primary", active(week) ? "" : "disabled") :
    week ? "" : button("＋ Create plan", "create", "", "primary");
  return `<div class="between"><div class="pack">
    <h3>${name}</h3>${tag(planStatus(plan), plan?.draft ? "wait" : plan?.live ? "" : "plain")}
    ${plan?.ack && plan.live ? tag("Received", "away") : ""}</div>
    <div class="pack">${button("Published view", "livePreview", "", "ghost")}
      ${plan?.draft ? button("Preview", "previewPlan") : ""}${share}</div></div>
    ${linkNotice(player) || (!week ? notice(name + " sees the club menu. Create a private plan only if needed.") : "")}
    ${alerts.length ? notice("Club menu changed · " + alerts.map(shortDate).join(", ") + " " + button("Review", "review", alerts[0], "ghost"), "warnbox") : ""}
    <div class="between toolsline"><div class="segment">
      ${button("Week", "close", "", "", pressed(!mode))}${button("Day", "day", "", "", pressed(mode))}
    </div><div class="pack">
      ${week ? (data.saved.length ? button("Use template", "create", "", "ghost") : "") + button("Save as template", "saveWeek", "", "ghost", active(week) ? "" : "disabled") : ""}
      ${plan?.live || messages.length ? button((plan?.pending ? "● " : "") + "Messages" + (messages.length ? " (" + messages.length + ")" : ""), "chat", "", "ghost") : ""}
    </div></div>
    ${mode ? dayView(ctx) : weekTable(ctx) + (week ? '<div class="pack nlegend"><span class="own">◆ Personal</span><span>Club meals in plain text</span></div>' : "")}
    ${week ? `<div class="between tail"><small class="pack">${lockIcon} Private · Ends ${shortDate(weekDays(date)[6])}</small>
      <div class="pack">${plan.draft ? button("Discard draft", "discard", "", "ghost") : ""}
      ${plan.live ? button("End plan", "end", "", "ghost red") : ""}</div></div>` : ""}`;
}

function personalForm({ date, week, temp, player, published }) {
  const day = week[indexInWeek(date)];
  const k = temp.slot;
  const own = day[k];
  const club = published?.m[k];
  const v = own || club || [times[k], "", "", ""];
  const list = labels.flatMap((title, i) => day[i] && i !== k ? [] : [[i, title + (published?.m[i] ? " · replaces club" : "")]]);
  const name = clean(player.name);
  const fields = (own ? `<h4>${labels[k]}</h4>` : select("Meal", "personalSlot", list, k)) +
    (club ? notice("Replaces " + clean(club[2]) + " at " + clean(club[0]) + " for " + name + " only.") : "") +
    input("Meal title", "ptitle", v[2], 60) +
    `<div class="spread">${input("Time", "ptime", v[0], 5, "time")}${input("Location or pickup", "pplace", v[1], 58)}</div>
    <div class="spread">${input("Portion · optional", "pamount", v[4], 38)}${input("Alternative · optional", "palt", v[5], 75)}</div>` +
    area("Private note to " + name, "pnote", own ? v[3] : "", 200, 2);
  return form(own ? "Edit personal meal" : club ? "Adapt club meal" : "Add personal meal", name + " · " + showDate(date), fields,
    "Save to draft", "savePersonal", own ? button(club ? "Restore club meal" : "Remove", "removeMeal", k, "danger") : "", "day");
}

function reviewClub({ plan, player, date, published }) {
  const j = indexInWeek(date);
  const summaries = labels.map((title, i) => {
    const current = plan.live?.[j][i];
    const draft = plan.draft?.[j][i];
    if (!current && !draft) return "";
    const summary = meal => meal ? clean([meal[2], meal[0], meal[1]].join(" · ")) : "No personal entry";
    return `<div class="compare"><b>${title}</b>
      <small>Club · ${published?.m[i] ? summary(published.m[i]) : "No service"}</small>
      ${current ? `<small>Personal · ${summary(current)}</small>` : ""}
      ${plan.draft ? `<small>Draft · ${summary(draft)}</small>` : ""}</div>`;
  }).join("");
  return form("Club menu updated", clean(player.name) + " · " + showDate(date),
    notice("Personal entries have been preserved. Check the revised times and meal options.") + summaries,
    "Keep personal entries", "clearReview", button("Edit day", "day"));
}

function reviewShare(ctx) {
  const { week, plan, player, date } = ctx;
  const name = clean(player.name);
  const count = week.reduce((sum, day) => sum + Object.keys(day).length, 0);
  const days = week.filter(day => Object.keys(day).length).length;
  const warn = plan.alerts?.length;
  return form("Share privately with " + name + "?", name + " · " + weekName(date),
    linkNotice(player) +
    notice(`${count} personal ${count === 1 ? "entry" : "entries"} across ${days} ${days === 1 ? "day" : "days"}. Only ${name} will see the changes. Team orders stay unchanged.`) +
    (warn ? notice("Check the updated club menu before sharing.", "warnbox") : "") + weekTable(ctx, true),
    warn ? "Review menu" : "Share with " + name, warn ? "review" : "confirmShare", button("Player preview", "previewPlan"));
}

function chat({ player, plan, date }) {
  const name = clean(player.name);
  const content = (plan.chat || []).map(({ type, n, text }) =>
    `<div class="bubble ${type === "Reply" ? "ownmsg" : ""}"><small>${type === "Reply" ? "Nutritionist" : name}
      · ${clean(type)} · ${shortDate(n)}</small>${clean(text)}</div>`).join("");
  const fields = (content || notice("No messages this week.")) +
    (plan.live ? area("Private message to " + name, "msg", "", 320, 3) : hint("Plan ended · History only"));
  return form("Messages", name + " · " + weekName(date), fields, plan.live ? "Send" : "", "send");
}

function content(ctx) {
  const { date, view, player } = ctx;
  const sub = clean(player.name) + " · " + weekName(date);
  if (view === "create") return kitForm(ctx);
  if (view === "meal") return personalForm(ctx);
  if (view === "removeMeal") return form("Remove personal entry?", sub,
    notice("The published club meal, if any, will be visible again when you share the changes."), "Remove from draft", "removeYes", "", "day");
  if (view === "review") return reviewClub(ctx);
  if (view === "reviewShare") return reviewShare(ctx);
  if (view === "end") return form("End this week’s plan?", sub,
    notice("This removes the private plan and its draft for this week. The player will see the club menu. Other weeks and messages are kept."), "End plan", "endYes");
  if (view === "discard") return form("Discard the draft?", sub, notice("The current published menu is unchanged."), "Discard draft", "discardYes");
  if (view === "saveWeek") return form("Save a weekly template", sub, input("Template name", "tplName", "", 45) +
    notice("Meal titles, times, locations, portions and alternatives will be copied. Private notes and messages are excluded. Check meals for identifying details before reuse."), "Save template", "storeWeek");
  if (view === "chat") return chat(ctx);
  return overview(ctx);
}

export function plansPage(ctx) {
  if (!ctx.player) return '<div class="pad"><h3>Player plans</h3>' + notice("No players are available for this team.") + "</div>";
  if (["livePreview", "previewPlan"].includes(ctx.view)) return preview(ctx);
  return `<div class="fullplans"><div class="between topweek">
    <div><h3>Player plans</h3><small>Private · ${ctx.date.slice(0, 4)}</small></div>${weekNav(ctx)}</div>
    <div class="rostergrid">${rosterList(ctx)}<div class="pbody">${content(ctx)}</div></div></div>`;
}
