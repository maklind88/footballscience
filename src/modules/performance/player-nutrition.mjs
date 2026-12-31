// The same player-only surface can be mounted in either authenticated shell.
// All meal details and messages come from the server's published player projection.
import {
  changeLabel, clubTime, clubToday, formatDay, homeMeals, mealPrefix, messagesFor, monday, nutritionStatus,
  pendingMessage, planRange, playerResponse, publishedWeek, questionDays, replyContext, shift, weekRange,
} from "./player-nutrition-model.mjs";

function node(tag, className, ...contents) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...contents.filter(part => part !== undefined && part !== null && part !== false));
  return element;
}

function button(label, onClick, cls = "", pressed) {
  const control = node("button", cls, label);
  control.type = "button";
  if (pressed !== undefined) control.setAttribute("aria-pressed", String(pressed));
  control.addEventListener("click", onClick);
  return control;
}

const icons = {
  plate: "M1.5 4v5a1.5 1.5 0 0 0 3 0V4 M3 4v16 M22 20V4q-2 2-2 9h2 M6.5 12a6 6 0 1 0 12 0a6 6 0 1 0-12 0 M9 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v2",
  Breakfast: "M2 17h20M5 21h14M6 16a6 6 0 0 1 12 0M12 7V2M4 9l2 2m14-2-2 2M9 5l3-3 3 3",
  Lunch: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0ZM12 2v2m0 16v2m8-10h2M2 12h2m2.4-5.6L5 5m14 14-1.4-1.4m0-11.2L19 5M5 19l1.4-1.4",
  Dinner: "M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z",
  Snack: "M12 8C0 1 1 16 7 21c2 2 3 0 5 0s3 2 5 0c6-5 6-20-5-13ZM12 8Q11 4 8 3m5 3q1-5 6-5-1 5-6 5Z",
  "Travel snack": "M3 8l7 1 6-6q4-3 5 0 0 2-2 4l-5 5 2 8-2 2-4-7-4 3v3l-2 1-1-4-2-2 1-1 3 1 3-4-6-2Z",
  chat: "M5 18a9 8 0 1 1 4 2l-6 1 2-3ZM8 12h.1m4 0h.1m4 0h.1",
  left: "m15 6-6 6 6 6", right: "m9 6 6 6-6 6",
};

function icon(kind) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", icons[kind] || (kind.endsWith("snack") ? icons.Snack : icons.plate));
  svg.append(path);
  return svg;
}

const mealsOn = (data, date) => data.days.find(item => item.date === date)?.meals || [];

function context(day, compact = false) {
  const row = node("span", "pn-context");
  if (["green", "yellow", "orange", "red"].includes(day.color)) {
    row.append(node("span", "pn-color pn-" + day.color, day.color[0].toUpperCase() + day.color.slice(1) + " day"));
  }
  const event = day.matchDay ? "Match day" : day.mdMinusOne ? "MD−1"
    : ({ 6: "MD+1", 7: "Travel", 8: "Off day", 9: "Recovery" })[day.extra];
  if (event) row.append(node("span", "pn-md", event));
  if (!compact && day.activity) row.append(node("small", "", day.activity));
  return row;
}

function lesson(day) {
  const note = node("section", "pn-why", node("b", "", "Why today?"), node("p", "", day.why));
  if (day.learnMore) {
    note.append(node("details", "", node("summary", "", "Learn more"), node("p", "", day.learnMore)));
  }
  return note;
}

function privateTag() {
  return node("span", "pn-mine", icon("lock"), "For you");
}

// The server already merged and sorted published team meals and personal overrides.
function mealRow(meal, isNext, open, hasPlan, notice) {
  const title = node("span", "pn-line", node("time", "", meal.time), node("small", "", meal.type),
    meal.personal && privateTag());
  const description = node("span", "pn-description", isNext && node("span", "pn-eyebrow", "Next meal"),
    title, node("b", "pn-name", meal.title), meal.place && node("small", "pn-place", meal.place), notice);
  if (meal.personal && meal.portion) description.append(node("span", "pn-instructions", node("b", "", "Your portion"), " · ", meal.portion));
  if (meal.personal && meal.alternative) description.append(node("span", "pn-instructions", node("b", "", "Alternative"), " · ", meal.alternative));
  if (meal.details) description.append(node("span", "pn-instructions", meal.details));
  const cls = "pn-meal" + (meal.personal ? " pn-own" : "") + (isNext ? " pn-upcoming" : "");
  const symbol = node("span", "pn-tile", icon(meal.type));
  if (!open) return node("div", cls, node("div", "pn-heading", symbol, description));
  const heading = node("summary", "pn-heading", symbol, description, icon("right"));
  const actions = node("div", "pn-line pn-meal-actions",
    button("Ask about this meal", () => open("question", { meal }), "pn-link"));
  if (hasPlan) actions.append(button("Request adjustment", () => open("adjustment", { meal }), "pn-link"));
  const row = node("details", cls, heading, actions);
  row.open = isNext;
  return row;
}

