import { active, labels, mealRows, openRequests, planStatus, record, times } from "./nutrition-state.mjs";
import { dateNumber, indexInWeek, shortDate, showDate, weekDays, weekName, weekStart, weekday } from "./nutrition-dates.mjs";
import { area, button, clean, context, form, hint, icon, input, lockIcon, mealInfo, notice, pressed, previewMeals, select, tag, weekStrip, why } from "./nutrition-renderer.mjs";
import { kitForm } from "./nutrition-library.mjs";
import { checkbox } from "./nutrition-renderer.mjs";
import { due, linkedWeeks, needsCheck, planDates, profileOf, within } from "./nutrition-personal.mjs";
import { dateEditor, dateFields, periodName, profileEditor, profileStrip, repeatFields, reusePage, termination } from "./nutrition-personal-forms.mjs";

function requestLabel(plan) {
  const latest = plan?.chat?.at(-1);
  if (openRequests(plan).length) return "Adjustment requested";
  if (latest?.type === "Question") return "Question";
  return plan?.pending ? "New message" : "";
}

const displayedStatus = plan => plan?.live && plan.draft ? "Draft changes" : planStatus(plan);

function rosterList({ roster, player, shared, data, date, today }) {
  let follow = 0;
  const people = roster.map(({ id, name, number }) => {
    const plan = record(data, id, date);
    const alert = requestLabel(plan) || (plan?.alerts?.length ? "Review menu" : due({ data, player: { id }, today }) ? "Review due" : "");
    if (alert) follow++;
    const initials = String(name).split(" ").slice(0, 2).map(word => word[0]).join("");
    const flags = `data-plans="${!!(plan?.draft || plan?.live)}" data-follow="${!!alert}"`;
    return button(`<span class="avatar">${clean(number || initials)}</span><span><b>${clean(name)}</b>
      <small class="${alert ? "amber" : ""}">${alert || displayedStatus(plan)}</small></span>`, "pick", id, "person", pressed(player.id === id) + " " + flags);
  }).join("");
  return `<div class="roster"><div class="between"><h4>Squad</h4><small>${shared} of ${roster.length} shared</small></div>
    <input class="player-search" type="search" aria-label="Find a player" placeholder="Name or number" autocomplete="off">
    <div class="plan-filters segment" role="group" aria-label="Filter players">
      ${button("All", "planFilter", "all", "", pressed(true))}
      ${button("Plans", "planFilter", "plans", "", pressed(false))}
      ${button("Follow up" + (follow ? " " + follow : ""), "planFilter", "follow", follow ? "amber" : "", pressed(false))}
    </div>
    <div class="squadlist">${people}</div>
    <div class="no-match" hidden><small role="status">No players found</small>${button("Clear filters", "planFilter", "clear", "ghost")}</div></div>`;
}

function weekNav({ date, today }) {
  const days = weekDays(date);
  const years = days[0].slice(0, 4) + (days[0].slice(0, 4) === days[6].slice(0, 4) ? "" : "–" + days[6].slice(0, 4));
  return `<div class="pack weeknav">
    ${button(icon("left"), "move", -7, "arrow", 'aria-label="Previous week"')}
    <b>${weekName(date)} <span>${years}</span></b>
    ${button(icon("right"), "move", 7, "arrow", 'aria-label="Next week"')}
    ${weekStart(date) !== weekStart(today) ? button("This week", "move", 0, "ghost") : ""}</div>`;
}

function weekCell(rows, slot, iso, editable) {
  const pieces = rows.filter(x => slot < 0 ? ![0, 1, 3].includes(x.k) : x.k === slot);
  const meals = pieces.map(({ meal, own, k }) => {
    const cls = "dishline" + (own ? " own" : "");
    const content = (own ? lockIcon : "") + clean(meal[2]) + `<small>${clean(meal[0])}</small>`;
    if (!editable) return `<span class="${cls}">${content}</span>`;
    const action = own ? "Edit personal" : "Adapt club";
    const description = clean(`${action} ${labels[k]} for ${showDate(iso)}, ${meal[2]} at ${meal[0]}`);
    return button(content, "openPersonal", iso + "/" + k, cls, `aria-label="${description}" title="${action} meal"`);
  }).join("");
  const index = slot < 0 ? 2 : slot;
  const add = `Add ${labels[index]} for ${showDate(iso)}`;
  const empty = editable ? button(icon("add"), "openPersonal", iso + "/" + index, "slot-add", `aria-label="${add}" title="${add}"`)
    : '<span class="dashtext">—</span>';
  return `<span class="wc"><small class="coltype">${labels[slot] || "Snacks"}</small>${meals || empty}</span>`;
}

