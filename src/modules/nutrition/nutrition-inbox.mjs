import { wasDeclined } from "./nutrition-conversation-state.mjs";
import { showDate, weekName, shortDate, weekDays, weekday, dateNumber } from "./nutrition-dates.mjs";
import { labels, mealRows, openRequests, unansweredQuestions } from "./nutrition-state.mjs";
import { button, clean, icon, lockIcon, pen, pressed, tag } from "./nutrition-renderer.mjs";
import { mealArt } from "./nutrition-meal-art.mjs";
import { planDates, within } from "./nutrition-personal.mjs";
import { inboxPlayers, inInbox, isConversation, mealSubject, topicsFor } from "./nutrition-inbox-model.mjs";
import { avatar, datesBar, inboxRows } from "./nutrition-inbox-rows.mjs";

export { conversations } from "./nutrition-inbox-model.mjs";

const collapsed = () => ({
  tab: "plans", fromInbox: true, replyTarget: null, declining: false, view: "inbox", inboxOrder: null,
});

export function inboxAction(ctx, action, key) {
  if (action === "tab" && inInbox(ctx) && ctx.inboxReturn && ["calendar", "plans"].includes(key)) {
    const { date, id } = ctx.inboxReturn;
    const player = ctx.roster.find(p => p.id === id) || ctx.roster[0];
    return { tab: key, date, player };
  }
  if (action === "inbox") return { ...collapsed(), outstandingOnly: false };
  if (action === "toggleOutstanding" && inInbox(ctx)) {
    return { view: ctx.view, outstandingOnly: !ctx.outstandingOnly };
  }
  if (action === "thread" || action === "threadDate") {
    if (!inInbox(ctx)) return;
    const id = action === "thread" ? key : ctx.player?.id;
    if (action === "thread" && ctx.view === "chat" && id === ctx.player?.id) return collapsed();
    const rows = inboxPlayers(ctx);
    const row = rows.find(item => item.player.id === id);
    if (!row) return collapsed();
    const date = action === "thread" ? row.subject.n : key;
    const topic = topicsFor(row.weeks).find(t => t.date === date);
    if (!topic) return;
    return { tab: "plans", view: "chat", player: row.player, date, fromInbox: true,
      replyTarget: topic.waiting ? topic.item.index : null, inboxOrder: rows.map(g => g.player.id) };
  }
  if (ctx.view === "reviewShare" && ctx.reviewInbox && action === "close") {
    return { view: "chat", fromInbox: true, reviewInbox: false };
  }
  if (!isConversation(ctx)) return;
  if (action === "reviewShare" && inInbox(ctx)) return { view: "reviewShare", reviewInbox: true };
  if (action === "answer" || action === "decline") {
    const index = Number(key);
    const item = ctx.plan?.chat?.[index];
    if (!item || item.type === "Reply") return;
    return { date: item.n, replyTarget: index, declining: action === "decline", view: ctx.view };
  }
  if (action === "cancelDecline") return { view: ctx.view, declining: false };
  if (action === "viewPlan") return { tab: "plans", view: "day", fromInbox: false };
  if (action === "chatDate" && weekDays(ctx.date).includes(key)) return { view: ctx.view, date: key, replyTarget: null, declining: false };
}

function dayMeals(ctx, slot) {
  const rows = mealRows(ctx.date, ctx.plan?.live, ctx.published);
  const editable = !!ctx.week && within(ctx.date, planDates(ctx));
  const action = editable ? "openPersonal" : "pickDay";
  const compact = rows.length > 1 && rows.some(row => row.k === slot);
  const body = rows.map(({ k, meal, own }) => {
    const [time, place, title] = meal;
    const contents = `${mealArt(k)}<span><small><time>${clean(time)}</time> ${labels[k]}</small>
      <b>${clean(title)}</b><small class="ni-place">${clean(place)}${own ? tag(lockIcon + " For you", "info") : ""}</small></span>`;
    const label = (editable ? "Edit " : "View ") + labels[k] + ", " + title;
    return button(contents + (editable ? pen : icon("right")), action,
      editable ? ctx.date + "/" + k : ctx.date, "ni-meal" + (slot === k ? " ni-match" : ""), `aria-label="${clean(label)}"`);
  }).join("");
  return `<section class="ni-menu"><div class="between"><h4 class="pack">${icon("phone")}Meals in player app</h4>
    <small>${showDate(ctx.date)}</small></div>
    ${ctx.plan?.draft ? `<div class="between ni-draft"><small>Draft changes are private until shared.</small>${button("Review &amp; share", "reviewShare", "", "inline")}</div>` : ""}
    <div class="ni-meals${compact ? " ni-compact" : ""}">${body || "<small>No meals published for this day.</small>"}</div>
    ${compact ? button("Show all meals (" + rows.length + ")", "showMeals", rows.length, "ghost ni-toggle", 'aria-expanded="false"') : ""}
  </section>`;
}

