import { resolutionChoices } from "./nutrition-request-review.mjs";
import { active, labels, levelTitle, mealRows, conversationSubject, planStatus, record } from "./nutrition-state.mjs";
import { dateNumber, indexInWeek, shortDate, showDate, weekDays, weekName, weekStart, weekday } from "./nutrition-dates.mjs";
import { button, checkbox, clean, context, form, hint, icon, input, lockIcon, mealInfo, notice, pressed, previewMeals, tag, weekStrip, why } from "./nutrition-renderer.mjs";
import { bindPlanControls, personalForm } from "./nutrition-plan-editor.mjs";
import { reviewDifferences } from "./nutrition-plan-changes.mjs";
import { kitForm } from "./nutrition-library.mjs";
import { due, linkedWeeks, needsCheck, planDates, profileOf, reuseOptions, within } from "./nutrition-personal.mjs";
import { dateEditor, dateFields, periodName, profileEditor, profileStrip, reusePage, termination } from "./nutrition-personal-forms.mjs";

function requestLabel(plan) {
  const latest = conversationSubject(plan);
  if (latest?.type === "Question") return "Question";
  if (latest?.type === "Adjustment" && latest.index != null) return "Adjustment requested";
  return plan?.pending ? "New message" : "";
}

const displayedStatus = plan => plan?.live && plan.draft ? "Draft changes" : planStatus(plan);

const initials = player => clean(player.number || String(player.name).split(" ").slice(0, 2).map(word => word[0]).join(""));

