import { dayCard } from "./day-card.mjs";
import { icon, welcomeBanner } from "./day-identity.mjs";
import { watchPanel } from "./observation-plan.mjs";
import { avatar, button, displayDate, e, empty, header, matches, options } from "./ui.mjs";

export function groupAttention(model, filterBy = "") {
  const { today, horizon, attention } = model;
  const result = { today: [], week: [], later: [], plans: [], initial: [] };
  for (const item of attention) {
    if (filterBy === "mine" && !item.mine) continue;
    if (filterBy === "due" && (!item.date || item.date > today)) continue;
    if (filterBy && !["mine", "due", item.kind].includes(filterBy)) continue;
    if (item.kind === "plan") result.plans.push(item);
    else if (!item.date) result.initial.push(item);
    else if (item.date <= today) result.today.push(item);
    else if (item.date <= horizon) result.week.push(item);
    else result.later.push(item);
  }
  return result;
}

function row(item) {
  const { staff, date, ref, action, label, mine } = item;
  return `<button type="button" class="sd-row" data-action="${action}" data-ref="${e(ref)}" data-person="${e(staff.id)}">
    ${avatar(staff)}<span><strong>${e(staff.name)}</strong><span>${mine ? "My commitment · " : ""}${e(label)}</span></span>
    <small>${displayDate(date)} ›</small></button>`;
}

const dayKey = item => JSON.stringify([item.staff.id, item.kind, item.ref]);

// The first appointment is a preview until a leader explicitly chooses a row.
const chosenItem = (today, key) => key && today.find(item => dayKey(item) === key);

export function selectedDayPerson(model, filters) {
  if (!filters.dayKey) return "";
  const { today } = groupAttention(model, filters.attention);
  return chosenItem(today, filters.dayKey)?.staff.id || "";
}

function dayRow(item, selected) {
  const { staff, overdue, mine, time } = item;
  const label = time && !overdue ? "Conversation" : item.label;
  return `<button type="button" class="sd-row" data-action="selectDay" data-ref="${e(dayKey(item))}"
    aria-pressed="${item === selected}" aria-controls="sd-selection">
    ${avatar(staff)}<span><strong>${e(staff.name)}</strong>
      <span>${overdue ? '<b>Overdue</b> · ' : ""}${mine ? "My commitment · " : ""}${e(label)}</span></span>
    ${time && !overdue ? `<time>${e(time)}</time>` : icon("next")}</button>`;
}

function agendaFilter(group) {
  const choices = [["", group ? "All" : "Filter"], ["due", "Due now"], ["mine", "My commitments"],
    ["meeting", "Meetings"], ["review", "Reviews"], ["retention", "Observe again"], ["experiment", "Experiments"],
    ["commitment", "Commitments"]];
  return `<select class="sd-agenda-filter" aria-label="Filter agenda" name="attention" data-filter>
    ${options(choices, group)}</select>`;
}

function peopleList({ managed, actorId, today }, filters, compact = false) {
  const search = `<input data-filter type="search" name="search" value="${e(filters.search)}" autocomplete="off"
    aria-label="Find staff" placeholder="Find by name or role…">`;
  const match = r => matches(filters, r.staff.name, r.role);
  const people = managed.filter(r => r.staff.id !== actorId && match(r));
  const own = managed.find(r => r.staff.id === actorId);
  if (own && match(own)) people.push(own);
  const person = ({ staff, role, scheduled }) => {
    const booking = scheduled.find(m => m.date === today);
    return `<div class="sd-choice">
      <button type="button" class="sd-person" data-action="person" data-ref="${e(staff.id)}"
        aria-label="Open profile for ${e(staff.name)}" title="View profile">
        ${avatar(staff)}<span><strong>${e(staff.name)}</strong><small>${e([role, staff.id === actorId ? "You" : ""].filter(Boolean).join(" · "))}</small></span>
      </button>
      <button type="button" class="quiet sd-start-now" data-action="conversation" data-person="${e(staff.id)}"
        data-ref="${e(booking?.id || "new")}" aria-label="Start conversation with ${e(staff.name)}">
        Start${booking ? " · " + e(booking.time) : ""}${icon("arrow")}</button>
    </div>`;
  };
  let results = "";
  if (!compact || filters.search?.trim()) {
    results = people.slice(0, 4).map(person).join("") || empty("No staff match your search.");
    if (people.length > 4) results += `<details><summary>Show ${people.length - 4} more</summary>
      ${people.slice(4).map(person).join("")}</details>`;
  }
  return `<section class="sd-people ${compact ? "sd-compact" : "sd-sheet sd-welcome"}" aria-label="Find a staff member">
    ${compact ? "" : welcomeBanner()}
    <div class="${compact ? "sd-lookup" : "sd-day-body"}">${search}${results}</div>
  </section>`;
}

