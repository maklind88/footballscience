import { focusOptions } from "./periodization-focus.mjs";

const labels = { same: "As planned", adjusted: "Adjusted", cancelled: "Cancelled" };
const weekday = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" });
const fullDate = new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", timeZone: "UTC" });
const stamp = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
const button = (action, label, kind = "") =>
  `<button type="button" class="${kind}" data-delivery-action="${action}">${label}</button>`;
const badge = day => labels[day.review?.result.status] || (day.ready ? "Not reviewed" : "Upcoming");
const summary = result => !result ? "Unconfirmed" : result.status === "cancelled" ? "No training" :
  result.delivered.join(", ") || "No tactical sub phases";

function row(day, selected, escape) {
  const date = Date.parse(day.date);
  const label = weekday.format(date) + " " + new Date(date).getUTCDate();
  const plan = day.plan.join(", ") || "No sub phases";
  const delivered = summary(day.review?.result);
  return `<button type="button" class="pd-row" data-delivery-day="${escape(day.date)}"
    aria-label="${escape([label, day.md, badge(day), "Planned: " + plan, "Delivered: " + delivered].filter(Boolean).join(", "))}"
    aria-pressed="${selected}">
    <span><strong>${label}</strong><small>${escape(day.md)}</small></span>
    <span class="pd-wide">${escape(plan)}</span>
    <span class="pd-wide">${escape(delivered)}</span>
    <span class="pd-state pd-${day.review?.result.status || "pending"}">${badge(day)}</span>
  </button>`;
}

function adjustment(day, draft, escape) {
  const choices = [...new Set([...day.plan, ...draft])];
  const rows = choices.map((label, i) => {
    const checked = draft.includes(label);
    const hint = !day.plan.includes(label) ? "Added" : checked ? "Planned" : "Skipped";
    return `<label><input type="checkbox" data-delivery-choice="${i}" value="${escape(label)}"${checked ? " checked" : ""}>
      <span>${escape(label)}</span><small>${hint}</small></label>`;
  }).join("");
  const remaining = focusOptions.filter(o => !choices.includes(o.label));
  const additions = remaining.length ? `<select aria-label="Add delivered sub phase">
    <option value="">Add another sub phase</option>
    ${remaining.map(o => `<option>${escape(o.label)}</option>`).join("")}</select>` : "";
  const old = day.review?.result;
  const unchanged = old && old.status !== "cancelled" && draft.length === old.delivered.length &&
    draft.every(label => old.delivered.includes(label));
  return `<fieldset><legend>Which sub phases did you coach?</legend>${rows}${additions}</fieldset>
    <div class="pd-actions">
      ${unchanged ? "" : button("confirm", draft.length ? "Confirm delivery" : "Confirm no tactical sub phases", "pd-primary")}
      ${button("back", "Back")}
      ${old?.status === "cancelled" ? "" : button("cancel", "Day cancelled", "pd-muted")}
    </div>`;
}

function history(day, escape) {
  if (!day.history.length) return "";
  return `<details><summary>Review history</summary>
    ${day.history.map(item => `<div class="pd-log">
      <small>${escape(item.name)} · ${stamp.format(Date.parse(item.at))}</small>
      <span>${item.undo ? "Undo · " : ""}${item.result ? labels[item.result.status] + ": " + escape(summary(item.result)) : "Not reviewed"}</span>
    </div>`).join("")}</details>`;
}

function detail(day, view, escape) {
  const result = day.review?.result;
  const comparison = `<div class="pd-mobile">
    <div><small>Planned</small>${escape(day.plan.join(", ") || "No sub phases")}</div>
    <div><small>Delivered</small>${escape(summary(result))}</div>
  </div>`;
  if (!day.ready) return comparison + "<small>Review after the last training session.</small>";
  if (view.mode === "cancel") return `<strong>Mark the entire training day as cancelled?</strong>
    <div class="pd-actions">${button("confirmCancel", "Confirm cancellation")}${button("back", "Back")}</div>`;
  if (view.mode === "edit") return adjustment(day, view.draft, escape);
  if (!result) return comparison + `<div class="pd-actions">
    ${day.plan.length ? button("same", "As planned", "pd-primary") : ""}
    ${button("edit", day.plan.length ? "Adjusted" : "Record delivery", day.plan.length ? "" : "pd-primary")}
    ${button("cancel", "Day cancelled", "pd-muted")}</div>`;
  const skipped = day.plan.filter(label => !result.delivered.includes(label));
  const added = result.delivered.filter(label => !day.plan.includes(label));
  const diff = result.status !== "adjusted" ? "" : `<div class="pd-diff">
    ${skipped.length ? "<div><small>Skipped</small>" + escape(skipped.join(", ")) + "</div>" : ""}
    ${added.length ? "<div><small>Added</small>" + escape(added.join(", ")) + "</div>" : ""}
  </div>`;
  return comparison + diff + `<div class="pd-line"><small>${escape(day.review.name)} · ${stamp.format(Date.parse(day.review.at))}</small>
    <div class="pd-actions">${day.canUndo ? button("undo", "Undo") : ""}${button("edit", "Edit review")}</div></div>`;
}

export function renderDelivery(view, escape) {
  const { days, day } = view;
  const count = days.filter(d => d.review).length;
  return `<div class="pd-line pd-head"><strong>Tactical sub phases</strong>
      <small role="status">${count} of ${days.length} ${days.length === 1 ? "day" : "days"} reviewed</small></div>
    <div class="pd-row pd-labels"><span>Day</span><span>Planned</span><span>Delivered</span><span>Review</span></div>
    <div class="pd-list" role="group" aria-label="Training dates">${days.map(d => row(d, day === d, escape)).join("")}</div>
    <div class="pd-detail" aria-live="polite">
      <div class="pd-line"><strong>${fullDate.format(Date.parse(day.date))}${day.multiple ? " · All sessions" : ""}</strong>
        <small>${day.changed ? "Plan at first review · Plan has since changed" : day.review ? "Plan at first review" : "Current plan"}</small>
      </div>
      ${detail(day, view, escape)}
      ${history(day, escape)}
    </div>`;
}