function requestActions(ctx, item, index, pending, single) {
  const { n, type } = item;
  const change = type === "Adjustment";
  const { slot, title, time, text } = mealSubject(item);
  const row = slot >= 0 && mealRows(n, ctx.plan.live, ctx.data.p[n]).find(meal => meal.k === slot);
  const editable = row && !!ctx.week && within(n, planDates(ctx));
  const updated = row && title === row.meal[2] && time !== row.meal[0];
  const matched = updated && text.match(/\b\d\d:\d\d\b/g)?.includes(row.meal[0]);
  // Only describe what is published. No free-text reply ever changes a meal
  // or resolves a request automatically.
  const showTime = row && pending && (!inInbox(ctx) || updated);
  const current = !showTime ? "" : matched
    ? `<small class="ni-current">${icon("done")}Already in app · ${clean(row.meal[0])}</small>`
    : `<small class="ni-reference">In app · ${clean(row.meal[0])} · ${clean(row.meal[2])}</small>`;
  const actions = [
    pending && !single && button("Reply", "answer", index, "ghost",
      inInbox(ctx) ? pressed(!ctx.declining && index === ctx.replyTarget) : ""),
    pending && change && editable && !(single && matched) && button("Change meal", "openPersonal", n + "/" + slot, single ? "inline" : "ghost"),
    pending && change && button("Decline", "decline", index, "ghost"),
    change && button(pending ? "Mark resolved" : "Reopen", pending ? "resolveRequest" : "reopenRequest", index, single && matched ? "inline" : "ghost"),
  ].filter(Boolean).join("");
  if (!actions && !current) return "";
  return `<div class="pack ni-actions">${current}${actions}</div>`;
}

function message(ctx, item, index, open, single) {
  const { type, text, n } = item;
  const own = type === "Reply", change = type === "Adjustment";
  const pending = open.has(index);
  const label = change ? (pending ? "Change requested" : wasDeclined(ctx.plan, index) ? "Declined" : "Resolved")
    : own ? "Nutrition staff" : pending ? "Needs reply" : "Answered";
  const date = n === ctx.date ? shortDate(n) : button("View " + shortDate(n), "chatDate", n, "ghost");
  const parent = own && ctx.plan.chat[item.replyTo];
  const { title, text: body } = mealSubject(item);
  const linked = inInbox(ctx) && title && body !== text;
  return `<div class="bubble${own ? " ownmsg" : pending && change ? " adjustment" : ""}">
    <div class="between"><span class="pack"><b>${label}</b>${date}</span></div>
    ${parent && (!inInbox(ctx) || open.size > 1) ? `<small class="ni-reference">${clean(parent.text)}</small>` : ""}
    ${linked ? `<small class="ni-context">${clean(text.split("\n")[0])}</small>` : ""}
    <div class="ni-text">${linked ? clean(body) : clean(text)}</div>
    ${own || (pending && single) ? "" : requestActions(ctx, item, index, pending, false)}</div>`;
}

function history(ctx, pending) {
  const chat = ctx.plan.chat || [];
  const open = new Set(pending.map(item => item.index));
  const selected = chat.map((item, index) => ({ item, index })).filter(({ item, index }) =>
    !inInbox(ctx) || (item.n === ctx.date && (!ctx.outstandingOnly || open.has(index))));
  const single = inInbox(ctx) && pending.length === 1;
  const earlier = [], recent = [];
  selected.forEach(({ item, index }, i) => {
    const target = !open.has(index) && i < selected.length - 3 ? earlier : recent;
    target.push(message(ctx, item, index, open, single));
  });
  return `${earlier.length ? `<details class="ni-older"><summary>Earlier messages (${earlier.length})</summary>${earlier.join("")}</details>` : ""}
    ${recent.join("") || "<small>No messages this week.</small>"}`;
}

