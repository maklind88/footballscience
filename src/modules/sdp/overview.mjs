import { dayCard } from "./day-card.mjs";
import { icon } from "./day-identity.mjs";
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

function personChoice({ staff, role, nextBooked }, actorId, today) {
  const title = [role, staff.id === actorId ? "You" : ""].filter(v => v && !/^\s*[-–—]+\s*$/.test(v)).join(" · ");
  const booking = nextBooked?.date === today ? nextBooked : null;
  // Keep each person's initials the same colour when the search changes their position.
  const tone = [...staff.name].reduce((sum, letter) => sum + letter.codePointAt(0), 0) % 5;
  return `<div class="sd-choice" data-tone="${tone}">
    <button type="button" class="sd-start-now" data-action="conversation" data-person="${e(staff.id)}"
      data-ref="${e(booking?.id || "new")}" aria-label="Start conversation with ${e(staff.name)}">
      ${avatar(staff)}<span class="sd-choice-name"><strong>${e(staff.name)}</strong>${title ? `<small>${e(title)}</small>` : ""}</span>
      <span class="sd-go">Start${booking ? `<time>${e(booking.time)}</time>` : ""}</span>
    </button>
    <button type="button" class="sd-person" data-action="person" data-ref="${e(staff.id)}"
      aria-label="Open profile for ${e(staff.name)}" title="View profile">
      ${icon("profile")}<span class="sd-paused-person">${e(staff.name)}</span>
    </button>
  </div>`;
}

function peopleList({ managed, actorId, today }, filters, firstDate = "") {
  const search = `<div class="sd-person-search">${icon("search")}
    <input data-filter type="search" name="search" value="${e(filters.search)}" autocomplete="off"
      aria-label="Find staff" placeholder="Find by name or role…"></div>`;
  let results = "";
  if (firstDate || filters.search?.trim()) {
    const match = r => matches(filters, r.staff.name, r.role);
    const people = managed.filter(r => r.staff.id !== actorId && match(r));
    const own = managed.find(r => r.staff.id === actorId);
    if (own && match(own)) people.push(own);
    results = `<div class="sd-roster">${people.map(r => personChoice(r, actorId, today)).join("") ||
      empty("No staff match your search.")}</div>`;
  }
  if (!firstDate) return `<section class="sd-people sd-compact" aria-label="Find a staff member">${search}${results}</section>`;
  return `<section class="sd-people sd-welcome sd-sheet" aria-label="Find a staff member">
    <div class="sd-day sd-intro">
      <time datetime="${today}">${e(firstDate)}</time>
      <h2>Who would you like to talk to first?</h2>
      <div class="sd-intro-tools">${search}
        <button type="button" data-action="meeting">${icon("calendar")}Schedule meeting</button>
      </div>
    </div>
    ${results}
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
  const next = now.length && booked(now[0]) && managed.find(r => r.staff.id === now[0].staff.id)?.nextBooked;
  const active = chosenItem(now, filters.dayKey) ||
    (next && now.find(item => booked(item) && item.staff.id === now[0].staff.id && item.ref === next.id)) || now[0];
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
  if (first) return { first: period };
  const clear = !active && !group;
  const waiting = items.initial.filter(item => item.kind === "meeting" && item.staff.id !== model.actorId).length;
  const firstConversations = waiting ? button("firstConversations",
    waiting + " waiting for a first conversation", "", "quiet") : "";
  const expanded = !active || !!filters.dayOpen || !!group;
  const list = `<section class="sd-day">
    <div class="sd-line sd-day-heading">
      <div><h2>Today ${active ? `<span>${now.length}</span>` : ""}</h2><time datetime="${today}">${period}</time></div>
      ${active && !group ? `<button type="button" class="quiet" data-action="toggleDay" aria-controls="sd-items"
        aria-expanded="${expanded}">Today (${now.length}) ${icon("down")}</button>` : ""}
    </div>
    <div id="sd-items" data-expanded="${expanded}">
      ${agendaFilter(group)}
      ${clear ? `<h3 class="sd-clear">${icon("tick")}Nothing due today</h3>` : ""}
      ${firstConversations}
      ${group && !content && !firstConversations ? empty("Nothing matches this filter.") : content}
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
  if (first) return `<div class="sd-start-day">${peopleList(model, filters, first)}${feedback}</div>`;
  return `<div class="sd-dashboard ${selection ? "" : "sd-no-selection"}">
    <aside class="sd-stack sd-side">
      ${list}
      <div class="sd-stack sd-support">
        ${peopleList(model, filters)}
        ${schedule}
        ${!group ? watchPanel(model) : ""}
        ${feedback}
      </div>
    </aside>
    ${selection ? `<div id="sd-selection" tabindex="-1">${selection}</div>` : ""}
  </div>`;
}