function navigation(date, weekly, choose) {
  const unit = weekly ? "week" : "day";
  const step = weekly ? 7 : 1;
  function move(offset) {
    const target = shift(weekly ? monday(date) : date, offset);
    choose(weekly && target === monday(clubToday()) ? clubToday() : target);
  }
  const previous = button(icon("left"), () => move(-step), "pn-arrow");
  const next = button(icon("right"), () => move(step), "pn-arrow");
  previous.setAttribute("aria-label", "Previous " + unit);
  next.setAttribute("aria-label", "Next " + unit);
  const label = node("h3", "", weekly ? weekRange(monday(date)) : formatDay(date));
  label.setAttribute("aria-live", "polite");
  return node("div", "pn-between pn-nav", label, node("div", "pn-line", previous, next));
}

function renderDay(data, date, choose, open, changes) {
  const today = clubToday();
  const shortcuts = node("div", "pn-shortcuts");
  for (const [label, target] of [["Tomorrow", shift(today, 1)], ["Away game", data.awayDate]]) {
    const jump = button(label, () => choose(target), "", target === date);
    if (!target) {
      jump.disabled = true;
      jump.title = "No away game posted";
    }
    shortcuts.append(jump);
  }
  const day = data.days.find(item => item.date === date) || { meals: [] };
  const content = node("div", "", shortcuts, navigation(date, false, choose), context(day));
  if (day.why || day.learnMore) content.append(lesson(day));
  const { first, isTomorrow } = date === today ? homeMeals(data, date, clubTime()) : {};
  const tomorrow = shift(date, 1);
  const nextLunch = mealsOn(data, tomorrow).find(meal => meal.type === "Lunch");
  if (isTomorrow) {
    const label = node("span", "", node("small", "", "Next meal · Tomorrow · ", first.time), first.title,
      node("small", "", [first.type, first.place].filter(Boolean).join(" · ")));
    const jump = button(label, () => choose(tomorrow), "pn-next pn-upcoming");
    if (first.personal) jump.append(privateTag());
    jump.append(icon("right"));
    content.append(jump);
  }
  const earlierCount = isTomorrow ? day.meals.length : day.meals.indexOf(first);
  const earlier = node("details", "pn-earlier", node("summary", "", "Earlier today · ", earlierCount));
  if (earlierCount > 0) content.append(earlier);
  const ask = questionDays(data).includes(date) ? open : null;
  for (const [i, meal] of day.meals.entries()) {
    const row = mealRow(meal, meal === first, ask, !!data.plan, mealNotice(changes, date, meal.type));
    (i < earlierCount ? earlier : content).append(row);
  }
  if (!day.meals.length) content.append(node("p", "pn-empty", "No menu posted for this day."));
  if (nextLunch && first !== nextLunch) {
    const label = node("span", "", node("small", "", date === today ? "Tomorrow" : formatDay(tomorrow, "short"),
      " · Lunch · ", nextLunch.time), nextLunch.title);
    const jump = button(label, () => choose(tomorrow), "pn-next");
    if (nextLunch.personal) jump.append(privateTag());
    jump.append(icon("right"));
    content.append(jump);
  }
  return content;
}