function composer(ctx, target) {
  const name = clean(ctx.player.name);
  const reply = !!ctx.plan.chat?.length;
  const decline = ctx.declining && target?.index === ctx.replyTarget && target?.type === "Adjustment" && !ctx.plan.resolved?.includes(target.index);
  return `<form class="editor ni-compose" data-submit="send" autocomplete="off">
    <input name="answerTo" type="hidden" value="${target?.index ?? ""}">
    ${target && (decline || !inInbox(ctx)) ? `<div class="between ni-reply-target"><small>${decline ? "Declining" : "Replying to"} · ${clean(target.text)}</small>
      ${decline ? button("Cancel", "cancelDecline", "", "ghost") + '<input type="hidden" name="decline" value="yes">' : ""}</div>` : ""}
    <textarea name="msg" rows="2" maxlength="320" required aria-label="Private message to ${name} · ${shortDate(ctx.date)}"
      placeholder="${reply ? "Reply" : "Write"} to ${name}…"></textarea>
    <div role="alert" class="error"></div>
    <div class="between"><small class="pack">${lockIcon} Private to ${name} · ${shortDate(ctx.date)}</small>
      <button type="submit" class="primary inline" disabled>${icon("share")} ${decline ? "Decline &amp; send" : reply ? "Send reply" : "Send message"}</button></div>
  </form>`;
}

function dayNav(ctx) {
  const dates = new Set((ctx.plan.chat || []).map(item => item.n));
  return `<div class="ni-days">${weekDays(ctx.date).map(iso => button(
    `${weekday(iso)} <b>${dateNumber(iso)}</b>${dates.has(iso) ? icon("chat") : ""}`,
    "chatDate", iso, "", pressed(iso === ctx.date) + ` aria-label="${showDate(iso)}"`
  )).join("")}</div>`;
}

function detail(ctx, topics, active) {
  const { plan, date, player } = ctx;
  if (!player || !plan || (!plan.chat?.length && !plan.live)) {
    return '<div class="ni-blank">Select a conversation to see the player’s meals.</div>';
  }
  const inbox = !!topics;
  const pending = [...unansweredQuestions(plan), ...openRequests(plan)].filter(item => !inbox || item.n === date);
  const forDay = pending.filter(item => item.n === date);
  const target = forDay.find(m => m.index === ctx.replyTarget) || forDay[0];
  const slot = active ? mealSubject(target || active.item).slot : -1;
  const decision = inbox && target && forDay.length === 1 && !ctx.declining
    ? requestActions(ctx, target, target.index, true, true) : "";
  const title = inbox ? `<div class="between ni-toolbar">
    <h4>Conversation</h4>${datesBar(topics, date)}${button("View plan", "viewPlan", "", "ghost")}</div>` :
    `<div class="between ni-who"><div class="pack">${avatar(player)}<div>
       <h3>${clean(player.name)}</h3><small>Private conversation · ${weekName(date)}</small></div></div>
       ${button("Back to plan", "viewPlan", "", "inline")}</div>${dayNav(ctx)}`;
  return `<section class="ni-detail"${inbox ? ' id="ni-expanded" aria-label="Conversation with ' + clean(player.name) + '"' : ""}>
    ${inbox ? "" : title}<div class="ni-work">${inbox ? title : ""}${dayMeals(ctx, slot)}
      <div class="ni-dialog"><div class="ni-history">${history({ ...ctx, replyTarget: target?.index }, pending)}</div>${decision}${composer(ctx, target)}</div>
    </div></section>`;
}

export function inboxPage(ctx) {
  return inInbox(ctx) ? inboxRows(ctx, ctx.inboxRows || inboxPlayers(ctx), detail)
    : `<div class="ni-panel ni-inline">${detail(ctx)}</div>`;
}

// Drafts never enter the document, notifications, or another player's thread.
export function bindReplies({ on, ui, query, signal }) {
  const drafts = new Map();
  const key = () => ui.player && ui.player.id + "/" + ui.date + "/" + (query(".ni-compose [name=answerTo]")?.value || "day") + (ui.declining ? "/decline" : "");
  const input = () => query(".ni-compose textarea");
  const update = field => { field.form.querySelector("button[type=submit]").disabled = !field.value.trim(); };
  on("input", ({ target }) => {
    if (target !== input()) return;
    update(target);
    if (target.value) drafts.set(key(), target.value);
    else drafts.delete(key());
  });
  on("click", event => {
    const toggle = event.target.closest(".ni-toggle");
    if (!toggle) return;
    const all = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(all));
    toggle.textContent = all ? "Show related meal only" : "Show all meals (" + toggle.dataset.key + ")";
    query(".ni-meals")?.classList.toggle("ni-compact", !all);
  });
  signal.addEventListener("abort", () => drafts.clear(), { once: true });
  return {
    sent() { drafts.delete(key()); },
    restore() {
      const field = input();
      if (!field) return;
      field.value = drafts.get(key()) || "";
      update(field);
    },
  };
}
