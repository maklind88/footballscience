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

function icon(kind) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(svg.namespaceURI, "path");
  path.setAttribute("d", kind === "lock"
    ? "M6 10h12v10H6z M8 10V7a4 4 0 0 1 8 0v3 M12 14v2"
    : "M1.5 4v5a1.5 1.5 0 0 0 3 0V4 M3 4v16 M22 20V4q-2 2-2 9h2 M6.5 12a6 6 0 1 0 12 0a6 6 0 1 0-12 0 M9 12a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0");
  svg.append(path);
  return svg;
}

function context(day) {
  const row = node("span", "pn-context");
  if (["green", "yellow", "orange", "red"].includes(day.color)) {
    row.append(node("span", "pn-color pn-" + day.color, day.color[0].toUpperCase() + day.color.slice(1) + " day"));
  }
  if (day.mdMinusOne || day.matchDay) row.append(node("span", "pn-md", day.matchDay ? "Match day" : "MD−1"));
  if (day.activity) row.append(node("small", "", day.activity));
  return row;
}

function lesson(day, keyMeal) {
  const card = node("section", "pn-why");
  if (keyMeal) {
    card.append(node("div", "pn-highlight",
      node("small", "", [keyMeal.type, keyMeal.time, keyMeal.personal && "For you"].filter(Boolean).join(" · ")),
      node("b", "", keyMeal.title)));
  }
  card.append(node("b", "", "Why today?"), node("p", "", day.why));
  if (day.learnMore) {
    card.append(node("details", "", node("summary", "", "Learn more"), node("p", "", day.learnMore)));
  }
  return card;
}

function mealRow(meal, key) {
  const title = node("div", "pn-line", node("small", "", meal.type));
  if (meal.personal) title.append(node("span", "pn-mine", icon("lock"), "For you"));
  const description = node("div", "", title, node("b", key ? "pn-key" : "", meal.title), node("small", "", meal.place));
  if (meal.personal && meal.portion) description.append(node("p", "", meal.portion));
  if (meal.personal && meal.alternative) description.append(node("p", "", "Alternative · ", meal.alternative));
  if (meal.details) description.append(node("p", "", meal.details));
  return node("div", "pn-meal", node("time", meal.personal ? "pn-private" : "", meal.time), description);
}

function navigation(date, weekly, choose) {
  const unit = weekly ? "week" : "day";
  const step = weekly ? 7 : 1;
  const previous = button("‹", () => choose(shift(date, -step)), "pn-arrow");
  const next = button("›", () => choose(shift(date, step)), "pn-arrow");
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
  const lunch = day.meals.find(meal => meal.type === "Lunch");
  const main = (day.matchDay && day.meals.find(meal => meal.type === "Dinner")) || lunch;
  if (day.why) content.append(lesson(day, main));
  for (const meal of day.meals) content.append(mealRow(meal, meal === (main || day.meals[0])));
  if (!day.meals.length) content.append(node("p", "pn-empty", "No menu posted for this day."));
  const tomorrow = shift(date, 1);
  const nextLunch = data.days.find(item => item.date === tomorrow)?.meals.find(meal => meal.type === "Lunch");
  if (nextLunch) {
    const label = node("span", "", node("small", "", "Next day · Lunch · ", nextLunch.time), nextLunch.title);
    const jump = button(label, () => choose(tomorrow), "pn-next");
    jump.append(node("span", "pn-chevron", "›"));
    content.append(jump);
  }
  return content;
}

function renderWeek(data, date, choose) {
  const content = node("div", "", navigation(date, true, choose));
  const today = clubToday();
  if (data.week !== monday(today)) content.append(button("This week", () => choose(today), "pn-link"));
  if (data.plan) content.append(node("small", "pn-private", "◆ For you · Private meal"));
  const list = node("div", "pn-list");
  for (let i = 0; i < 7; i++) {
    const key = shift(data.week, i);
    const day = data.days.find(item => item.date === key) || { meals: [] };
    const cell = node("span", "pn-week-date", node("b", "", formatDay(key, "short")), context(day));
    const row = button(cell, () => choose(key, false), "pn-week-row");
    if (key === today) row.setAttribute("aria-current", "date");
    const meals = node("span", "pn-week-meals");
    for (const meal of day.meals) {
      meals.append(node("span", meal.personal ? "pn-private" : "", node("small", "", meal.type),
        meal.personal ? " ◆ " : " ", meal.title));
    }
    if (!day.meals.length) meals.append(node("small", "", "No menu posted"));
    row.append(meals, node("span", "pn-chevron", "›"));
    list.append(row);
  }
  content.append(list);
  return content;
}

