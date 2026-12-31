// The same player-only surface can be mounted in either authenticated shell.
// All meal details and messages come from the server's published player projection.
const dateAt = (day) => new Date(day + "T00:00:00Z");
const shift = (day, offset) => new Date(+dateAt(day) + offset * 86400000).toISOString().slice(0, 10);
const monday = (day) => shift(day, -((dateAt(day).getUTCDay() + 6) % 7));
const clubToday = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
}).format;
const formatDay = (date, weekday = "long") => dateAt(date).toLocaleDateString("en-US", {
  weekday, day: "numeric", month: "short", timeZone: "UTC",
});
const weekRange = (week) => new Intl.DateTimeFormat("en-US", {
  month: "short", day: "numeric", timeZone: "UTC",
}).formatRange(dateAt(week), dateAt(shift(week, 6)));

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
const thread = data => data.plan?.messages || data.messages || [];
const canAsk = (data, date) => !!data.plan || (Array.isArray(data.messages) && mealsOn(data, date).length > 0);

function context(day, compact = false) {
  const row = node("span", "pn-context");
  if (["green", "yellow", "orange", "red"].includes(day.color)) {
    row.append(node("span", "pn-color pn-" + day.color, day.color[0].toUpperCase() + day.color.slice(1) + " day"));
  }
  const event = day.matchDay ? "Match day" : day.mdMinusOne ? "MD−1"
    : ({ 6: "MD+1", 7: "Travel", 8: "Off day" })[day.extra];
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
function mealRow(meal) {
  const title = node("div", "pn-line", node("time", "", meal.time), node("small", "", meal.type),
    meal.personal && privateTag());
  const description = node("div", "", title, node("b", "pn-name", meal.title), node("small", "", meal.place));
  if (meal.personal && meal.portion) description.append(node("p", "", node("b", "", "Your portion"), " · ", meal.portion));
  if (meal.personal && meal.alternative) description.append(node("p", "", node("b", "", "Alternative"), " · ", meal.alternative));
  if (meal.details) description.append(node("p", "", meal.details));
  return node("div", meal.personal ? "pn-meal pn-own" : "pn-meal", node("span", "pn-tile", icon(meal.type)), description);
}

function navigation(date, weekly, choose) {
  const unit = weekly ? "week" : "day";
  const step = weekly ? 7 : 1;
  const previous = button(icon("left"), () => choose(shift(date, -step)), "pn-arrow");
  const next = button(icon("right"), () => choose(shift(date, step)), "pn-arrow");
  previous.setAttribute("aria-label", "Previous " + unit);
  next.setAttribute("aria-label", "Next " + unit);
  const label = node("h3", "", weekly ? weekRange(monday(date)) : formatDay(date));
  label.setAttribute("aria-live", "polite");
  return node("div", "pn-between pn-nav", label, node("div", "pn-line", previous, next));
}

function renderDay(data, date, choose) {
  const today = clubToday();
  const shortcuts = node("div", "pn-shortcuts");
  for (const [label, target] of [["Today", today], ["Tomorrow", shift(today, 1)], ["Away game", data.awayDate]]) {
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
  content.append(...day.meals.map(mealRow));
  if (!day.meals.length) content.append(node("p", "pn-empty", "No menu posted for this day."));
  const tomorrow = shift(date, 1);
  const nextLunch = mealsOn(data, tomorrow).find(meal => meal.type === "Lunch");
  if (nextLunch) {
    const label = node("span", "", node("small", "", "Next day · Lunch · ", nextLunch.time), nextLunch.title);
    const jump = button(label, () => choose(tomorrow), "pn-next");
    jump.append(icon("right"));
    content.append(jump);
  }
  return content;
}

function renderWeek(data, date, choose, personalOnly, filter) {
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
  for (let i = 0; i < 7; i++) {
    const key = shift(data.week, i);
    const day = data.days.find(item => item.date === key) || { meals: [] };
    const cell = node("span", "pn-week-date", node("b", "", formatDay(key, "short")), context(day, true));
    const row = button(cell, () => choose(key, false), "pn-week-row");
    if (key === today) row.setAttribute("aria-current", "date");
    const meals = node("span", "pn-week-meals");
    for (const meal of day.meals) {
      if (personalOnly && !meal.personal) continue;
      meals.append(node("span", "pn-week-item", node("span", "pn-line", node("time", "", meal.time),
        node("small", "", meal.type), meal.personal && !personalOnly && privateTag()), node("b", "", meal.title),
        personalOnly && meal.portion && node("small", "pn-extra", "Your portion · ", meal.portion),
        personalOnly && meal.alternative && node("small", "pn-extra", "Alternative · ", meal.alternative)));
    }
    if (!meals.childElementCount) meals.append(node("small", "", day.meals.length ? "Team menu" : "No menu posted"));
    row.append(meals, icon("right"));
    list.append(row);
  }
  content.append(list);
  return content;
}

function planActions(data, date, weekly, open, save) {
  const { plan } = data;
  const panel = node("section", "pn-actions");
  if (plan) {
    const title = node("b", "pn-line", icon("lock"), plan.updated ? "Plan updated" : "My plan");
    const receipt = plan.ack ? node("span", "pn-received", "✓ Received") : button("Got it", () => save("ack"), "pn-primary");
    const period = plan.range ? plan.range.map(n => formatDay(n, "short")).join(" – ") : weekRange(data.week);
    panel.append(node("div", "pn-between", node("div", "", title, node("small", "", period)), receipt));
  }
  const messages = thread(data);
  if (plan || messages.length) {
    const latest = messages.length > (plan?.updatedThrough || 0) ? messages.at(-1) : null;
    const status = latest ? (latest.type === "Reply" ? "Nutritionist replied" : "Awaiting response")
      + " · " + formatDay(latest.date, "short") : "";
    const conversation = button(node("span", "pn-line", icon("chat"), "Private conversation"),
      () => open("messages"), "pn-link pn-thread");
    if (status) conversation.append(node("small", "", status));
    panel.append(conversation);
  } else if (!weekly && canAsk(data, date)) {
    panel.append(button("Ask about this menu", () => open("question"), "pn-link"));
  }
  return panel;
}

function historyView(data) {
  const messages = thread(data);
  const list = node("div", "pn-history");
  const older = node("details", "", node("summary", "", "Earlier messages (" + (messages.length - 4) + ")"));
  if (messages.length > 4) list.append(older);
  messages.forEach((item, i) => {
    const reply = item.type === "Reply";
    const from = reply ? "Nutritionist" : item.type === "Adjustment" ? "You · Change requested" : "You";
    const bubble = node("div", reply ? "pn-bubble" : "pn-bubble pn-sent",
      node("small", "", from, " · ", formatDay(item.date, "short")), item.text);
    (i < messages.length - 4 ? older : list).append(bubble);
  });
  return list;
}

function composer(data, date, page, save, draft) {
  const input = node("textarea");
  Object.assign(input, { required: true, rows: 4, value: draft?.value || "", autocomplete: "off" });
  const about = node("select");
  const meals = mealsOn(data, date);
  const detail = node("small", "");
  const prefixFor = meal => meal ? [meal.type, meal.time, meal.title].join(" · ") + "\n" : "";
  about.append(new Option("Whole day", ""));
  for (const meal of meals) {
    const prefix = prefixFor(meal);
    about.append(new Option(prefix.trim(), prefix, false, prefix === draft?.prefix));
  }
  const subject = node("div", "pn-reference", node("b", "", formatDay(date)),
    node("label", "", "Meal", about), detail);
  const submit = node("button", "pn-primary", "Send");
  submit.type = "submit";
  const form = node("form", "", node("label", "", "Private message to the nutritionist", input), submit);
  function validate() {
    const meal = meals[about.selectedIndex - 1];
    detail.textContent = meal?.place ? "Pickup · " + meal.place : "";
    input.maxLength = 320 - about.value.length;
    input.setCustomValidity(input.value.length > input.maxLength ? "Shorten your message." : "");
    submit.disabled = !input.value.trim();
  }
  input.addEventListener("input", validate);
  about.addEventListener("change", validate);
  validate();
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (input.value.trim()) save(page, about.value + input.value.trim(), { value: input.value, prefix: about.value });
  });
  return node("div", "pn-compose", subject, form);
}

