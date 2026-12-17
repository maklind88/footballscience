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

test("Only linked active goals are featured, with a path to Goals even if none are active", () => {
  const inactive = ["achieved", "paused", "archived", "draft"].map((status) => ({ ...goal, status }));
  const detail = { playerGoalAttempts: [report] };
  const empty = renderFocusWeek(inactive, { detail, canEdit: true });
  assert.match(empty, /data-idp-profile-view="goals"/);
  assert.doesNotMatch(empty, /Dribble|data-idp-goal-checkin|role="meter"/);
  const other = { ...goal, goalRole: "primary", title: "Tackles", id: "g2" };
  const goals = Object.freeze([other, { ...goal, status: "at_risk" }]);
  const html = renderFocusWeek(goals, { detail, today: "2027-01-04" });
  assert.match(html, /Dribble 1v1/);
  assert.match(html, /data-idp-profile-linked="goal"/);
  assert.match(html, /Dec 2026/);
  assert.doesNotMatch(html, /This week|Tackles/);
});

test("Coach-only goals use IDP's existing progress calculation, units and escaped labels", () => {
  const other = { id: "g2", title: "Reduce <time>", unit: "s", baselineValue: 10, targetValue: 4, currentValue: 7 };
  const html = renderFocusWeek([other], { detail: { playerGoalAttempts: [report] } });
  assert.match(html, /Reduce &lt;time&gt;/);
  assert.match(html, /aria-valuenow="50"/);
  assert.match(html, /7 s/);
  assert.doesNotMatch(html, /This week|Player reported|attempts|data-idp-goal-checkin/);
});