function planActions(data, open, save) {
  const { ack, messages } = data.plan;
  const title = node("b", "pn-line", icon("lock"), "My plan · ", weekRange(data.week));
  const receipt = ack ? node("span", "pn-mine", "✓ Received") : button("Got it", () => save("ack"), "pn-primary");
  const actions = node("div", "pn-line",
    button("Ask nutritionist", () => open("question"), "pn-link"),
    button("Request adjustment", () => open("adjustment"), "pn-link"));
  if (messages.length) actions.append(button("Messages (" + messages.length + ")", () => open("messages"), "pn-link"));
  return node("section", "pn-actions", node("div", "pn-between", title, receipt), actions);
}

function conversation(data, date, page, open, save) {
  const history = page === "messages";
  const title = history ? "Messages" : page === "question" ? "Ask nutritionist" : "Request adjustment";
  const row = node("div", "pn-between", node("h2", "", title), button("Back", () => open(""), "pn-link"));
  const view = node("div", "pn-conversation", row, node("small", "", history ? weekRange(data.week) : formatDay(date)));
  if (history) {
    for (const item of data.plan.messages) {
      const reply = item.type === "Reply";
      const sender = [reply ? "Nutritionist" : "You", item.type, formatDay(item.date, "short")].join(" · ");
      view.append(node("div", reply ? "pn-bubble" : "pn-bubble pn-sent", node("small", "", sender), item.text));
    }
    view.append(button("New question", () => open("question")));
  } else {
    const input = node("textarea");
    Object.assign(input, { required: true, maxLength: 320, rows: 4, autocomplete: "off" });
    const submit = node("button", "pn-primary", "Send");
    submit.type = "submit";
    const form = node("form", "", node("label", "", "Private message to the nutritionist", input), submit);
    input.addEventListener("input", () => input.setCustomValidity(""));
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (input.value.trim()) save(page, input.value.trim());
      else {
        input.setCustomValidity("Enter a message.");
        input.reportValidity();
      }
    });
    view.append(form);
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
  let page = "";
  let data;
  let active;
  let disposed = false;

  function choose(next, weekMode = weekly) {
    weekly = weekMode;
    date = next;
    page = "";
    if (data?.week === monday(date)) render();
    else void update();
  }

  function open(target) {
    page = target;
    render();
    if (target) content.querySelector("textarea")?.focus();
  }

  function save(action, text) {
    if (data?.plan && !active) void update({ action, version: data.plan.version, date, ...(text && { text }) });
  }

  function render(message = "") {
    status.textContent = message;
    if (page && data.plan) {
      content.replaceChildren(conversation(data, date, page, open, save));
      return;
    }
    const modes = node("div", "pn-segment",
      button("Day", () => choose(date, false), "", !weekly),
      button("Week", () => choose(date, true), "", weekly));
    const title = node("h2", "pn-line", icon("plate"), "My meals");
    content.replaceChildren(node("div", "pn-between", title, modes),
      weekly ? renderWeek(data, date, choose) : renderDay(data, date, choose));
    if (data.plan) content.append(planActions(data, open, save));
  }

  async function update(change, notice = "") {
    if (disposed || active) return;
    const controller = new AbortController();
    active = controller;
    const week = monday(date);
    if (!change) {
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
      render(change?.text ? "Message sent." : notice);
    } catch (error) {
      if (disposed) return;
      if (error?.status === 401 || error?.status === 403) {
        content.replaceChildren();
        data = null;
        status.textContent = "Sign in with your active player account to view meals.";
        onUnauthorized?.(error);
      } else if (change && error?.status === 409) {
        page = "";
        active = null;
        await update(undefined, "Your plan changed. Review it before sending a new response.");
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
