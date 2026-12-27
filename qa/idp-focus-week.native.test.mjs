import assert from "node:assert/strict";
import test from "node:test";
import { renderFocusWeek } from "../src/modules/idp/idp-focus-week.mjs";

const today = "2026-12-17";
const goal = {
  id: "g1", title: "Dribble 1v1", goalRole: "supporting", status: "active",
  cadence: "weekly", playerTracksAttempts: true, currentValue: 8, targetValue: 10,
};
const report = { goalId: goal.id, weekStart: "2026-12-14", weekEnd: "2026-12-20", target: 10, total: 6 };

test("Main focus shows the actual reporting period, player attempts and a separate dated coach entry", () => {
  const detail = {
    playerGoalAttempts: [{ ...report, goalId: "other", total: 100 }, report],
    goalCheckins: [
      { goalId: "other", value: 45, checkinOn: "2026-12-16" },
      { goalId: goal.id, value: 40, entrySource: "player_attempts", checkinOn: "2026-12-10" },
      { goalId: goal.id, value: 2, checkinOn: "2026-12-06" },
      { goalId: goal.id, value: 1, checkinOn: "2026-12-02" },
    ],
  };
  const html = renderFocusWeek([goal], { detail, today, canEdit: true });
  assert.match(html, /This week/);
  assert.match(html, /14\s*–\s*20 Dec/);
  assert.match(html, /<strong>6<\/strong> \/ 10 attempts/);
  assert.equal(html.match(/class="is-filled"/g).length, 6);
  assert.match(html, /data-idp-goal-checkin="g1"/);
  assert.match(html, /6 Dec<\/time>/);
  assert.match(html, /<strong>2 attempts<\/strong>/);
  assert.doesNotMatch(html, /40 attempts|45 attempts|8 attempts/);
});

test("Zero, missing and above-target reports stay distinct and the meter has bounded size", () => {
  const render = (item) => renderFocusWeek([goal], { detail: { playerGoalAttempts: item ? [item] : [] }, today });
  assert.match(render({ ...report, total: 0 }), /aria-valuenow="0"/);
  assert.doesNotMatch(render(null), /role="meter"|Player reported|data-idp-goal-checkin/);
  assert.match(render(null), /Player report unavailable/);
  const over = render({ ...report, total: 12 });
  assert.match(over, /aria-valuenow="10".*aria-valuetext="12 of 10 attempts"/);
  assert.match(over, /None yet/);
  assert.doesNotMatch(over, /data-idp-goal-checkin/);
  const many = render({ ...report, target: 9999, total: 100 });
  assert.match(many, /aria-valuemax="9999"/);
  assert.ok(many.length < 2500);
});

test("The week row is omitted without an active linked goal", () => {
  const inactive = ["achieved", "paused", "archived", "draft"].map((status) => ({ ...goal, status }));
  const detail = { playerGoalAttempts: [report] };
  assert.equal(renderFocusWeek([], { detail }), "");
  assert.equal(renderFocusWeek(inactive, { detail, canEdit: true }), "");
});

test("Overview keeps each focus's goals, player totals and latest staff check-in in the supplied order", () => {
  const focuses = [{ id: "a", title: "Attack" }, { id: "b", title: "Receive & turn" }];
  const goals = Object.freeze([
    { ...goal, focusId: "a", status: "at_risk" },
    { ...goal, id: "skip", title: "Finished", focusId: "a", status: "achieved" },
    { ...goal, id: "g2", focusId: "b", title: "First touch", goalRole: "primary", unit: "attempts" },
  ]);
  const detail = {
    focuses,
    playerGoalAttempts: [{ ...report, goalId: "g2", total: 3, target: 8 }, report],
    goalCheckins: [
      { goalId: "g2", value: 3, checkinOn: "2026-12-12" },
      { goalId: "g1", value: 4, checkinOn: "2026-12-14" },
      { goalId: "g2", value: 1, checkinOn: "2026-12-13" },
      { goalId: "g2", value: 9, entrySource: "player_attempts", checkinOn: "2026-12-15" },
    ],
  };
  const html = renderFocusWeek(goals, { detail, canEdit: true, today });
  const [header, main, supporting, extra] = html.split('class="idp-week-goal"');
  assert.equal(extra, undefined);
  assert.doesNotMatch(html, /Finished|9 attempts|3 attempts/);
  assert.match(header, /This week[\s\S]+Player reported[\s\S]+Last coach check-in/);
  assert.equal(html.match(/This week/g).length, 1);
  assert.match(main, /Attack/);
  assert.match(main, /data-idp-profile-linked="goal" data-focus-id="a">Dribble 1v1/);
  assert.match(main, /aria-valuetext="6 of 10 attempts"/);
  assert.match(main, /data-idp-goal-checkin="g1"/);
  assert.match(main, /<strong>4 attempts<\/strong>/);
  assert.match(supporting, /Receive &amp; turn/);
  assert.match(supporting, /data-idp-profile-linked="goal" data-focus-id="b">First touch/);
  assert.match(supporting, /aria-valuetext="3 of 8 attempts"/);
  assert.match(supporting, /data-idp-goal-checkin="g2"/);
  assert.match(supporting, /<strong>1 attempt<\/strong>/);
  assert.match(supporting, /13 Dec<\/time>/);
  const scoped = renderFocusWeek([goals[2]], { detail, today });
  assert.match(scoped, /First touch/);
  assert.doesNotMatch(scoped, /Attack|Dribble|6 of 10|data-idp-goal-checkin/);
});

test("Mixed reporting periods and unavailable reports cannot label a different goal as current", () => {
  const goals = [goal, { ...goal, id: "old" }, { ...goal, id: "missing" }, { ...goal, id: "staff", playerTracksAttempts: false }];
  const detail = { playerGoalAttempts: [
    report,
    { ...report, goalId: "old", weekStart: "2025-12-15", weekEnd: "2025-12-21" },
    { ...report, goalId: "missing", total: -1 },
  ] };
  const [head, first, old, missing, staff] = renderFocusWeek(goals, { detail, today }).split('class="idp-week-goal"');
  assert.doesNotMatch(head, /Player reported|This week/);
  assert.match(first, /This week/);
  assert.match(old, /Dec 2025/);
  assert.doesNotMatch(old, /This week/);
  assert.match(missing, /Player report unavailable/);
  assert.doesNotMatch(missing, /role="meter"|Player reported/);
  assert.match(staff, /Now <b>8<\/b>/);
  assert.doesNotMatch(staff, /Player reported|This week/);
});

test("Coach-only goals use IDP's existing progress calculation, units and escaped labels", () => {
  const other = { id: "g2", title: "Reduce <time>", unit: "s", baselineValue: 10, targetValue: 4, currentValue: 7 };
  const html = renderFocusWeek([other], { detail: { playerGoalAttempts: [report] } });
  assert.match(html, /Reduce &lt;time&gt;/);
  assert.match(html, /aria-valuenow="50"/);
  assert.match(html, /7 s/);
  assert.doesNotMatch(html, /This week|Player reported|attempts|data-idp-goal-checkin/);
});
