import { dateLabel, shiftDate, weekDates } from "./performance-overview.mjs";

const measures = [
  ["distance", "Distance", "km", 1000],
  ["hml", "HML", "m", 1],
  ["hsr", "High-speed running", "m", 1],
  ["sprint", "Sprint distance", "m", 1],
  ["gpsMinutes", "GPS time", "min", 1],
  ["accelerations", "Accelerations", "", 1],
  ["decelerations", "Decelerations", "", 1],
  ["maxSpeed", "Peak speed", "km/h", 1],
];
const number = new Intl.NumberFormat("en-GB", { maximumFractionDigits: 2 });

export function createGpsRange(read, render) {
  let request;
  let entry;

  function reset() {
    request?.abort();
    request = null;
    entry = null;
  }

  function getRange({ from, through }) {
    const key = `${from}/${through}`;
    if (entry?.key === key) return entry;
    reset();
    const controller = new AbortController();
    request = controller;
    entry = { key, status: "loading" };
    const update = (result) => {
      if (controller.signal.aborted) return;
      entry = { key, ...result };
      request = null;
      render();
    };
    read(from, through, controller.signal).then(update, () => update({ status: "unavailable" }));
    return entry;
  }

  return { getRange, reset };
}

function value(result, unit, divisor) {
  return Number.isFinite(result?.average)
    ? `${number.format(result.average / divisor)}${unit ? ` ${unit}` : ""}<small> · ${result.players} measured</small>`
    : "—";
}

function weeklyTrend(weeks, from, through, selected) {
  const [key, name, unit, divisor] = measures.find(([key]) => key === selected) || measures[0];
  const description = key === "distance" ? "distance" : name;
  const byWeek = new Map(weeks.map(item => [item.week, item.metrics[key]]));
  const largest = Math.max(0, ...weeks.map(row => row.metrics[key]?.average || 0));
  const bars = [];
  for (let monday = weekDates(from)[0]; monday <= through; monday = shiftDate(monday, 7)) {
    const data = byWeek.get(monday);
    const start = monday < from ? from : monday;
    const end = shiftDate(monday, 6) > through ? through : shiftDate(monday, 6);
    const label = `${dateLabel(start)} – ${dateLabel(end)}`;
    if (!Number.isFinite(data?.average)) {
      bars.push(`<span data-gap title="${label} · No linked ${description}" aria-label="${label} · No linked ${description}"></span>`);
      continue;
    }
    const detail = `${label} · ${number.format(data.average / divisor)} ${unit} · ${data.players} players`;
    bars.push(`<button type="button" aria-label="Open Team week · ${detail}" title="${detail}"
      data-pr-action="open-week" data-pr-value="${start}"><i style="height:${data.average / Math.max(1, largest) * 100}%"></i></button>`);
  }
  return `<div class="pr-trend">
    <div class="pr-trend-key"><strong>Weekly ${description} per measured player</strong><span>${number.format(largest / divisor)} ${unit}</span></div>
    <div class="pr-room-trend">${bars.join("")}</div>
    <div class="pr-trend-key"><span>${dateLabel(from)}</span><span>${dateLabel(through)}</span></div>
    <p class="pr-footnote">Select a bar to open Team week. Dashes mark missing weeks. Only days within the selected range count.</p>
  </div>`;
}

function renderWeekly(weeks, from, through) {
  return `<details class="pr-review-day-plan">
    <summary>Weekly breakdown <span>· ${weeks.length} measured weeks</span></summary>
    <div class="pr-table-wrap" tabindex="0" role="region" aria-label="Scrollable weekly GPS averages">
      <table class="pr-table" aria-label="Weekly GPS averages"><thead><tr><th scope="col">Week</th><th scope="col">Passes measured</th>
        ${measures.map(([, label]) => `<th scope="col">${label}</th>`).join("")}</tr></thead>
        <tbody>${weeks.map(({ week, activities, metrics }) => {
          const start = week < from ? from : week;
          const sunday = shiftDate(week, 6);
          const finish = sunday > through ? through : sunday;
          return `<tr><th scope="row">${dateLabel(start)} – ${dateLabel(finish)}</th><td>${activities}</td>
            ${measures.map(([key, , unit, divisor]) => `<td>${value(metrics[key], unit, divisor)}</td>`).join("")}</tr>`;
        }).join("")}</tbody></table>
    </div></details>`;
}

export function renderGpsRange(gps, { from, through }, selected = "distance") {
  if (!gps) return "";
  const messages = {
    loading: "Loading GPS load…",
    unavailable: "GPS load is temporarily unavailable.",
    "not-connected": "GPS is not connected for this team.",
    ready: "No verified GPS linked to Schedule in this period.",
  };
  const hasMeasurements = gps.status === "ready" && gps.all.activities > 0;
  return `<section class="pr-gps-range">
    <h3>Measured GPS load</h3>
    ${hasMeasurements ? `<p class="pr-footnote">${gps.all.activities} of ${gps.scheduled} scheduled activities measured ·
      ${gps.all.players} of ${gps.rosterSize} current Squad players measured</p>
      <label class="pr-plan-select">Weekly trend <select data-pr-trend data-pr-focus="weekly-trend">${measures.map(([id,label]) =>
        `<option value="${id}"${id===selected ? " selected" : ""}>${label}</option>`).join("")}</select></label>
      ${weeklyTrend(gps.weeks, from, through, selected)}
      <div class="pr-table-wrap" tabindex="0" role="region" aria-label="Scrollable GPS range averages">
        <table class="pr-table" aria-label="GPS averages per measured player"><thead>
          <tr><th scope="col">Metric</th><th scope="col">All activity</th><th scope="col">Training / recovery</th><th scope="col">Matches</th></tr>
        </thead><tbody>${measures.map(([key, label, unit, divisor]) => `<tr><th scope="row">${label}</th>
          ${[gps.all, gps.training, gps.matches].map(({ metrics }) => `<td>${value(metrics[key], unit, divisor)}</td>`).join("")}</tr>`).join("")}</tbody></table>
      </div>
      <p class="pr-footnote">Values are averages of each measured player’s total for the period. Peak speed averages each player’s highest speed.
        HSR and sprint use matching zones. GPS time is device time. — means missing.</p>
      ${renderWeekly(gps.weeks, from, through)}`
    : `<p class="pr-placeholder" role="status">${messages[gps.status]}</p>`}
    ${gps.status === "unavailable" ? '<button type="button" class="pr-link" data-pr-action="gps-range-retry">Try again</button>' : ""}
  </section>`;
}