function renderWeek(data, date, choose, personalOnly, filter, changes) {
  const content = node("div", "", navigation(date, true, choose));
  const today = clubToday();
  if (data.week !== monday(today)) content.append(button("This week", () => choose(today), "pn-link"));
  if (data.focus) {
    const [title, description] = data.focus;
    content.append(node("section", "pn-why", node("b", "", title), description && node("p", "", description)));
  }
  if (data.plan) content.append(node("div", "pn-segment pn-filter",
    button("Full menu", () => filter(false), "", !personalOnly),
    button("Personal only", () => filter(true), "", personalOnly)));
  const list = node("div", "pn-list");
  const earlier = node("details", "pn-earlier");
  let teamDays = 0;
  for (let i = 0; i < 7; i++) {
    const key = shift(data.week, i);
    const day = data.days.find(item => item.date === key) || { meals: [] };
    const shown = personalOnly ? day.meals.filter(meal => meal.personal) : day.meals;
    if (personalOnly && !shown.length) {
      if (day.meals.length) teamDays++;
      continue;
    }
    const commonPlace = shown[0]?.place && shown.every(item => item.place === shown[0].place);
    const cell = node("span", "pn-week-date", node("b", "", formatDay(key, "short")), context(day, true),
      commonPlace && node("small", "pn-place", shown[0].place));
    const row = button(cell, () => choose(key, false), "pn-week-row");
    if (key === today) row.setAttribute("aria-current", "date");
    const meals = node("span", "pn-week-meals");
    for (const meal of shown) {
      meals.append(node("span", meal.personal ? "pn-week-item pn-own" : "pn-week-item", node("span", "pn-line", node("time", "", meal.time),
        node("small", "", meal.type), meal.personal && !personalOnly && privateTag()), node("b", "", meal.title),
        !commonPlace && meal.place && node("small", "pn-place", meal.place), mealNotice(changes, key, meal.type),
        personalOnly && meal.portion && node("small", "pn-extra", "Your portion · ", meal.portion),
        personalOnly && meal.alternative && node("small", "pn-extra", "Alternative · ", meal.alternative)));
    }
    if (!meals.childElementCount) meals.append(node("small", "", day.meals.length ? "Team menu" : "No menu posted"));
    row.append(meals, icon("right"));
    (key < date ? earlier : list).append(row);
  }
  const count = earlier.childElementCount;
  if (count && list.childElementCount) {
    earlier.prepend(node("summary", "", "Earlier this week · ", count, count === 1 ? " day" : " days"));
    list.prepend(earlier);
  } else if (count) list.append(...earlier.children);
  if (!list.childElementCount) list.append(node("p", "pn-empty", "No personal meals this week."));
  if (teamDays) list.append(node("small", "pn-team-note",
    teamDays === 1 ? "1 other day follows the team menu." : teamDays + " other days follow the team menu."));
  content.append(list);
  return content;
}

// Restrict the preview to the published projection. Never redisplay a withdrawn personal title.
function visibleChanges(data) {
  if (data.plan?.ack || !Array.isArray(data.plan?.changes)) return [];
  const changes = [];
  for (const item of data.plan.changes) {
    const day = data.days.find(row => row.date === item?.date);
    if (!day || !item.type) continue;
    const meal = day.meals.find(meal => meal.type === item.type);
    if (!meal && !item.removed) continue;
    changes.push({ date: day.date, type: item.type, title: meal?.title, time: meal?.time,
      beforeTime: item.beforeTime, restored: !!(item.removed && meal), removed: !meal });
  }
  return changes;
}

function mealNotice(changes, date, type) {
  const change = changes.find(row => row.date === date && row.type === type);
  return change && node("span", "pn-change", changeLabel(change));
}

function changeSummary(changes, choose) {
  if (!changes.length) return null;
  const list = node("div", "pn-change-list");
  const more = node("details", "pn-more-updates", node("summary", "", "See all changes (" + changes.length + ")"));
  for (const [i, change] of changes.entries()) {
    const label = [formatDay(change.date, "short"), change.type, change.time].filter(Boolean).join(" · ");
    const row = button(node("span", "", label), () => choose(change.date, false), "pn-change-row");
    row.append(node("small", "", [change.title, changeLabel(change)].filter(Boolean).join(" · ")));
    if (i === 2) list.append(more);
    (i < 2 ? list : more).append(row);
  }
  return list;
}

function planActions(data, date, weekly, open, save, changes, choose) {
  const { plan } = data;
  const panel = node("section", "pn-actions");
  if (plan) {
    const title = node("b", "pn-line", icon("lock"), plan.updated && !plan.ack ? "Updated plan" : "My meal plan");
    const receipt = plan.ack ? node("span", "pn-received", "✓ Received") : button("Got it", () => save("ack"), "pn-primary");
    panel.append(node("div", "pn-between", node("div", "", title, node("small", "", planRange(data))), receipt));
    if (changes.length) panel.append(changeSummary(changes, choose));
  }
  if (plan || messagesFor(data).length) {
    const state = nutritionStatus(data);
    const conversation = button(node("span", "pn-line", icon("chat"), "Private conversation"),
      () => open("messages"), "pn-link pn-thread");
    if (state?.date) conversation.append(node("small", "", state.label, " · ", formatDay(state.date, "short")));
    panel.append(conversation);
  } else if (!weekly && questionDays(data).includes(date)) {
    panel.append(button("Ask about this menu", () => open("question"), "pn-link"));
  }
  return panel;
}