function conversation(data, date, page, open, save, choose, draft) {
  const history = page === "messages";
  const title = history ? "Conversation" : page === "question" ? "Ask nutritionist" : "Request adjustment";
  const row = node("div", "pn-between", node("h2", "", title), button("Back", () => open(""), "pn-link"));
  const view = node("div", "pn-conversation", row,
    node("small", "pn-line", icon("lock"), "Private · ", weekRange(data.week)));
  if (history) {
    view.append(historyView(data));
    const target = thread(data).at(-1)?.date;
    if (target) view.append(button("View meals · " + formatDay(target, "short"), () => choose(target, false), "pn-link"));
    if (canAsk(data, date)) {
      view.append(button("Ask nutritionist", () => open("question"), "pn-primary"));
      if (data.plan) view.append(button("Request adjustment", () => open("adjustment")));
    }
  } else {
    if (draft && (!canAsk(data, date) || (page === "adjustment" && !data.plan))) {
      const copy = node("textarea");
      Object.assign(copy, { value: draft.value, readOnly: true });
      view.append(node("label", "", "This menu or plan changed. Copy your unsent message before leaving.", copy));
    } else {
      view.append(composer(data, date, page, save, draft));
    }
  }
  return view;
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
  let data;
  let active;
  let disposed = false;

  function choose(next, weekMode = weekly) {
    if (!weekMode || monday(date) !== monday(next)) personalOnly = false;
    weekly = weekMode;
    date = next;
    page = "";
    if (data?.week === monday(date)) render();
    else void update();
  }

  function open(target) {
    if (content.querySelector("textarea")?.value.trim() && !window.confirm("Discard your unsent message?")) return;
    page = target;
    render();
    if (target) content.querySelector("textarea")?.focus();
  }

  function save(action, text, draft) {
    if (!data || active || disposed) return;
    if (!data.plan && (action !== "question" || !canAsk(data, date))) return;
    const version = data.plan ? data.plan.version : "menu";
    if (version) void update({ action, version, date, ...(text && { text }) }, "", draft);
  }

  function render(message = "", draft) {
    status.textContent = message;
    if (page) {
      content.replaceChildren(conversation(data, date, page, open, save, choose, draft));
      return;
    }
    const modes = node("div", "pn-segment",
      button("Day", () => choose(date, false), "", !weekly),
      button("Week", () => choose(date, true), "", weekly));
    const title = node("h2", "pn-line", icon("plate"), "My meals");
    function filter(value) {
      personalOnly = value;
      render();
    }
    if (!data.plan) personalOnly = false;
    content.replaceChildren(node("div", "pn-between", title, modes),
      weekly ? renderWeek(data, date, choose, personalOnly, filter) : renderDay(data, date, choose));
    const actions = planActions(data, date, weekly, open, save);
    if (actions.childElementCount) content.append(actions);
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
      if (!result?.ok || result.week !== week || !Array.isArray(result.days) ||
          !result.days.every(row => Array.isArray(row?.meals) && !row.meals.some(meal => meal.personal && !result.plan))) {
        throw new Error();
      }
      data = result;
      if (change) page = change.action === "ack" ? "" : "messages";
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
