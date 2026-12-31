import { wasDeclined } from "./nutrition-conversation-state.mjs";
import { requestSlot } from "./nutrition-request-review.mjs";
import { showDate, weekName, shortDate, weekDays, weekday, dateNumber } from "./nutrition-dates.mjs";
import { labels, mealRows, openRequests, planKey, unansweredQuestions } from "./nutrition-state.mjs";
import { button, clean, icon, lockIcon, pen, pressed, tag } from "./nutrition-renderer.mjs";
import { mealArt } from "./nutrition-meal-art.mjs";
import { planDates, within } from "./nutrition-personal.mjs";

// A conversation belongs to one player and one week. Its pending notification
// can be read independently of each request's resolution.
export function conversations({ roster, data }) {
  const players = new Map(roster.map(p => [p.id, p]));
  return Object.entries(data.plans).flatMap(([key, plan]) => {
    const player = players.get(key.slice(0, -11));
    const latest = plan.chat?.at(-1);
    if (!player || !latest) return [];
    const open = openRequests(plan);
    const questions = unansweredQuestions(plan);
    const subject = questions[0] || open[0] || latest;
    return [{ player, key, latest, subject, open, questions, waiting: !!(open.length || questions.length) }];
  }).sort((a, b) => Number(b.waiting) - Number(a.waiting) || b.subject.n.localeCompare(a.subject.n));
}

export const inInbox = ctx => ctx.view === "inbox" || (ctx.view === "chat" && ctx.fromInbox);
export const isConversation = ctx => ctx.view === "chat" || ctx.view === "inbox";

