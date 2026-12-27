import { dateLabel, isValidDate, shiftDate, weekDates } from "./performance-overview.mjs";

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
      entry = { key, ...result, through };
      request = null;
      render();
    };
    read(from, through, controller.signal).then(update, () => update({ status: "unavailable" }));
    return entry;
  }

  // Read only weekly aggregates on explicit request. Navigation and scope changes abort both reads.
  async function findLatest(today, open) {
    if (request || entry?.status !== "ready" || entry.all?.activities) return;
    const through = entry.through < today ? entry.through : today;
    const from = shiftDate(through, -364);
    const controller = new AbortController();
    request = controller;
    entry.search = "loading";
    render();
    let result;
    try {
      result = await read(from, through, controller.signal);
    } catch {
      result = { status: "unavailable" };
    }
    if (controller.signal.aborted) return;
    request = null;
    const earliest = weekDates(from)[0];
    const latest = result.status === "ready" && result.weeks?.map(item => item.activities > 0 && item.week)
      .filter(week => week && isValidDate(week) && week >= earliest && week <= through)
      .sort().at(-1);
    if (latest) {
      const end = shiftDate(latest, 6);
      open(end < through ? end : through);
      return;
    }
    entry.search = result.status === "ready" ? "empty" : "unavailable";
    entry.searchEnd = through;
    render();
  }

  return { getRange, findLatest, reset };
}

function quantity(result, unit, divisor) {
  if (!Number.isFinite(result?.average)) return "—";
  return number.format(result.average / divisor) + (unit ? " " + unit : "");
}

function value(result, unit, divisor) {
  return !Number.isFinite(result?.average) ? "—" :
    `${quantity(result, unit, divisor)}<small>${result.players} ${result.players === 1 ? "player" : "players"}</small>`;
}

function weeklyTrend(gps, from, through, metric, enabled) {
  const [key, name, unit, divisor] = metric;
  const result = gps.all.metrics[key];
  const description = key === "distance" ? "distance" : name;
  const byWeek = new Map(gps.weeks.map(item => [item.week, item.metrics[key]]));
  const largest = Math.max(0, ...gps.weeks.map(row => row.metrics[key]?.average || 0));
  const bars = [];
  const labels = [];
  const showValues = through <= shiftDate(from, 27);
  for (let monday = weekDates(from)[0]; monday <= through; monday = shiftDate(monday, 7)) {
    const data = byWeek.get(monday);
    const start = monday < from ? from : monday;
    const end = shiftDate(monday, 6) > through ? through : shiftDate(monday, 6);
    const label = `${dateLabel(start)} – ${dateLabel(end)}`;
    if (showValues) labels.push(`<time datetime="${start}">${dateLabel(start, { day: "numeric", month: "short" })}</time>`);
    if (!Number.isFinite(data?.average)) {
      bars.push(`<span data-gap title="${label} · No linked ${description}" aria-label="${label} · No linked ${description}"></span>`);
      continue;
    }
    const detail = `${label} · ${quantity(data, unit, divisor)} · ${data.players} measured`;
    const height = largest ? (100 * data.average) / largest : 0;
    const tag = enabled ? "button" : "span";
    const attrs = enabled ? `type="button" data-pr-action="open-week" data-pr-value="${start}"` : "";
    bars.push(`<${tag} ${attrs} aria-label="${enabled ? "Open Team week · " : ""}${detail}" title="${detail}">
      <i style="height:${height}%"${height === 0 ? " data-zero" : ""}>${showValues ? `<b>${number.format(data.average / divisor)}</b>` : ""}</i></${tag}>`);
  }
  const title = `Weekly ${description} per measured player`;
  if (bars.length === 1) {
    return `<div class="pr-trend pr-analysis-single" aria-label="${title}">
      ${enabled ? `<button type="button" class="pr-link" data-pr-action="open-week" data-pr-value="${from}"
        aria-label="Open Team week · ${dateLabel(from)} · ${quantity(result, unit, divisor)}">Open Team week ›</button>` : ""}
    </div>`;
  }
  return `<div class="pr-trend">
    <div class="pr-trend-key"><span>${title}</span><span>${showValues ? unit : quantity({average:largest}, unit, divisor)}</span></div>
    <div class="pr-room-trend"${showValues ? " data-values" : ""}>${bars.join("")}</div>
    ${showValues ? `<div class="pr-analysis-axis">${labels.join("")}</div>`
      : `<div class="pr-trend-key"><span>${dateLabel(from)}</span><span>${dateLabel(through)}</span></div>`}
  </div>`;
}

