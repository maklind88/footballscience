import { isSessionPlannerWarmUpBlock } from "../session-planner/session-planner-medical-block-rules.mjs";
import { blockMinutes } from "./periodization-day-details.mjs";
import { isTeamTraining, trainingSlot } from "./periodization-plan-check.mjs";
import { isTrainingDay } from "./periodization-reuse.mjs";

function clock(minutes) {
  return [Math.floor(minutes / 60), minutes % 60].map(value => String(value).padStart(2, "0")).join(":");
}

// There is no event ID on a date's plan. Only infer consecutive starts if
// the complete ordered plan accounts for the entire, unambiguous training slot.
function sessionTiming(day, events, session, rows) {
  if (!isTrainingDay(day) || !session?.blocks?.length || events.some(event => event.type === "match")) return null;
  const training = events.filter(isTeamTraining);
  const slot = training.length === 1 && trainingSlot(training[0].time);
  if (!slot) return null;
  const blocks = session.blocks;
  const warmUp = isSessionPlannerWarmUpBlock(blocks[0]) ? blocks[0] : null;
  const offset = warmUp ? 1 : 0;
  if (blocks.length !== rows.length + offset || (warmUp && !blockMinutes(warmUp))) return null;
  if (rows.some((row, i) => !row.source || !row.minutes || row.source !== blocks[i + offset] || row.number !== i + 1)) return null;

  let next = slot.start;
  const starts = [];
  for (const block of blocks) {
    const start = clock(next);
    next += blockMinutes(block);
    if (next > slot.end) return null;
    const time = String(block.time || "").trim();
    if (time && time !== start && time !== start.replace(/^0/, "")) {
      const range = trainingSlot(time);
      if (!range || clock(range.start) !== start || range.end !== next) return null;
    }
    if (block !== warmUp) starts.push(start);
  }
  return next === slot.end ? { starts, end: clock(slot.end) } : null;
}

export function renderSessionOrder({ day, events, session, rows, escape }) {
  if (!rows.length) return "";
  const timing = sessionTiming(day, events, session, rows);
  const minutes = rows.every(row => row.minutes) ? rows.reduce((sum, row) => sum + row.minutes, 0) : 0;
  const summary = [
    timing && timing.starts[0] + " – " + timing.end,
    minutes && minutes + " min",
  ].filter(Boolean).join(" · ");
  const allPlanned = rows.every(row => row.source);
  const mixed = !allPlanned && rows.some(row => row.source);
  const source = allPlanned ? "Session Planner" : "Periodization";
  return `
    <section class="periodization-view-section pv-blocks">
      <h3>Session plan${summary ? `<small>${summary}</small>` : ""}</h3>
      <ol class="pv-order${timing ? " has-times" : ""}" role="list">
        ${rows.map(({ number, title, minutes, source }, index) => `
          <li>
            ${timing ? `<time datetime="${timing.starts[index]}">${timing.starts[index]}</time>` : ""}
            <span>Block ${number}</span>
            <strong>${escape(title)}${mixed ? `<small>${source ? "Session Planner" : "Periodization"}</small>` : ""}</strong>
            ${minutes ? `<small>${minutes} min</small>` : ""}
          </li>`).join("")}
      </ol>
      ${mixed ? "" : `<small class="pv-source">${source} · ${rows.length} ${rows.length === 1 ? "block" : "blocks"}</small>`}
    </section>
  `;
}
