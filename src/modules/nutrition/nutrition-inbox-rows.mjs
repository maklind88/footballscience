import { shortDate, showDate, weekday } from "./nutrition-dates.mjs";
import { labels } from "./nutrition-state.mjs";
import { button, clean, icon, pressed } from "./nutrition-renderer.mjs";
import { inboxSummary, mealSubject, topicsFor } from "./nutrition-inbox-model.mjs";

export function avatar({ name, number }) {
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => part[0]).join("");
  return `<span class="ni-avatar" aria-hidden="true">${clean(initials || number)}</span>`;
}

function status({ requests, questions }, declined) {
  if (!requests && !questions) {
    return `<span class="ni-status complete">${icon("done")}${declined ? "Declined" : "Resolved"}</span>`;
  }
  if (requests && questions) return `<span class="ni-status change">${icon("chat")}${requests + questions} open</span>`;
  if (requests) return `<span class="ni-status change">${icon("swap")}${requests} ${requests === 1 ? "request" : "requests"}</span>`;
  return `<span class="ni-status question">${icon("reply")}${questions > 1 ? questions + " questions" : "Needs reply"}</span>`;
}

function topicButton(topic, date, years) {
  const { item, waiting } = topic;
  const { slot } = mealSubject(item);
  const name = shortDate(item.n) + (years ? ", " + item.n.slice(0, 4) : "");
  const meal = slot < 0 ? "" : " · " + labels[slot];
  const label = (waiting ? "" : icon("ordered")) + name + meal;
  return button(label, "threadDate", item.n, "", pressed(date === item.n) +
    ` aria-label="${showDate(item.n)}, ${item.n.slice(0, 4)}${meal} · ${waiting ? "Open" : "Closed"}"`);
}

export function datesBar(topics, date) {
  if (topics.length === 1) return "";
  const years = topics.some(day => day.date.slice(0, 4) !== date.slice(0, 4));
  const primary = topics.slice(0, 3);
  const rest = topics.slice(3);
  if (rest.length && rest.some(t => t.date === date)) {
    const i = rest.findIndex(t => t.date === date);
    rest[i] = primary.splice(-1, 1, rest[i])[0];
  }
  primary.sort((a, b) => a.date.localeCompare(b.date));
  const render = t => topicButton(t, date, years);
  return `<div class="ni-topics" role="group" aria-label="Conversation dates">
    <div class="segment">${primary.map(render).join("")}</div>
    ${rest.length ? `<details><summary>More dates (${rest.length})</summary><div class="segment">${rest.map(render).join("")}</div></details>` : ""}
  </div>`;
}

function playerRow(ctx, group, detail) {
  const { player, subject, weeks, requests, questions } = group;
  const expanded = ctx.view === "chat" && ctx.player?.id === player.id;
  const topics = expanded || (!requests && !questions)
    ? topicsFor(weeks).filter(topic => !ctx.outstandingOnly || topic.waiting) : [];
  const active = expanded && topics.find(t => t.date === ctx.date);
  const item = active?.item || subject;
  const latest = topics.find(t => t.date === item.n);
  const { slot, title } = mealSubject(item.type === "Reply" && latest ? latest.item : item);
  const { text } = mealSubject(item);
  const kind = item.type === "Adjustment" ? "Meal change" : item.type === "Question" ? "Question" : "Conversation";
  const name = title || labels[slot] || kind;
  const short = shortDate(item.n) + (item.n.slice(0, 4) === ctx.today.slice(0, 4) ? "" : ", " + item.n.slice(0, 4));
  const closed = !questions && !requests;
  const snippet = (item.type === "Reply" ? "Staff · " : "") + text;
  const badge = closed && latest?.item.type !== "Adjustment"
    ? `<span class="ni-status complete">${icon("done")}Answered</span>` : status(group, latest?.declined);
  const namesake = player.number && ctx.roster.some(other => other.id !== player.id && other.name === player.name);
  const nameLabel = clean(player.name) + (namesake ? " · #" + clean(player.number) : "");
  const label = `<span class="ni-person">${avatar(player)}<strong>${nameLabel}</strong></span>
    <span class="ni-summary"><b>${clean(name)}<span class="ni-short-date"> · ${short}</span></b>
    <span class="ni-snippet">${clean(snippet)}</span></span>
    <span class="ni-date">${weekday(item.n)}, ${short}</span>${badge}${icon("down")}`;
  return `<li class="ni-row${closed ? " ni-complete" : ""}${active ? " ni-open" : ""}">
    ${button(label, "thread", player.id, "n-thread ni-grid", `aria-expanded="${!!active}"${active ? ' aria-controls="ni-expanded"' : ""}`)}
    ${active ? detail(ctx, topics, active) : ""}</li>`;
}

export function inboxRows(ctx, groups, detail) {
  if (!groups.length) return `<div class="ni-blank">${icon("chat")}<h3>No private messages yet.</h3>
    <small>Player questions and change requests from all weeks will appear here.</small></div>`;
  const { count, label } = inboxSummary(groups);
  const only = ctx.outstandingOnly;
  const visible = only ? groups.filter(group => group.requests || group.questions) : groups;
  const filter = count
    ? button(`(${label})${icon(only ? "close" : "pending")}`, "toggleOutstanding", "", "ni-outstanding",
      pressed(only) + ` title="${only ? "Show all conversations" : "Show only outstanding requests"}"`)
    : `<small class="ni-clear">(${label})</small>`;
  return `<section class="ni-panel ni-inbox ni-list" aria-label="${only ? "Outstanding requests" : "All conversations"}">
    <div class="between ni-heading">
      <div class="pack ni-title"><h3>Conversations</h3>${filter}</div>
      <small class="pack">${icon("calendar")}All weeks</small>
    </div>
    ${visible.length ? `<div class="ni-grid ni-columns" aria-hidden="true"><span>Player</span><span>Conversation</span><span>Meal date</span><span>Status</span></div>
      <ul>${visible.map(group => playerRow(ctx, group, detail)).join("")}</ul>`
    : `<div class="ni-filter-empty">${button("Show all conversations", "toggleOutstanding", "", "ghost")}</div>`}
  </section>`;
}