function renderWeekly(weeks, from, through, columns) {
  return `<details class="pr-analysis-weeks">
    <summary>Weekly breakdown <span>· ${weeks.length} measured ${weeks.length === 1 ? "week" : "weeks"}</span></summary>
    <div class="pr-table-wrap" tabindex="0" role="region" aria-label="Scrollable weekly GPS averages">
      <table class="pr-table" aria-label="Weekly GPS averages"><thead><tr><th scope="col">Week</th><th scope="col">Sessions</th>
        ${columns.map(([, label]) => `<th scope="col">${label}</th>`).join("")}</tr></thead>
        <tbody>${[...weeks].sort((a,b) => b.week.localeCompare(a.week)).map(({ week, activities, metrics }) => {
          const start = week < from ? from : week;
          const sunday = shiftDate(week, 6);
          const finish = sunday > through ? through : sunday;
          return `<tr><th scope="row">${dateLabel(start)} – ${dateLabel(finish)}</th><td>${activities}</td>
            ${columns.map(([key, , unit, divisor]) => `<td>${value(metrics[key], unit, divisor)}</td>`).join("")}</tr>`;
        }).join("")}</tbody></table>
    </div></details>`;
}

function periodTable(gps, columns, selected) {
  const split = gps.training.activities && gps.matches.activities;
  const segments = [[gps.all, "All activity"], [gps.training, "Training / recovery"], [gps.matches, "Matches"]];
  const group = gps.training.activities ? "Training / recovery" : "Matches";
  const heads = split ? segments.map(([,label]) => `<th scope="col">${label}</th>`).join("")
    : `<th scope="col">${group}</th><th scope="col">Players measured</th>`;
  function cells(key, unit, divisor) {
    if (split) return segments.map(([section]) => `<td>${value(section.metrics[key], unit, divisor)}</td>`).join("");
    const result = gps.all.metrics[key];
    return `<td>${quantity(result, unit, divisor)}</td>
      <td><span class="pr-analysis-count">${result.players} / ${gps.rosterSize}
        <span aria-hidden="true"><i style="width:${100 * result.players / Math.max(1, gps.rosterSize)}%"></i></span>
      </span></td>`;
  }
  return `<div class="pr-table-wrap" tabindex="0" role="region" aria-label="Scrollable GPS range averages">
    <table class="pr-table" aria-label="GPS averages per measured player"><thead><tr>
      <th scope="col">Per player</th>${heads}
      </tr></thead><tbody>${columns.map(([key, label, unit, divisor]) => `<tr${key === selected ? " data-selected" : ""}>
        <th scope="row">${label}</th>${cells(key, unit, divisor)}
      </tr>`).join("")}</tbody></table>
  </div>`;
}

export function renderGpsRange(gps, { from, through }, selected, enabled) {
  const columns = measures.filter(([key]) => Number.isFinite(gps.all.metrics[key]?.average));
  const coverage = `<p class="pr-analysis-coverage">${gps.all.activities} of ${gps.scheduled} scheduled activities measured ·
    ${gps.all.players} of ${gps.rosterSize} squad players</p>`;
  if (!columns.length) return `${coverage}<p>No comparable GPS metrics in this period.</p>`;
  const metric = columns.find(([key]) => key === selected) || columns[0];
  const [key, , unit, divisor] = metric;
  const current = gps.all.metrics[key];
  return `<section class="pr-gps-range">
    <div class="pr-analysis-reading"><div>
      <label><span class="pr-visually-hidden">Weekly trend</span><select data-pr-trend data-pr-focus="weekly-trend">
        ${columns.map(([id,label]) => `<option value="${id}"${id === key ? " selected" : ""}>${label}</option>`).join("")}
      </select></label>
      <strong>${quantity(current, unit, divisor)}</strong>
      <small>${key === "maxSpeed" ? "Average peak" : "Period average"} · ${current.players} measured ${current.players === 1 ? "player" : "players"}</small>
    </div>${weeklyTrend(gps, from, through, metric, enabled)}</div>
    ${coverage}
    ${periodTable(gps, columns, key)}
    ${from !== weekDates(through)[0] ? renderWeekly(gps.weeks, from, through, columns) : ""}
    <details class="pr-analysis-notes"><summary>How to read the figures</summary>
      <p>Each column averages player totals for the selected dates. Peak speed uses each player’s maximum.
      Only players with measurements for that metric count. HSR and sprint require matching zones. GPS time is device time.</p>
      <p>Weeks start on Monday. The first and last week may be partial. A dash means no measurement.
      ${enabled ? "Select a bar to open the full week." : ""}</p>
    </details>
  </section>`;
}