function weekTable(ctx, compact = false) {
  const { data, date, week, schedule } = ctx;
  const rows = weekDays(date).map(iso => {
    const editable = !compact && within(iso, planDates(ctx));
    const day = data.p[iso];
    const items = mealRows(iso, week, day);
    const event = day || (!compact && schedule(iso)) || {};
    const activity = event.away ? "Away game" : event.md ? "MD−1" : event.activity?.split(" · ")[0];
    const stamp = `<b>${day && day.c >= 0 ? `<span class="dot color${day.c}"></span> ` : ""}
      ${weekday(iso)} ${dateNumber(iso)}</b>${activity ? `<small>${clean(activity)}</small>` : ""}`;
    const cls = "weekrow" + (iso === date ? " current" : "");
    const empty = editable ? button(icon("add") + " Add a meal", "openPersonal", iso + "/0", "inline nomenus", `aria-label="Add a meal for ${showDate(iso)}"`) : '<span class="nomenus">No meals posted</span>';
    const meals = items.length ? [0, 1, -1, 3].map(slot => weekCell(items, slot, iso, editable)).join("") : empty;
    if (editable) {
      const dayLink = button(stamp, "pickDay", iso, "weekdate", `aria-label="Open ${showDate(iso)}"`);
      return `<div class="${cls} slot-row">${dayLink}${meals}</div>`;
    }
    const label = showDate(iso) + " · " + (items.map(x => (x.own ? "Personal " : "") + x.meal[2]).join(", ") || "No meals");
    return button(`<span class="weekdate">${stamp}</span>` + meals, "pickDay", iso, cls, `aria-label="${clean(label)}"`);
  }).join("");
  return `<div class="wtable${compact ? " handheld" : ""}"><div class="weekrow whead">
    <span>Day</span><span>Breakfast</span><span>Lunch</span><span>Snacks</span><span>Dinner</span>
    </div>${rows}</div>`;
}

