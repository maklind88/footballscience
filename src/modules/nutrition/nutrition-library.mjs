import { indexInWeek, showDate, weekDays, weekName } from "./nutrition-dates.mjs";
import { levelTitle, levels, names, newWeek, times } from "./nutrition-state.mjs";
import { area, button, clean, form, hint, input, notice, options, pressed, select, tag } from "./nutrition-renderer.mjs";

export const suggestedText = [
  ["Today is a light training day. Check when lunch is served.", "You can find serving times and pickup points in My meals."],
  ["Make time for the team meal around today’s session.", "Check the menu and serving time before heading to training."],
  ["Check where to pick up your meal between sessions.", "If your training times change, check My meals for the latest plan."],
  ["Plan ahead for lunch after today’s training.", "Check the location and bring anything listed in your personal plan."],
  ["Check today’s menu and prepare for tomorrow’s match.", "Review the times and pickup points for match day."],
  ["Check your meal times before kick-off and after the match.", "Check where to collect dinner before leaving the stadium."],
];

export function templates(data) {
  return data.saved.map(({ name, week }) => {
    const days = week.flatMap((slots, i) => Object.keys(slots).length ? [i] : []);
    const count = week.reduce((a, b) => a + Object.keys(b).length, 0);
    return { name, week, days, detail: count + " personal " + (count === 1 ? "entry" : "entries") };
  });
}

export function templateContent(kit, target, source) {
  if (!kit || source === "week") return kit?.week || newWeek();
  const week = newWeek();
  week[indexInWeek(target)] = kit.week[Number(source)];
  return week;
}

export function kitForm({ player, date, data, temp, week }) {
  const choices = templates(data);
  const kit = choices[temp.k];
  const items = options(choices.map(row => row.name));
  if (!week) items.unshift([-1, "Blank plan"]);
  const days = weekDays(date);
  const names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const source = kit ? select("Copy", "sourceDay", [
    ["week", "Full week · same weekdays"],
    ...kit.days.map(i => [String(i), names[i] + " only"]),
  ], temp.source || "week") : "";
  const single = kit && temp.source && temp.source !== "week";
  const fields = select("Start from", "kit", items, temp.k) +
    notice(kit ? clean(kit.detail) : "Start with the club menu and add personal meals.") +
    source + (single ? select("Apply to", "targetDay", days.map(iso => [iso, showDate(iso)]), date) : "") +
    hint("Personal entries can replace a club meal for this player. Check the draft before sharing.") +
    (week ? hint("Existing personal meals are kept. Only empty personal slots will be filled.") : "");
  return form(week ? "Apply a template" : "Create a personal plan", clean(player.name) + " · " + weekName(date),
    fields, week ? "Add to draft" : "Create draft", "build");
}

export function educationPage({ date, data, day, edu }) {
  const pair = data.t[edu] || ["", ""];
  const list = levels.map((_, i) => button(
    `<span class="daylabel color${i}">${levelTitle(i)}</span><span>›</span>`, "edu", i, "lesson", pressed(i === edu)
  )).join("");
  return `<div class="pad"><div class="between"><h3>Education</h3><small>Schedule &amp; Periodization</small></div>
    <div class="librarygrid"><div class="lessonlist">${list}</div><div class="lessondetail">
      <div class="pack">${tag(levelTitle(edu), edu >= 4 ? "away" : "")}<h4>Why today?</h4></div>
      <form class="editor" data-submit="eduSave" autocomplete="off">
        ${area("One sentence for the team", "shortText", pair[0], 145, 2)}
        ${area("Learn more · optional", "longText", pair[1], 340, 3)}
        ${hint("Changes update matching drafts. Shared menus keep their current text until shared again.")}
        <div class="error" role="alert"></div>
        <div class="bar">${button("Use suggested text", "suggest")}<button type="submit" class="primary">Save message</button></div>
      </form><div class="linkday"><b>${showDate(date)}</b><small>${clean(day.activity || "No linked session")}</small>
        ${button("Review day in calendar", "openDay", "", "ghost")}</div>
    </div></div></div>`;
}

function libraryForm({ date, data, player, roster, temp, view }) {
  if (view === "addFood") {
    return form("New meal template", "Reusable club meal",
      select("Type", "foodKind", options(names), 1) + input("Title", "foodTitle", "", 60) +
      area("What’s served", "foodDetails", "", 240, 2) +
      `<div class="spread">${input("Time", "foodTime", times[1], 5, "time")}${input("Location", "foodPlace", "", 54)}</div>`,
      "Save meal template", "saveFood");
  }
  if (view === "useFood") {
    const { k, m } = data.foods[temp.k];
    return form("Use " + clean(m[2]), names[k] + " · " + clean(m[0]) + " · " + clean(m[1]),
      input("Club menu date", "target", date, 10, "date") + notice("This adds a draft only if the meal slot is empty."),
      "Add to calendar", "applyFood");
  }
  const kit = templates(data)[temp.k];
  return form(clean(kit.name), clean(kit.detail),
    select("Player", "recipient", roster.map(row => [row.id, row.name + (row.number ? " · #" + row.number : "")]), player.id) +
    input("Week containing", "target", date, 10, "date") +
    hint("Review the selection and create a private draft before sharing."), "Review in Player Plans", "targetPlan");
}

export function templatesPage(ctx) {
  const { data, roster, view, library } = ctx;
  if (view) return `<div class="pad">${libraryForm(ctx)}</div>`;
  const plans = library === "plans";
  const header = `<div class="between"><h3>Templates</h3><div class="segment">
    ${button("Player plans", "lib", "plans", "", pressed(plans))}
    ${button("Club meals", "lib", "food", "", pressed(!plans))}</div></div>`;
  const cards = plans ? templates(data).map((kit, i) => `<section>
      ${tag("Weekly template")}
      <h4>${clean(kit.name)}</h4><small>${clean(kit.detail)}</small>
      ${button("Use template →", "useKit", i, "ghost", roster.length ? "" : "disabled")}</section>`).join("") :
    data.foods.map(({ k, m }, i) => `<section>${tag(names[k], "plain")}<h4>${clean(m[2])}</h4>
      <small>${clean(m[0])} · ${clean(m[1])}</small><small>${clean(m[3])}</small>
      ${button("Use meal →", "useFood", i, "ghost")}</section>`).join("") +
    `<section class="createfood">${button("＋ New meal template", "addFood")}</section>`;
  const tip = !roster.length ? "A squad is required to create a player plan." :
    "Save a personal week in Player Plans to reuse the full week or copy a single day." +
    (!data.saved.length ? " " + button("Open Player Plans →", "tab", "plans", "ghost") : "");
  return `<div class="pad">${header}${plans ? notice(tip) : ""}<div class="librarycards">${cards}</div></div>`;
}