function avatar(player) {
  const photo = player.photo;
  const allowed = typeof photo === "string" && /^(?:https:\/\/|\/(?![\/\\]))/i.test(photo);
  const image = allowed ? `<img src="${clean(photo)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : "";
  return `<span class="avatar">${initials(player)}${image}</span>`;
}

function rosterList({ roster, player, shared, data, date, today }, open) {
  let follow = 0;
  const people = roster.map(row => {
    const { id, name } = row;
    const plan = record(data, id, date);
    const alert = plan?.alerts?.length ? "Review menu" : due({ data, player: { id }, today }) ? "Review due" : requestLabel(plan);
    if (alert) follow++;
    const flags = `data-plans="${!!(plan?.draft || plan?.live)}" data-follow="${!!alert}"`;
    return button(`${avatar(row)}<span><b>${clean(name)}</b>
      <small class="${alert ? "amber" : ""}">${alert || displayedStatus(plan)}</small></span>`, "pick", id, "person", pressed(player.id === id) + " " + flags);
  }).join("");
  return `<div class="roster" id="n-plan-roster" ${open ? "" : "hidden"}><div class="between"><h4>Squad</h4><small>${shared} of ${roster.length} shared</small></div>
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

function weekCell(rows, slot, iso, editable, compact) {
  const pieces = rows.filter(x => slot < 0 ? ![0, 1, 3].includes(x.k) : x.k === slot);
  const meals = pieces.map(({ meal, own, k }) => {
    const cls = "dishline" + (own ? " own" : "");
    const location = !compact && meal[1] ? " · " + clean(meal[1]) : "";
    const marker = own ? tag(lockIcon + " For you", "for-you") : "";
    const content = `<span class="meal-name">${clean(meal[2])}</span><small><span>${clean(meal[0])}${location}</span>${marker}</small>`;
    if (!editable) return `<span class="${cls}">${content}</span>`;
    const action = own ? "Edit personal" : "Adapt club";
    const description = clean(`${action} ${labels[k]} for ${showDate(iso)}, ${meal[2]} at ${meal[0]}, ${meal[1]}`);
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
  const personalOnly = !compact && active(week) && ctx.planPersonalOnly;
  const hasDinner = weekDays(date).some((iso, i) => week?.[i][3] || (!personalOnly && data.p[iso]?.m?.[3]));
  const slots = hasDinner ? [0, 1, -1, 3] : [0, 1, -1];
  const bounds = planDates(ctx);
  const rows = weekDays(date).map(iso => {
    const editable = !compact && within(iso, bounds);
    const day = data.p[iso];
    const items = mealRows(iso, week, personalOnly ? null : day);
    const event = day || (!compact && schedule(iso)) || {};
    const activity = event.away ? "Away game" : event.game ? "Match day" : event.md ? "MD−1" :
      event.extra ? levelTitle(event.extra) : event.c >= 0 ? levelTitle(event.c) : event.activity?.split(" · ")[0];
    const dot = event.c >= 0 ? `<span class="dot color${event.c}"></span> ` : "";
    const current = iso === ctx.today && !compact ? '<span class="plan-today">Today</span>' : "";
    const stamp = `<b>${weekday(iso)} ${dateNumber(iso)}${current}</b>${activity ? `<small>${dot}${clean(activity)}</small>` : ""}`;
    const cls = "weekrow" + (iso === date ? " current" : "");
    const reason = personalOnly && day ? "Follows team menu" : "No meals posted";
    const empty = editable ? button(icon("add") + (personalOnly && day ? " Personal meal" : " Add a meal"), "openPersonal", iso + "/" + slots[0], "inline nomenus", `aria-label="Add a meal for ${showDate(iso)}"`) : `<span class="nomenus">${reason}</span>`;
    const meals = items.length ? slots.map(slot => weekCell(items, slot, iso, editable, compact)).join("") : empty;
    if (editable) {
      const dayLink = button(stamp, "pickDay", iso, "weekdate", `aria-label="Open ${showDate(iso)}"`);
      return `<div class="${cls} slot-row">${dayLink}${meals}</div>`;
    }
    const label = showDate(iso) + " · " + (items.map(x => (x.own ? "Personal " : "") + x.meal[2]).join(", ") || reason);
    return button(`<span class="weekdate">${stamp}</span>` + meals, "pickDay", iso, cls, `aria-label="${clean(label)}"`);
  }).join("");
  const mode = compact ? "handheld" : "personal-table" + (personalOnly ? " only" : "") + (slots.length === 3 ? " three" : "");
  const heads = slots.map(k => `<span>${icon(labels[k] || "Snack")}${labels[k] || "Snacks"}</span>`).join("");
  const legend = personalOnly ? `<small class="plan-key">${lockIcon} All other meals follow the team menu.</small>` : "";
  return `<div class="wtable ${mode}"><div class="weekrow whead"><span>Day</span>${heads}</div>${rows}</div>${legend}`;
}

export function bindPlanInteractions(handlers) {
  bindPlanControls(handlers, weekTable);
}

function preview(ctx) {
  const { plan, data, date, published, player, wide, view } = ctx;
  const draft = view === "previewPlan" && plan?.draft;
  const week = draft || plan?.live;
  const rows = mealRows(date, week, published);
  const body = wide ? `<h4 class="subhead">${weekName(date)}</h4>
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
      <div class="pack"><small>${labels[row.k]}</small>${row.own ? tag(lockIcon + " For you", "for-you") : tag("Team menu", "plain")}</div>
      <b>${clean(row.meal[2])}</b><small>${clean(row.meal[1])}</small>${mealInfo(row)}</div>
    ${editable ? button(row.own ? "Edit" : "Adapt", "meal", row.k, "ghost") : ""}</div>`).join("");
  return `${weekStrip(date)}<div class="between subhead"><h4>${showDate(date)}</h4>
    ${editable && rows.length < labels.length ? button(icon("add") + " Add meal", "newMeal", "", ctx.plan?.draft && active(week) ? "inline" : "primary inline") : ""}</div>${context(published)}
    ${week && !editable ? hint("Outside the plan dates. Edit dates to add a personal meal.") : ""}
    ${items || notice(week ? "No meals yet. Add a meal for this player." : "No meals posted for this day.")}${why(data, published)}`;
}

function linkNotice(player) {
  if (player.linked === false) return notice("No linked FS Player account. Published meals will be available when this player connects.", "warnbox");
  if (player.linked === null) return notice("Could not check the FS Player account link. Refresh before sharing.", "warnbox");
  return "";
}

function tool(content, action, label) {
  return button(content, action, "", "plan-icon inline", `aria-label="${label}" title="${label}"`);
}

function playerHeading(ctx) {
  const { plan, week, date, published, view } = ctx;
  const ready = plan?.draft && linkedWeeks(ctx).some(row => active(row.plan.draft) || row.plan.live);
  const canAdd = week && view !== "day" && within(date, planDates(ctx)) && mealRows(date, week, published).length < labels.length;
  const share = plan?.draft && ready ? button("Review &amp; share", "reviewShare", "", "primary") :
    week ? "" : button(icon("add") + " Create plan", "create", "", "primary inline");
  const add = canAdd ? button(icon("add") + " Add meal", "newMeal", "", share ? "inline" : "inline primary") : "";
  const status = plan?.ack && plan.live && !plan.draft ? tag(icon("ordered") + " Received", "shared") :
    tag(displayedStatus(plan), plan?.draft ? "wait" : plan?.live ? "shared" : "plain");
  const count = week?.reduce((n, day) => n + Object.keys(day).length, 0);
  const info = week ? count + (count === 1 ? " personal meal" : " personal meals") :
    "Personal plans are optional.";
  const range = planDates(ctx);
  const duration = weekDays(date);
  const dateText = range[0] === duration[0] && range[1] === duration[6] ? "Edit dates" : periodName(range);
  const dates = week ? button(icon("pending") + dateText, "planDates", "", "ghost plan-range",
    'aria-label="Edit plan dates" title="Edit plan dates"') : "";
  const chat = plan?.live || plan?.chat?.length ? tool(icon("chat"), "chat", "Conversation") : "";
  const scope = plan?.draft ? hint(plan.live ? "The previous plan stays in the app until shared." : "Only staff can see this draft.") : "";
  return `<div class="between player-heading"><div class="pack">${status}<small>${info}</small>${dates}</div>
    <div class="pack">${button(lockIcon + " Profile", "profile", "", "ghost")}${chat}
      ${tool(icon("eye"), "livePreview", "Published view")}
      ${plan?.draft ? button("Preview", "previewPlan", "", "ghost") : ""}${add}${share}</div></div>${scope}`;
}

function archivedWeeks({ player, date }) {
  return (player.archives || []).filter(row => row.weeks.includes(weekStart(date))).map(row =>
    notice(`<div class="between"><b>Archived · ${clean(row.archivedOn)}</b>
      ${button("Remove from player archive", "revokePlan", row.id, "ghost red")}</div>`)).join("");
}

function overview(ctx) {
  const { player, plan, week, view, data } = ctx;
  const mode = view === "day";
  const alerts = plan?.alerts || [];
  const latest = conversationSubject(plan);
  const request = requestLabel(plan);
  const filter = !mode && active(week) ? button(lockIcon + " Personal only", "planMeals", "personal", "inline personal-focus",
    pressed(ctx.planPersonalOnly)) : "";
  const previous = !active(week) && reuseOptions(ctx).find(item => item.available.length);
  const copy = previous ? button("Use previous week", "copyToDraft", previous.date, "ghost",
    `title="Copy ${previous.available.length} meals to draft without private notes"`) : "";
  return `${playerHeading(ctx)}${linkNotice(player)}${profileStrip(ctx)}${archivedWeeks(ctx)}
    ${request ? notice(`<div class="between"><div class="plan-question"><b>${request}${latest ? " · " + shortDate(latest.n) : ""}</b>
      ${latest ? `<small>${clean(latest.text)}</small>` : ""}</div>
      <div class="pack">${latest ? button("View meals", "pickDay", latest.n, "ghost") : ""}${button("Open conversation", "chat")}</div></div>`, "warnbox plan-alert") : ""}
    ${alerts.length ? notice(`<div class="between"><b>Club menu changed · ${alerts.map(shortDate).join(", ")}</b>${button("Review", "review", alerts[0])}</div>`, "warnbox plan-alert") : ""}
    <div class="between private-tools"><div class="pack">
      <div class="segment" role="group" aria-label="Plan view">
        ${button("Week", "close", "", "", pressed(!mode))}${button("Day", "day", "", "", pressed(mode))}
      </div>${filter}</div>
      <div class="pack">${copy}${button("Copy week", "reuse", "", "ghost")}</div></div>
    ${mode ? dayView(ctx) : `<div class="plan-table">${weekTable(ctx)}</div>`}
    ${week ? `<div class="between tail"><div class="pack">
      ${data.saved.length ? button("Use template", "create", "", "ghost") : ""}
      ${active(week) ? button("Save as template", "saveWeek", "", "ghost") : ""}</div>
      <div class="pack">${plan?.draft ? button("Discard draft", "discard", "", "ghost") : ""}
      ${plan?.live && player.linked === true ? button("Archive plan", "archivePlan", "", "ghost") : ""}
      ${plan?.live ? button("End plan", "end", "", "ghost red") : ""}</div></div>` : ""}`;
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
    const contents = reviewDifferences(ctx.data, date, plan);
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
    linkNotice(player) + notice(summary) + (sections || hint("No meal or date changes since the last share.")) +
    (warn ? notice("Check the updated club menu before sharing.", "warnbox") : reminder + resolutionChoices(group)),
    warn ? "Review menu" : "Share with " + name, warn ? "review" : "confirmShare", button("Player preview", "previewPlan"));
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
      "Remove from draft", "removeYes", "", "cancelPersonal");
  }
  if (view === "review") return reviewClub(ctx);
  if (view === "reviewShare") return reviewShare(ctx);
  if (view === "archivePlan" && ctx.plan?.live && player.linked === true) {
    const range = ctx.plan.range || [weekStart(date), weekDays(date)[6]];
    return form("Archive plan?", clean(player.name) + " · " + periodName(range),
      notice("The club menu will resume. This player can still see the shared meal names and times in Archive. Drafts and messages stay in place.") +
      hint("Weeks with shared meals · " + linkedWeeks(ctx, "live").length), "Archive plan", "archivePlanYes");
  }
  if (view === "revokePlan") {
    const batch = player.archives?.find(row => row.id === ctx.temp.archiveId);
    if (batch) return form("Remove from player archive?", sub,
      notice("Hide all weeks of the plan archived on " + clean(batch.archivedOn) + " from this player. Current meals and messages stay in place.") +
      hint("Weeks affected · " + batch.weeks.length), "Remove from player archive", "revokePlanYes");
  }
  if (view === "end" || view === "discard") return termination(ctx, view === "end");
  if (view === "saveWeek") return form("Save a weekly template", sub, input("Template name", "tplName", "", 45) +
    notice("Meal titles, times, locations, portions and alternatives will be copied. Private notes and messages are excluded. Check meals for identifying details before reuse."), "Save template", "storeWeek");
  return overview(ctx);
}

export function plansPage(ctx) {
  if (!ctx.player) return '<div class="pad"><h3>Player plans</h3>' + notice("No players are available for this team.") + "</div>";
  if (["livePreview", "previewPlan"].includes(ctx.view)) return preview(ctx);
  const open = ctx.planRosterOpen ?? (!ctx.view && !ctx.week);
  const heading = `${avatar(ctx.player)}<span>${clean(ctx.player.name)}</span>${icon("down")}`;
  const attributes = `aria-label="Choose player, ${clean(ctx.player.name)}" aria-expanded="${open}" aria-controls="n-plan-roster"`;
  return `<div class="fullplans"><div class="between topweek">
    ${button(heading, "toggleRoster", "", "plan-selector", attributes)}${weekNav(ctx)}</div>
    <div class="rostergrid">${rosterList(ctx, open)}<div class="pbody">${content(ctx)}</div></div></div>`;
}