function preview(ctx) {
  const { plan, data, date, published, player, wide, view } = ctx;
  const draft = view === "previewPlan" && plan?.draft;
  const week = draft || plan?.live;
  const rows = mealRows(date, week, published);
  const body = wide ? `<h4 class="subhead">${weekName(date)}</h4>${week ? `<div class="nlegend own">${lockIcon} Personal</div>` : ""}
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

function dayView(ctx) {
  const { date, week, published, data } = ctx;
  const editable = within(date, planDates(ctx));
  const rows = mealRows(date, week, published);
  const items = rows.map(row => `<div class="detailmeal">
    <time>${icon(row.k < 4 ? labels[row.k] : "Snack")}${clean(row.meal[0])}</time><div>
      <div class="pack"><small>${labels[row.k]}</small>${row.own ? tag(row.replaced ? "Replaces club meal" : "Personal") : tag("Club", "plain")}</div>
      <b>${clean(row.meal[2])}</b><small>${clean(row.meal[1])}</small>${mealInfo(row)}</div>
    ${editable ? button(row.own ? "Edit" : "Adapt", "meal", row.k, "ghost") : ""}</div>`).join("");
  return `${weekStrip(date)}<div class="between subhead"><h4>${showDate(date)}</h4>
    ${editable && rows.length < labels.length ? button(icon("add") + " Add meal", "newMeal", "", "inline") : ""}</div>${context(published)}
    ${week && !editable ? hint("Outside the plan dates. Edit dates to add a personal meal.") : ""}
    ${items || notice(week ? "No meals yet. Add a meal for this player." : "No meals posted for this day.")}${why(data, published)}`;
}

function linkNotice(player) {
  if (player.linked === false) return notice("No linked FS Player account. Published meals will be available when this player connects.", "warnbox");
  if (player.linked === null) return notice("Could not check the FS Player account link. Refresh before sharing.", "warnbox");
  return "";
}

function playerHeading(ctx) {
  const { player, plan, week } = ctx;
  const name = clean(player.name);
  const visible = plan?.live ? (plan.draft ? "The previous plan stays published until you share changes." :
    "Personal meals are private to this player.") : (week ? "The club menu stays published until you share the draft." :
    "Create a private plan only if needed.");
  const ready = plan?.draft && linkedWeeks(ctx).some(row => active(row.plan.draft) || row.plan.live);
  const share = plan?.draft ? button("Review &amp; share", "reviewShare", "", "primary", ready ? "" : "disabled") :
    week ? "" : button(icon("add") + " Create plan", "create", "", "primary inline");
  return `<div class="between player-heading">
    <div><div class="pack"><h3>${name}</h3>${tag(displayedStatus(plan), plan?.draft ? "wait" : plan?.live ? "" : "plain")}
      ${plan?.ack && plan.live && !plan.draft ? tag(icon("ordered") + " Received", "away") : ""}</div>
      <small>${visible}</small></div>
    <div class="pack">${button(icon("eye") + " Published view", "livePreview", "", "ghost")}
      ${plan?.draft ? button("Preview", "previewPlan") : ""}${share}</div></div>`;
}

function overview(ctx) {
  const { date, player, plan, week, view, data } = ctx;
  const mode = view === "day";
  const alerts = plan?.alerts || [];
  const messages = plan?.chat || [];
  const latest = openRequests(plan)[0] || messages.at(-1);
  const request = requestLabel(plan);
  const chat = plan?.live || messages.length ? button(request ? "Reply" : messages.length ? "Conversation" : "Message player", "chat", "", request ? "" : "ghost") : "";
  return `${playerHeading(ctx)}${linkNotice(player)}${profileStrip(ctx)}
    ${request ? notice(`<div class="between"><b>${request}${latest ? " · " + shortDate(latest.n) : ""}</b><div class="pack">${latest?.type === "Adjustment" ? button("View meals", "pickDay", latest.n, "ghost") : ""}${chat}</div></div>`, "warnbox plan-alert") : ""}
    ${alerts.length ? notice(`<div class="between"><b>Club menu changed · ${alerts.map(shortDate).join(", ")}</b>${button("Review", "review", alerts[0])}</div>`, "warnbox plan-alert") : ""}
    <div class="between private-tools"><div class="pack">
      ${week ? button(icon("pending") + periodName(planDates(ctx)), "planDates", "", "ghost", 'aria-label="Edit plan dates"') : ""}
      ${button("Copy week", "reuse", "", "ghost")}
      ${request ? "" : chat}
    </div>
    <div class="segment" role="group" aria-label="Plan view">
      ${button("Week", "close", "", "", pressed(!mode))}${button("Day", "day", "", "", pressed(mode))}
    </div></div>
    ${mode ? dayView(ctx) : weekTable(ctx)}
    ${week ? `<div class="between tail"><div class="pack">
      ${data.saved.length ? button("Use template", "create", "", "ghost") : ""}
      ${active(week) ? button("Save as template", "saveWeek", "", "ghost") : ""}</div>
      <div class="pack">${plan.draft ? button("Discard draft", "discard", "", "ghost") : ""}
      ${plan.live ? button("End plan", "end", "", "ghost red") : ""}</div></div>` : ""}`;
}

function personalForm(ctx) {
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
  const fields = (reminder ? notice(lockIcon + " " + clean(reminder), "warnbox") : "") +
    (own ? `<h4>${labels[k]}</h4>` : select("Meal", "personalSlot", list, k)) +
    (club ? notice("Replaces " + clean(club[2]) + " at " + clean(club[0]) + " for " + name + " only.") : "") +
    input("Meal title", "ptitle", v[2], 60) +
    `<div class="spread">${input("Time", "ptime", v[0], 5, "time")}${input("Location or pickup", "pplace", v[1], 58)}</div>
    <div class="spread">${input("Portion · optional", "pamount", v[4], 38)}${input("Alternative · optional", "palt", v[5], 75)}</div>` +
    area("Note to " + name + " · optional", "pnote", own ? v[3] : "", 200, 2) +
    repeatFields(ctx) + hint(lockIcon + (week ? " Only this player will see the meal and note after sharing." :
      " Saving creates a private draft for " + weekName(date) + ". The player app stays unchanged."));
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
      ${current ? `<small>Shared with player · ${summary(current)}</small>` : ""}
      ${plan.draft ? `<small>Draft · ${summary(draft)}</small>` : ""}</div>`;
  }).join("");
  return form("Club menu updated", clean(player.name) + " · " + showDate(date),
    notice("Personal entries have been preserved. Check the revised times and meal options.") + summaries,
    "Keep personal entries", "clearReview", button("Edit day", "day"));
}

