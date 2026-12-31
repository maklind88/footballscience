import { indexInWeek, showDate, weekDays, weekName } from "./nutrition-dates.mjs";
import { level, levelTitle, levels, labels, newWeek, times } from "./nutrition-state.mjs";
import { area, button, clean, form, hint, icon, input, options, pressed, select } from "./nutrition-renderer.mjs";

const weekdays = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export const suggestedText = [
  ["Today is a light training day. Check when lunch is served.", "You can find serving times and pickup points in My meals."],
  ["Make time for the team meal around today’s session.", "Check the menu and serving time before heading to training."],
  ["Check where to pick up your meal between sessions.", "If your training times change, check My meals for the latest plan."],
  ["Plan ahead for lunch after today’s training.", "Check the location and bring anything listed in your personal plan."],
  ["Check today’s menu and prepare for tomorrow’s match.", "Review the times and pickup points for match day."],
  ["Check your meal times before kick-off and after the match.", "Check where to collect dinner before leaving the stadium."],
  ["Check breakfast times after the match.", "Review any changes to the usual serving location."],
  ["Check the pickup point before departure.", "Open the meal details for times and collection instructions."],
  ["Check today’s menu for available meals.", "See the meal details for serving times and locations."],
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

export function kitForm({ player, date, data, temp, week }, extraFields = "") {
  const choices = templates(data);
  const kit = choices[temp.k];
  const items = options(choices.map(row => row.name));
  if (!week) items.unshift([-1, "Blank plan"]);
  const days = weekDays(date);
  const source = kit ? select("Copy", "sourceDay", [
    ["week", "Full week · same weekdays"],
    ...kit.days.map(i => [String(i), weekdays[i] + " only"]),
  ], temp.source || "week") : "";
  const single = kit && temp.source && temp.source !== "week";
  const fields = select("Start from", "kit", items, temp.k) +
    hint(kit ? templateSummary(kit) : "Start with the club menu and add personal meals.") +
    source + (single ? select("Apply to", "targetDay", days.map(iso => [iso, showDate(iso)]), date) : "") +
    (kit ? hint((week ? "Existing personal meals stay in place. " : "") +
      "A personal meal can replace a club meal for this player. Review the draft before sharing.") : "");
  return form(week ? "Apply a template" : "Create a personal plan", clean(player.name) + " · " + weekName(date),
    fields + extraFields, week ? "Add to draft" : "Create draft", "build");
}

export function educationPage({ date, data, day, edu }) {
  const pair = data.t[edu] || ["", ""];
  const list = levels.map((_, i) => {
    const saved = !!data.t[i]?.[0];
    return button(levelTitle(i) + (saved ? icon("ordered") : ""), "edu", i, "n-type color" + i,
      pressed(i === edu) + (saved ? ' aria-description="Message saved" title="Message saved"' : ""));
  }).join("");
  const current = level(day);
  const info = [current >= 0 && levelTitle(current), day.activity, day.a && "Custom message"].filter(Boolean);
  const appliesTo = ({ 4: "the day before a match", 6: "the day after a match", 7: "travel days" })[edu] ||
    levelTitle(edu).toLowerCase() + "s";
  return `<div class="n-library n-education">
    <div class="n-types">
      <h3>Day type</h3>
      <div class="n-type-list" role="group" aria-label="Day type">${list}</div>
      <small>MD−1 and match day messages take priority over the training color.</small>
    </div>
    <div class="n-lesson">
      <h3>Why today?</h3>
      <small>Default team message for ${appliesTo}.</small>
      <form class="editor" data-submit="eduSave" autocomplete="off">
        ${area("One sentence for the team", "shortText", pair[0], 145, 2)}
        ${area("Learn more · optional", "longText", pair[1], 340, 3)}
        ${hint("Saving updates matching drafts. Players see changes when you share the menu again.")}
        <div class="error" role="alert"></div>
        <div class="bar">${button("Use suggested text", "suggest", "", "ghost")}<button type="submit" class="primary">Save message</button></div>
      </form>
      <div class="between n-review">
        <div><b>${showDate(date)}</b><small>${clean(info.join(" · ") || "No day type selected")}</small></div>
        ${button("Review day in calendar" + icon("right"), "openDay", "", "ghost")}
      </div>
    </div></div>`;
}

function libraryForm({ date, data, player, roster, temp, view }) {
  if (view === "addFood") {
    return form("New meal template", "Save a club meal to add to future menus.",
      select("Type", "foodKind", options(labels), 1) + input("Title", "foodTitle", "", 60) +
      area("What’s served · optional", "foodDetails", "", 240, 2) +
      `<div class="spread">${input("Time", "foodTime", times[1], 5, "time")}${input("Location", "foodPlace", "", 54)}</div>`,
      "Save meal template", "saveFood");
  }
  if (view === "useFood") {
    const { k, m } = data.foods[temp.k];
    return form("Use " + clean(m[2]), labels[k] + " · " + clean(m[0]) + " · " + clean(m[1]),
      input("Club menu date", "target", date, 10, "date") + hint("Adds a draft to an empty meal slot. Existing meals stay in place."),
      "Add to calendar", "applyFood");
  }
  const kit = templates(data)[temp.k];
  return form(clean(kit.name), templateSummary(kit),
    select("Player", "recipient", roster.map(row => [row.id, row.name + (row.number ? " · #" + row.number : "")]), player.id) +
    input("Week containing", "target", date, 10, "date") +
    hint("Next, choose a single day or the full week for the private draft."), "Review in Player Plans", "targetPlan");
}

function templateSummary(kit) {
  const days = kit.days.length === 7 ? "Every day" : kit.days.map(i => weekdays[i].slice(0, 3)).join(", ");
  return [kit.detail, days].filter(Boolean).join(" · ");
}

function templateList(data, plans, hasPlayers) {
  if (plans) return templates(data).map((kit, i) => `<section>
    <div><h4>${clean(kit.name)}</h4><small>${templateSummary(kit)}</small></div>
    ${button("Use template" + icon("right"), "useKit", i, "inline", hasPlayers ? "" : "disabled")}
  </section>`).join("");
  return data.foods.map(({ k, m }, i) => `<section>
    <div><h4>${clean(m[2])}</h4>
      <small class="n-food-info">${icon(labels[k])}${labels[k]} · ${clean(m[0])} · ${clean(m[1])}</small>
      ${m[3] ? `<small>${clean(m[3])}</small>` : ""}
    </div>
    ${button("Use meal" + icon("right"), "useFood", i, "inline")}
  </section>`).join("");
}

function emptyLibrary(plans, hasPlayers, newMeal) {
  let text = "Save a meal with its time and location to reuse it in the club menu.";
  let action = newMeal;
  if (plans) {
    text = hasPlayers ? "Save a week in Player Plans to reuse the whole week or a single day." :
      "A squad is required to create a player plan.";
    action = hasPlayers ? button("Open Player Plans" + icon("right"), "tab", "plans", "inline primary") : "";
  }
  return `<div class="n-library-empty"><h3>No ${plans ? "player plan" : "meal"} templates yet</h3>
    <small>${text}</small>${action}</div>`;
}

export function templatesPage(ctx) {
  const { data, roster, view, library } = ctx;
  if (view) return `<div class="n-library n-library-form">${libraryForm(ctx)}</div>`;
  const plans = library === "plans";
  const hasPlayers = roster.length > 0;
  const list = templateList(data, plans, hasPlayers);
  const newMeal = button(icon("add") + "New meal template", "addFood", "", "inline primary");
  return `<div class="n-library">
    <div class="between n-library-head">
      <div class="segment" role="group" aria-label="Template type">
        ${button("Player plans", "lib", "plans", "", pressed(plans))}
        ${button("Club meals", "lib", "food", "", pressed(!plans))}
        ${button("Club weeks", "clubTemplates")}
      </div>
      ${list && !plans ? newMeal : ""}
    </div>
    ${list && plans && !hasPlayers ? '<small class="n-library-warning">A squad is required to use these templates.</small>' : ""}
    ${list ? `<div class="librarycards">${list}</div>` : emptyLibrary(plans, hasPlayers, newMeal)}
  </div>`;
}