function messageHistory(data, open, choose) {
  const messages = messagesFor(data);
  const days = questionDays(data);
  const list = node("div", "pn-history");
  const earlier = new Set(messages.filter((item, i) => i < messages.length - 4 && !pendingMessage(item)));
  const older = node("details", "pn-older");
  if (earlier.size) {
    older.append(node("summary", "", "Earlier messages (" + earlier.size + ")"));
    list.append(older);
  }
  const action = (type, item) => item ? open(type, replyContext(data, item)) : open(type);
  messages.forEach(item => {
    const reply = item.type === "Reply";
    const sender = reply ? "Nutritionist" : item.type === "Adjustment" ? "You · Change requested" : "You · Question";
    const state = item.declined ? "Declined" : item.resolved ? "Resolved" : item.answered ? "Answered"
      : pendingMessage(item) ? "Open" : "";
    const bubble = node("div", reply ? "pn-bubble" : "pn-bubble pn-sent",
      node("small", "", [sender, formatDay(item.date, "short"), state].filter(Boolean).join(" · ")), item.text);
    if (reply && days.includes(item.date)) {
      bubble.append(button("Reply", () => action("question", item), "pn-link pn-reply"));
    }
    (earlier.has(item) ? older : list).append(bubble);
  });
  const latest = messages.at(-1);
  if (latest) list.append(button("View meals · " + formatDay(latest.date, "short"),
    () => choose(latest.date, false), "pn-link pn-jump"));
  const actions = node("div", "pn-reply-actions");
  if (days.length) {
    actions.append(button("Ask nutritionist", () => action("question", latest), "pn-primary"));
    if (data.plan) actions.append(button("Request adjustment", () => action("adjustment", latest), "secondary"));
    list.append(actions);
  }
  return list;
}

function option(label, value, selected) {
  const element = node("option", "", label);
  element.value = value;
  element.selected = selected;
  return element;
}

function compose(data, date, page, save, subject, draft) {
  const day = node("select");
  const meal = node("select");
  const input = node("textarea");
  Object.assign(input, { required: true, rows: 4, autocomplete: "off" });
  const counter = node("small", "pn-limit");
  const pickup = node("small", "pn-pickup");
  const submit = node("button", "pn-primary", "Send");
  submit.type = "submit";
  const form = node("form", "", node("section", "pn-reference", node("label", "", "Day", day), node("label", "", "Meal", meal), pickup),
    node("label", "", "Private message to the nutritionist", input), counter, submit);

  const days = questionDays(data);
  if (draft) {
    input.value = draft.text;
    if (!days.length || (!data.plan && page === "adjustment")) {
      input.readOnly = true;
      return node("div", "pn-history", "This menu or plan is no longer available. Copy your unsent message before leaving.", input);
    }
    form.prepend(node("p", "pn-review", "The menu changed. Check the day and meal before sending again."));
  }
  const selectedDay = draft?.date ?? subject?.date ?? date;
  day.required = true;
  if (!days.includes(selectedDay)) day.append(option("Choose a day with a menu", "", true));
  for (const key of days) day.append(option(formatDay(key), key, key === selectedDay));
  const meals = () => data.days.find(row => row.date === day.value)?.meals || [];
  const prefix = () => meal.value ? mealPrefix(meals()[Number(meal.value)]) : "";
  function budget() {
    const selected = meal.value && meals()[Number(meal.value)];
    pickup.textContent = selected?.place ? "Pickup · " + selected.place : "";
    const available = 320 - prefix().length;
    input.maxLength = available;
    const left = available - input.value.length;
    counter.textContent = left < 0 ? "Shorten by " + -left + " characters" : left + " characters left";
    input.setCustomValidity(left < 0 ? "Shorten your message." : "");
    submit.disabled = left < 0 || !day.value || !meal.value || !input.value.trim();
  }
  function selectMeals(initial, review = false) {
    meal.disabled = !day.value;
    meal.required = true;
    meal.replaceChildren(option("Whole day", "-1", !initial && !review));
    if (review || !day.value) {
      meal.prepend(option(!day.value ? "Select a day first" : "Choose a meal or whole day", "", true));
      meal.value = "";
    }
    meals().forEach((item, index) => {
      meal.append(option([item.type, item.time, item.title].join(" · "), String(index), item === initial));
    });
    budget();
  }
  const initial = draft ? meals().find(item => mealPrefix(item) === draft.prefix) : subject?.meal;
  selectMeals(initial, draft ? !!draft.prefix && !initial : !!subject?.needsChoice);
  day.addEventListener("change", () => selectMeals());
  meal.addEventListener("change", budget);
  input.addEventListener("input", budget);
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (submit.disabled || !days.includes(day.value)) return;
    save(page, prefix() + input.value.trim(), day.value,
      { text: input.value, date: day.value, prefix: prefix() });
  });
  return form;
}