function reviewMeals({ week, date, plan, data }) {
  return weekDays(date).map((iso, j) => {
    const club = data.p[iso];
    const meals = mealRows(iso, week, club).filter(row => row.own);
    const removed = Object.keys(plan.live?.[j] || {}).filter(k => !week[j][k]);
    if (!meals.length && !removed.length) return "";
    const entries = meals.map(row => {
      const { meal, k, replaced } = row;
      const status = replaced ? "Replaces " + clean(club.m[k][2]) : "Personal";
      return `<div class="review-item"><small>${labels[k]} · ${clean(meal[0])} · ${clean(meal[1])}</small>
        <b>${clean(meal[2])}</b><small>${status}</small>${mealInfo(row)}</div>`;
    }).join("");
    const deleted = removed.map(k => `<div class="review-item"><small>${labels[k]} · Personal meal removed</small>
      <b>${club?.m[k] ? "Restores " + clean(club.m[k][2]) : "No club meal posted"}</b></div>`).join("");
    return `<section class="review-day">
      <div class="between"><h4>${showDate(iso)}</h4>${button("Edit day", "pickDay", iso, "ghost", `aria-label="Edit ${showDate(iso)}"`)}</div>
      ${entries}${deleted}</section>`;
  }).join("");
}

function reviewShare(ctx) {
  const { player } = ctx;
  const name = clean(player.name);
  const group = linkedWeeks(ctx);
  const meals = group.flatMap(({ plan }) => plan.draft);
  const count = meals.reduce((sum, day) => sum + Object.keys(day).length, 0);
  const days = meals.filter(day => Object.keys(day).length).length;
  const warn = group.some(({ plan }) => plan.alerts?.length);
  const summary = count ? `${count} personal ${count === 1 ? "meal" : "meals"} on ${days} ${days === 1 ? "day" : "days"}. Only ${name} will see the changes. Club orders stay unchanged.` :
    `${name} will return to the club menu for the meals listed below. This removes the published personal entries.`;
  const sections = group.map(({ date, plan }) => {
    const contents = reviewMeals({ ...ctx, date, plan, week: plan.draft });
    if (!contents || group.length === 1) return contents;
    const size = plan.draft.reduce((total, day) => total + Object.keys(day).length, 0);
    const title = size ? size + (size === 1 ? " personal meal" : " personal meals") : "Return to club menu";
    return `<details class="review-week" ${date === weekStart(ctx.date) ? "open" : ""}><summary>${weekName(date)} · ${title}</summary>${contents}</details>`;
  }).join("");
  const profile = profileOf(ctx);
  const checkText = [profile.allergy, profile.source, due(ctx) && "Profile review due"].filter(Boolean).join(" · ");
  const reminder = needsCheck(ctx) ? notice(lockIcon + " " + clean(checkText) +
    button("Profile", "profile", "", "ghost"), "warnbox") +
    checkbox("I reviewed the profile and meal alternatives.", "reviewed", false) : "";
  return form("Share privately with " + name + "?", periodName(planDates(ctx)),
    linkNotice(player) + notice(summary) + sections +
    (warn ? notice("Check the updated club menu before sharing.", "warnbox") : reminder),
    warn ? "Review menu" : "Share with " + name, warn ? "review" : "confirmShare", button("Player preview", "previewPlan"));
}