function agenda(model, items, filters) {
  const { today, managed } = model;
  const group = filters.attention;
  const booked = item => item.kind === "meeting" && item.date === today && Boolean(item.ref);
  const now = [...items.today].sort((a,b) => {
    if (booked(a) && booked(b)) return (a.time || "").localeCompare(b.time || "");
    return Number(booked(b)) - Number(booked(a));
  });
  const active = chosenItem(now, filters.dayKey) || now[0];
  const period = new Date(today + "T12:00:00").toLocaleDateString("en-GB", {
    weekday: "long", month: "long", day: "numeric",
  });
  const later = (label, entries) => entries.length ?
    `<details ${group ? "open" : ""}><summary>${label} · ${entries.length}</summary>${entries.map(row).join("")}</details>` : "";
  const choices = now.map(item => dayRow(item, active));
  const content = choices.slice(0, 3).join("") +
    (now.length > 3 ? `<details ${now.indexOf(active) >= 3 ? "open" : ""}>
      <summary>Show ${now.length - 3} more</summary>${choices.slice(3).join("")}</details>` : "") +
    later("Next 7 days", items.week) + later("Later", items.later);
  const first = !group && !active && managed.every(r => !r.last && !r.scheduled.length && !r.areas.length && !r.plan.commitments.length);
  const schedule = button("meeting", "Schedule meeting", "", "quiet");
  if (first) return { first: true, list: `<section class="sd-day sd-line">
    <time datetime="${today}">${period}</time>${schedule}</section>` };
  const clear = !active && !group;
  const expanded = !active || !!filters.dayOpen || !!group;
  const list = `<section class="sd-day">
    <div class="sd-line sd-day-heading">
      <div><h2>Today ${active ? `<span>${now.length}</span>` : ""}</h2><time datetime="${today}">${period}</time></div>
      ${active && !group ? `<button type="button" class="quiet" data-action="toggleDay" aria-controls="sd-items"
        aria-expanded="${expanded}">Today (${now.length}) ${icon("down")}</button>` : ""}
    </div>
    <div id="sd-items" data-expanded="${expanded}">
      ${agendaFilter(group)}
      ${clear ? `<h3 class="sd-clear">${icon("tick")}You're all caught up</h3>` : ""}
      ${group && !content ? empty("Nothing matches this filter.") : content}
    </div>
  </section>`;
  return { list, selection: active ? dayCard(model, active) : "", schedule };
}

export function overview(model, filters) {
  const { managed, rows } = model;
  const own = rows.find(r => !r.staff.canManage);
  const feedback = own ? `<section class="sd-panel">${header("My shared feedback", button("person", "My profile", own.staff.id))}
    <p>${e(own.plan.sharedFeedback || "Your manager has not shared feedback yet.")}</p></section>` : "";
  if (!managed.length) return feedback || empty("No active staff memberships were found.");
  const group = filters.attention || "";
  const items = groupAttention(model, group);
  const { first, list, selection, schedule } = agenda(model, items, filters);
  if (first) return `<div class="sd-start-day">${list}${peopleList(model, filters)}${feedback}</div>`;
  return `<div class="sd-dashboard ${selection ? "" : "sd-no-selection"}">
    <aside class="sd-stack sd-side">
      ${list}
      <div class="sd-stack sd-support">
        ${peopleList(model, filters, true)}
        ${schedule}
        ${!group ? watchPanel(model) : ""}
        ${feedback}
      </div>
    </aside>
    ${selection ? `<div id="sd-selection" tabindex="-1">${selection}</div>` : ""}
  </div>`;
}