export function inboxAction(ctx, action, key) {
  if (action === "tab" && inInbox(ctx) && ctx.inboxReturn && ["calendar", "plans"].includes(key)) {
    const { date, id } = ctx.inboxReturn;
    const player = ctx.roster.find(p => p.id === id) || ctx.roster[0];
    return { tab: key, date, player };
  }
  if (action === "inbox" || action === "thread") {
    const rows = conversations(ctx);
    const row = action === "inbox" ? rows[0] : rows.find(t => t.key === key);
    // Previewing the queue must never acknowledge a message.
    return { tab: "plans", fromInbox: true, replyTarget: null, declining: false, view: action === "thread" && row ? "chat" : "inbox",
      ...(row && { player: row.player, date: row.subject.n }) };
  }
  if (!isConversation(ctx)) return;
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

function avatar({ name, number }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("");
  return `<span class="ni-avatar" aria-hidden="true">${clean(number || initials)}</span>`;
}

function threadList(ctx, rows) {
  const selected = ctx.player && planKey(ctx.player.id, ctx.date);
  const players = new Map();
  for (const row of rows) {
    if (!players.has(row.player.id)) players.set(row.player.id, []);
    players.get(row.player.id).push(row);
  }
  const group = (title, groups) => {
    if (!groups.length) return "";
    const list = groups.map(weeks => {
      const { player, subject, key, latest } = weeks[0];
      const questions = weeks.reduce((s, t) => s + t.questions.length, 0);
      const changes = weeks.reduce((s, t) => s + t.open.length, 0);
      const work = [questions && (questions === 1 ? "Needs reply" : questions + " questions"),
        changes && (changes === 1 ? "Change requested" : changes + " open changes")].filter(Boolean).join(" · ");
      const state = work || (latest.type === "Reply" ? "Answered" : "Resolved");
      const label = `${avatar(player)}<span class="ni-summary">
        <span class="between"><b>${clean(player.name)}</b><small>${shortDate(subject.n)}</small></span>
        <span class="ni-snippet">${clean(subject.text)}</span><small class="${work ? "ni-attention" : ""}">${state}</small>
      </span>`;
      return button(label, "thread", key, "n-thread", pressed(selected === key)) +
        (weeks.length === 1 ? "" : `<div class="ni-weeks">${weeks.slice(1).map(row => button(
          weekName(row.subject.n) + (row.waiting ? " · Needs action" : ""), "thread", row.key, "ghost",
          pressed(selected === row.key) + ` aria-label="${clean(player.name)} · ${weekName(row.subject.n)} · ${clean(row.subject.text)}"`)).join("")}</div>`);
    }).join("");
    return `<h4 class="between">${title}<span>${groups.length}</span></h4>${list}`;
  };
  const groups = [...players.values()];
  return `<section class="ni-list" aria-label="All conversations">
    <div class="between"><h3>Conversations</h3><small>All weeks</small></div>
    ${group("Needs action", groups.filter(g => g[0].waiting)) || `<p class="pack ni-clear">${icon("done")} No outstanding requests</p>`}
    ${group("History", groups.filter(g => !g[0].waiting))}
  </section>`;
}

function dayMeals(ctx) {
  const rows = mealRows(ctx.date, ctx.plan?.live, ctx.published);
  const editable = !!ctx.week && within(ctx.date, planDates(ctx));
  const action = editable ? "openPersonal" : "pickDay";
  const body = rows.map(({ k, meal, own }) => {
    const [time, place, title] = meal;
    const contents = `${mealArt(k)}<span><small><time>${clean(time)}</time> ${labels[k]}</small>
      <b>${clean(title)}</b><small>${clean(place)}</small>${own ? tag(lockIcon + " For you", "info") : ""}</span>`;
    const label = (editable ? "Edit " : "View ") + labels[k] + ", " + title;
    return button(contents + (editable ? pen : icon("right")), action,
      editable ? ctx.date + "/" + k : ctx.date, "ni-meal", `aria-label="${clean(label)}"`);
  }).join("");
  return `<section class="ni-menu"><div class="between"><h4>Meals in the player app</h4>
    <small>${showDate(ctx.date)}</small></div>
    ${ctx.plan?.draft ? `<div class="between"><small>Draft changes are private until shared.</small>${button("Review &amp; share", "reviewShare", "", "inline")}</div>` : ""}
    <div class="ni-meals">${body || "<small>No meals published for this day.</small>"}</div>
  </section>`;
}

function message(ctx, item, index, open) {
  const { type, text, n } = item;
  const own = type === "Reply", change = type === "Adjustment";
  const pending = open.has(index);
  const label = change ? (pending ? "Change requested" : wasDeclined(ctx.plan, index) ? "Declined" : "Resolved")
    : own ? "Nutrition staff" : pending ? "Needs reply" : "Answered";
  const date = n === ctx.date ? shortDate(n) : button("View " + shortDate(n), "chatDate", n, "ghost");
  const parent = own && ctx.plan.chat[item.replyTo];
  const k = requestSlot(item);
  const row = k >= 0 && mealRows(n, ctx.plan.live, ctx.data.p[n]).find(row => row.k === k);
  const editable = row && !!ctx.week && within(n, planDates(ctx));
  const actions = [
    pending && button("Reply", "answer", index, "ghost"),
    pending && change && editable && button("Change meal", "openPersonal", n + "/" + k, "ghost"),
    pending && change && button("Decline", "decline", index, "ghost"),
    change && button(pending ? "Mark resolved" : "Reopen", pending ? "resolveRequest" : "reopenRequest", index, "ghost"),
  ].filter(Boolean).join("");
  return `<div class="bubble${own ? " ownmsg" : pending && change ? " adjustment" : ""}">
    <div class="between"><span class="pack"><b>${label}</b>${date}</span></div>
    ${parent ? `<small class="ni-reference">${clean(parent.text)}</small>` : ""}
    <div class="ni-text">${clean(text)}</div>
    ${pending && row ? `<small class="ni-current">In app · ${clean(row.meal[0])} · ${clean(row.meal[2])}</small>` : ""}
    ${actions ? `<div class="pack ni-actions">${actions}</div>` : ""}</div>`;
}

function history(ctx) {
  const chat = ctx.plan.chat || [];
  const open = new Set([...openRequests(ctx.plan), ...unansweredQuestions(ctx.plan)].map(item => item.index));
  const pinned = [], earlier = [], recent = [];
  chat.forEach((item, i) => {
    const target = open.has(i) && item.type === "Adjustment" ? pinned : !open.has(i) && i < chat.length - 3 ? earlier : recent;
    target.push(message(ctx, item, i, open));
  });
  return `${pinned.join("")}
    ${earlier.length ? `<details class="ni-older"><summary>Earlier messages (${earlier.length})</summary>${earlier.join("")}</details>` : ""}
    ${recent.join("") || (!pinned.length ? "<small>No messages this week.</small>" : "")}`;
}

function composer(ctx) {
  const name = clean(ctx.player.name);
  const reply = !!ctx.plan.chat?.length;
  const requested = ctx.plan.chat?.[ctx.replyTarget];
  const target = requested?.n === ctx.date && requested.type !== "Reply" ? { ...requested, index: ctx.replyTarget }
    : [...unansweredQuestions(ctx.plan), ...openRequests(ctx.plan)].find(m => m.n === ctx.date);
  const decline = ctx.declining && target?.type === "Adjustment" && !ctx.plan.resolved?.includes(target.index);
  return `<form class="editor ni-compose" data-submit="send" autocomplete="off">
    <input name="answerTo" type="hidden" value="${target?.index ?? ""}">
    ${target ? `<div class="between ni-reply-target"><small>${decline ? "Declining" : "Replying to"} · ${clean(target.text)}</small>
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

function detail(ctx, inbox) {
  const { plan, date, player } = ctx;
  if (!player || !plan || (!plan.chat?.length && !plan.live)) {
    return '<div class="ni-blank">Select a conversation to see the player’s meals.</div>';
  }
  const title = `<div class="between ni-who"><div class="pack">${avatar(player)}<div>
       <h3>${clean(player.name)}</h3><small>Private conversation · ${weekName(date)}</small></div></div>
       ${button(inbox ? "View plan" : "Back to plan", "viewPlan", "", "inline")}</div>`;
  const menu = dayMeals(ctx);
  return `<section class="ni-detail">${title}${inbox ? "" : dayNav(ctx)}
    <div class="ni-work">${menu}
      <div class="ni-dialog"><div class="ni-history">${history(ctx)}</div>${composer(ctx)}</div>
    </div></section>`;
}

export function inboxPage(ctx) {
  if (!inInbox(ctx)) return `<div class="ni-panel ni-inline">${detail(ctx, false)}</div>`;
  const rows = conversations(ctx);
  if (!rows.length) return `<div class="ni-blank">${icon("chat")}<h3>No private messages yet.</h3>
    <small>Player questions and change requests from all weeks will appear here.</small></div>`;
  const selected = ctx.player && rows.some(t => t.key === planKey(ctx.player.id, ctx.date));
  const show = selected && ctx.view === "chat";
  return `<div class="ni-panel ni-inbox ${show ? "ni-reading" : ""}">${threadList(ctx, rows)}
    <div class="ni-main">${button(icon("left") + " All conversations", "inbox", "", "ghost ni-back")}
    ${selected ? detail(ctx, true) : '<div class="ni-blank">Choose a conversation</div>'}</div></div>`;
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