function chat({ player, plan, date }) {
  const name = clean(player.name);
  const messages = plan.chat || [];
  const latest = messages.at(-1);
  const open = openRequests(plan);
  const requests = open.map(({ text, n, index }) =>
    `<div class="bubble adjustment"><small>Adjustment requested · ${shortDate(n)}</small>${clean(text)}
      <div class="pack">${button("View " + shortDate(n) + " meals", "pickDay", n, "ghost")}
        ${button("Mark resolved", "resolveRequest", index)}</div></div>`).join("");
  const items = messages.flatMap(({ type, n, text }, i) => {
    if (type === "Adjustment") {
      if (!plan.resolved?.includes(i)) return [];
      return `<div class="bubble"><small>Adjustment resolved · ${shortDate(n)}</small>${clean(text)}
        ${button("Reopen", "reopenRequest", i, "ghost")}</div>`;
    }
    const reply = type === "Reply";
    const from = reply ? "Nutrition staff" : name + " · " + clean(type);
    return `<div class="bubble ${reply ? "ownmsg" : ""}"><small>${from} · ${shortDate(n)}</small>${clean(text)}</div>`;
  });
  const older = items.length > 3 ? `<details class="older-replies"><summary>Earlier messages (${items.length - 3})</summary>${items.slice(0, -3).join("")}</details>` : "";
  const day = latest?.type === "Question" ? button("View " + shortDate(latest.n) + " meals", "pickDay", latest.n, "ghost") : "";
  const canReply = plan.live || messages.length;
  const fields = requests + older + (messages.length ? items.slice(-3).join("") : notice("No messages this week.")) +
    (canReply ? area("Private message to " + name + " · " + shortDate(date), "msg", "", 320, 3) : "");
  return form("Messages", name + " · " + weekName(date), fields, canReply ? "Send" : "", "send", day);
}

function content(ctx) {
  const { date, view, player } = ctx;
  const sub = clean(player.name) + " · " + weekName(date);
  if (view === "create") return kitForm(ctx, ctx.week ? "" : dateFields(ctx));
  if (view === "profile") return profileEditor(ctx);
  if (view === "planDates" || view === "checkDates") return dateEditor(ctx);
  if (view === "reuse") return reusePage(ctx);
  if (view === "meal") return personalForm(ctx);
  if (view === "removeMeal") {
    const meal = ctx.week[indexInWeek(date)][ctx.temp.slot];
    const club = ctx.published?.m[ctx.temp.slot];
    return form("Remove " + clean(meal[2]) + "?", clean(player.name) + " · " + showDate(date),
      notice(club ? "Sharing this change restores " + clean(club[2]) + " from the club menu." : "This removes the meal from the draft only."),
      "Remove from draft", "removeYes", "", "day");
  }
  if (view === "review") return reviewClub(ctx);
  if (view === "reviewShare") return reviewShare(ctx);
  if (view === "end" || view === "discard") return termination(ctx, view === "end");
  if (view === "saveWeek") return form("Save a weekly template", sub, input("Template name", "tplName", "", 45) +
    notice("Meal titles, times, locations, portions and alternatives will be copied. Private notes and messages are excluded. Check meals for identifying details before reuse."), "Save template", "storeWeek");
  if (view === "chat") return chat(ctx);
  return overview(ctx);
}

export function plansPage(ctx) {
  if (!ctx.player) return '<div class="pad"><h3>Player plans</h3>' + notice("No players are available for this team.") + "</div>";
  if (["livePreview", "previewPlan"].includes(ctx.view)) return preview(ctx);
  return `<div class="fullplans"><div class="between topweek">
    <h3>Player plans</h3>${weekNav(ctx)}</div>
    <div class="rostergrid">${rosterList(ctx)}<div class="pbody">${content(ctx)}</div></div></div>`;
}