function conversation(data, date, page, open, save, subject, draft, choose) {
  const history = page === "messages";
  const title = history ? "Conversation" : page === "question" ? "Ask nutritionist" : "Request adjustment";
  const row = node("div", "pn-between", node("h2", "", title), button("Back", () => open(!history && subject?.fromHistory ? "messages" : ""), "pn-link"));
  return node("section", "pn-conversation", row,
    node("small", "pn-line", icon("lock"), "Private · ", weekRange(data.week)),
    history ? messageHistory(data, open, choose) : compose(data, date, page, save, subject, draft));
}

export function mountPlayerNutrition(container, { loadWeek, onUnauthorized }) {
  const root = node("div", "player-nutrition");
  const status = node("p", "pn-status");
  status.setAttribute("role", "status");
  const content = node("div");
  root.append(content, status);
  container.replaceChildren(root);

  let date = clubToday();
  let weekly = false;
  let personalOnly = false;
  let page = "";
  let subject;
  let data;
  let active;
  let disposed = false;

  function choose(next, weekMode = weekly) {
    if (!weekMode || monday(date) !== monday(next)) personalOnly = false;
    weekly = weekMode;
    date = next;
    page = "";
    subject = null;
    if (data?.week === monday(date)) render();
    else void update();
  }

  function open(target, context) {
    if (content.querySelector("textarea")?.value.trim() && !window.confirm("Discard your unsent message?")) return;
    subject = target && target !== "messages" ? { ...context, fromHistory: page === "messages" } : null;
    page = target;
    render();
    if (target) (content.querySelector("select:enabled:invalid") || content.querySelector("textarea"))?.focus();
  }

  function save(action, text, target = date, draft) {
    if (!data || active || disposed) return;
    const change = playerResponse(data, action, text, target);
    if (change) void update(change, "", draft);
  }

  function render(message = "", draft) {
    status.textContent = message;
    if (page) {
      content.replaceChildren(conversation(data, date, page, open, save, subject, draft, choose));
      return;
    }
    const modes = node("div", "pn-segment",
      button("Today", () => choose(clubToday(), false), "", !weekly && date === clubToday()),
      button("Week", () => choose(date, true), "", weekly));
    const title = node("h2", "pn-line", icon("plate"), "My meals");
    function filter(value) {
      personalOnly = value;
      render();
    }
    if (!data.plan) personalOnly = false;
    const changes = visibleChanges(data);
    const actions = planActions(data, date, weekly, open, save, changes, choose);
    const meals = weekly ? renderWeek(data, date, choose, personalOnly, filter, changes)
      : renderDay(data, date, choose, open, changes);
    content.replaceChildren(node("div", "pn-between", title, modes), meals);
    if (actions.childElementCount) {
      if (weekly || changes.length) meals.before(actions);
      else content.append(actions);
    }
  }

  async function update(change, notice = "", draft) {
    if (disposed || active) return;
    const controller = new AbortController();
    active = controller;
    const week = monday(date);
    if (!change && !draft) {
      data = null;
      content.replaceChildren();
    }
    content.inert = true;
    status.textContent = change ? "Saving…" : "Loading meals…";
    try {
      const result = await loadWeek({ week, change, signal: controller.signal });
      if (disposed) return;
      if (!publishedWeek(result, week)) throw new Error();
      data = result;
      if (change) {
        page = change.action === "ack" ? "" : "messages";
        subject = null;
      }
      if (draft) subject = { fromHistory: !!subject?.fromHistory };
      render(change?.text ? "Message sent." : notice, !change && draft);
    } catch (error) {
      if (disposed) return;
      if (error?.status === 401 || error?.status === 403) {
        content.replaceChildren();
        data = null;
        status.textContent = "Sign in with your active player account to view meals.";
        onUnauthorized?.(error);
      } else if (change && error?.status === 409) {
        if (!draft) page = "";
        active = null;
        await update(undefined, "Your plan changed. Review it before sending a new response.", draft);
      } else if (!change && draft) {
        status.textContent = "Could not reload the latest menu. Your message was not sent.";
        status.append(button("Reload menu", () => update(undefined, notice, draft), "pn-link"));
      } else if (change) {
        status.textContent = "Could not confirm your response. Check your plan and try again.";
      } else {
        status.textContent = "Meals are temporarily unavailable.";
        content.replaceChildren(button("Try again", () => update()), button("Today", () => choose(clubToday(), false), "pn-link"));
      }
    } finally {
      if (active === controller) {
        active = null;
        content.inert = false;
      }
    }
  }

  void update();
  return () => {
    disposed = true;
    active?.abort();
    data = null;
    root.remove();
  };
}
