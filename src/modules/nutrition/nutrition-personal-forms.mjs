import { checkbox, clean, form, hint, input, area, notice, button, lockIcon, tag } from "./nutrition-renderer.mjs";
import { labels, active, record, personal } from "./nutrition-state.mjs";
import { addDays, indexInWeek, shortDate, showDate, weekDays, weekday, weekName } from "./nutrition-dates.mjs";
import { datesIn, due, linkedWeeks, matchingDays, planDates, profileOf, reuseOptions, within } from "./nutrition-personal.mjs";

export const periodName = bounds => {
  const years = bounds[0].slice(0, 4) !== bounds[1].slice(0, 4);
  return bounds.map(iso => shortDate(iso) + (years ? ", " + iso.slice(0, 4) : "")).join(" – ");
};

export function profileStrip(ctx) {
  const profile = profileOf(ctx);
  const text = [profile.diet, profile.allergy].filter(Boolean).join(" · ");
  if (!text && !due(ctx)) return "";
  return `<div class="pack private-strip">${lockIcon}${clean(text || "Private nutrition profile")}${due(ctx) ? tag("Review due", "wait") : ""}</div>`;
}

export function profileEditor(ctx) {
  const p = profileOf(ctx);
  const fields = `<div class="spread">${input("Dietary preferences", "diet", p.diet, 160)}${input("Allergies or intolerances", "allergy", p.allergy, 160)}</div>
    ${input("Preferred alternative", "alternative", p.alternative, 160)}
    ${input("Current focus", "focus", p.focus, 160)}
    <div class="spread">${input("Information source", "source", p.source, 160)}${input("Next review", "review", p.review, 10, "date")}</div>
    ${checkbox("I verified the allergy information with the source above.", "verified", false)}
    ${area("Private notes", "notes", p.notes, 400)}
    ${hint(lockIcon + " Only authorized nutrition staff can see this profile. These fields stay out of shared meals and templates.")}`;
  return form("Private nutrition profile", clean(ctx.player.name), fields, "Save profile", "saveProfile");
}

export function dateFields(ctx) {
  const [start, end] = planDates(ctx);
  const from = ctx.temp?.from ?? start;
  const to = ctx.temp?.to ?? end;
  return `<div class="spread">${input("Valid from", "from", from, 10, "date")}${input("Through", "to", to, 10, "date")}</div>
    ${hint("Up to 12 weeks. Dates outside this period follow the club menu.")}`;
}

export function dateEditor(ctx) {
  const { player, temp, view } = ctx;
  if (view === "checkDates") {
    const { bounds, repeat } = temp;
    const spans = [];
    for (const iso of datesIn(planDates(ctx))) {
      if (within(iso, bounds)) continue;
      const last = spans.at(-1);
      if (last && addDays(last[1], 1) === iso) last[1] = iso;
      else spans.push([iso, iso]);
    }
    const removed = spans.map(pair => pair[0] === pair[1] ? shortDate(pair[0]) : periodName(pair));
    return form("Confirm plan dates", clean(player.name) + " · " + periodName(bounds),
      notice(repeat ? "Existing meals stay on their dates. New dates use the same weekday from the last week of the plan." :
        "Keep meals on their original dates. New dates start with the club menu.") +
      (removed.length ? notice("Dates returning to the club menu · " + removed.join(" and "), "warnbox") : "") +
      hint("The current plan stays visible until you review and share the draft."),
      "Save dates to draft", "applyDates", "", "planDates");
  }
  return form("Plan dates", clean(player.name), dateFields(ctx) +
    checkbox("Repeat personal meals on new dates", "repeat", true), "Review dates", "checkDates");
}

export function repeatFields(ctx) {
  const choices = matchingDays(ctx);
  const slot = ctx.temp.slot;
  const dates = weekDays(ctx.date).filter(iso => iso !== ctx.date && within(iso, planDates(ctx)));
  const sameWeek = dates.length ? `<details class="repeat-days">
    <summary>Apply to other days this week</summary>
    <div class="repeat-options">${dates.map(iso => {
      const existing = ctx.week?.[indexInWeek(iso)][slot];
      const label = weekday(iso) + " " + shortDate(iso);
      return checkbox(label + (existing ? " · Replace " + clean(existing[2]) : ""), "also:" + iso, false);
    }).join("")}</div>
    ${hint("Selected days use this meal, time, pickup and note in the private draft.")}</details>` : "";
  if (choices.length < 2) return sameWeek;
  const count = choices.length - 1;
  const hasExisting = choices.slice(1).some(iso => personal(record(ctx.data, ctx.player.id, iso))?.[indexInWeek(iso)][slot]);
  return sameWeek + checkbox("Repeat " + weekday(ctx.date) + " weekly through " + shortDate(choices.at(-1)) + " · " + count + " more", "repeat", !hasExisting) +
    (hasExisting ? checkbox("Also replace existing personal meals in this slot when repeating", "replace", false) : "");
}

export function reusePage(ctx) {
  const choices = reuseOptions(ctx);
  const content = choices.map(({ date, next, available }) =>
    `<section class="copy-personal"><h4>${weekName(date)} → ${weekName(next)}</h4>
    ${available.length ? `<details><summary>${available.length} personal meals</summary>
      ${available.map(({ iso, title, k }) => `<small>${showDate(iso)} · ${labels[k]} · ${clean(title)}</small>`).join("")}
      </details>${button(next > ctx.date ? "Copy to next week" : "Use previous week", "copyToDraft", date)}` :
      "<small>All matching slots already have personal meals.</small>"}</section>`).join("");
  return form("Copy a week", clean(ctx.player.name),
    notice("Only missing meals are added to the draft. Personal notes, messages and profile details stay private.") +
    (content || hint("No personal meals this week or last week.")));
}

export function termination(ctx, end) {
  const scope = linkedWeeks(ctx, end ? "live" : "draft");
  const bounds = end && ctx.plan.range || planDates(ctx);
  const name = clean(ctx.player.name) + " · " + periodName(bounds);
  const count = scope.filter(({ plan }) => active(end ? plan.live : plan.draft)).length;
  const action = end ? "End plan" : "Discard draft";
  return form(action + "?", name, notice(end ?
    "This returns the player to the club menu and removes this plan’s draft. Messages and other plans are kept." :
    "This removes the unsent changes. Published meals stay available to the player.") +
    (count > 1 ? hint("Weeks with personal meals affected · " + count) : ""), action, end ? "endYes" : "discardYes");
}
