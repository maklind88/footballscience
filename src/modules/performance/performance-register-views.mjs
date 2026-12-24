import { protocols, sources, columns, entryIdentity, staged, blockVersion } from "./performance-intake.mjs";
import { individualSessionLoad } from "./performance-internal-load.mjs";
import { positionGroup } from "./performance-squad-roster.mjs";

export const esc = (value) =>
  String(value ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
export const options = (entries, selected) =>
  entries
    .map(([key, label]) => `<option value="${esc(key)}"${selected === key ? " selected" : ""}>${esc(label)}</option>`)
    .join("");
const select = (name, entries, label, selected) =>
  `<label>${label}<select name="${name}" required>${options(entries, selected)}</select></label>`;
const input = (name, label, optional = false) =>
  `<label>${label}<input name="${name}" ${
    ["protocol", "zoneSet", "intervalId"].includes(name) ? 'maxlength="80"' : 'inputmode="decimal"'
  } ${optional ? "" : "required"}></label>`;
export function table(headings, rows) {
  return `<div class="pr-table-wrap" tabindex="0"><table class="pr-table"><thead><tr>${headings.map((h) => `<th scope="col">${h}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((row) => `<tr>${row.map((v) => `<td>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
const personOptions = (players) => players.map((p) => [p.id, p.name]);
const sessionLabel = (a) => [a.date, a.time, a.title || a.type].filter(Boolean).join(" · ");
const fmt = (n) => (Number.isFinite(n) ? Number(n.toFixed(2)) : "—");
const source = (r) => esc(r.source) + " · v" + r.revision;
function manual(ctx, kind) {
  const { scope, blocks, date, playerId, players } = ctx;
  const sessions = [...scope.activities.values()].filter((a) => kind !== "drill" || a.type !== "match");
  const player = select("playerId", [["", "Choose player"], ...personOptions(players)], "Squad player", playerId);
  if (kind === "test")
    return (
      player +
      select(
        "date",
        [...scope.dates].filter((d) => d <= scope.today).map((d) => [d, d]),
        "Test date",
        date,
      ) +
      select(
        "test",
        Object.entries(protocols).map(([k, [title, unit]]) => [k, title + " (" + unit + ")"]),
        "Test",
      ) +
      input("protocol", "Protocol & device") +
      select(
        "side",
        [
          ["both", "Both"],
          ["left", "Left"],
          ["right", "Right"],
        ],
        "Side",
      ) +
      input("value", "Result") +
      input("trial2", "Trial 2", true) +
      input("trial3", "Trial 3", true) +
      select(
        "selection",
        [
          ["mean", "Mean"],
          ["best", "Best"],
        ],
        "Multiple trials",
      )
    );
  const session = select(
    "activityId",
    [["", "Choose activity"], ...sessions.map((a) => [a.id, sessionLabel(a)])],
    "Schedule activity",
    sessions.filter((a) => a.date === date).length === 1 ? sessions.find((a) => a.date === date).id : "",
  );
  if (kind === "exposure") return player + session + input("minutes", "Minutes participated");
  const block =
    kind !== "drill"
      ? ""
      : select(
          "block",
          [["", "Choose block"], ...blocks.map((b, i) => [String(i), b.date + " · " + b.title])],
          "Session Planner block",
        ) +
        input("intervalId", "Repeat ID (optional)", true) +
        input("startSec", "Start (s)") +
        input("endSec", "End (s)");
  return (
    player +
    session +
    block +
    input("distanceM", "Distance (m)") +
    [
      ["gpsMinutes", "GPS time (min)"],
      ["hmlM", "HML (m)"],
      ["hsrM", "HSR (m)"],
      ["sprintM", "Sprint (m)"],
      ["maxKmh", "Top speed (km/h)"],
      ["accelerations", "Accelerations"],
      ["decelerations", "Decelerations"],
      ["zoneSet", "Zone reference"],
    ]
      .map(([k, label]) => input(k, label, true))
      .join("")
  );
}

export function entryView(ctx, kind, mode) {
  const names = Object.entries(sources).map(([id, v]) => [id, v.name]);
  const ids = ctx.players.map((p) => [esc(p.name), esc(p.id)]);
  for (const a of ctx.scope.activities.values()) ids.push([esc(sessionLabel(a)), esc(a.id)]);
  for (const b of ctx.blocks) ids.push([esc(b.title), esc(b.blockId) + " / " + esc(b.exerciseId)]);
  const manualMode = mode === "manual";
  const missing = !ctx.players.length
    ? "No active Squad players."
    : kind === "drill" && !ctx.blocks.length
      ? "Link a library exercise to a saved Session Planner block."
      : kind !== "test" && !ctx.scope.activities.size
        ? "No scheduled sessions this week."
        : "";
  return `<header><h2>Add data</h2>${select("kind", names, "Record", kind)}
    ${select(
      "mode",
      [
        ["manual", "Enter in FS"],
        ["file", "From file"],
        ["paste", "Paste rows"],
        ["batch", "Check multiple files"],
      ],
      "Source",
      mode,
    )}</header>
    ${staged(kind) ? "<p>Review only. No change to approved GPS or Team week. A zone label alone cannot verify a speed threshold.</p>" : ""}
    ${kind === "drill" ? "<p>Use elapsed seconds from the start of the session. Give each repeat in a block its own stable ID. Keep the ID when correcting a repeat.</p>" : ""}
    ${missing ? `<p>${missing}</p>` : ""}
    <form autocomplete="off">
    ${
      manualMode
        ? `<div class="pr-fields">${manual(ctx, kind)}</div>`
        : `<p>CSV, TSV or JSON array · UTF-8 · 500 rows or 160 kB per batch. Paste a selection with headers from Excel. Use Squad IDs and ISO dates.</p>
       <details><summary>Template and IDs for this week</summary><code>${columns(kind).join(",")}</code>
       <a download="${kind}.csv" href="data:text/csv;charset=utf-8,${encodeURIComponent(columns(kind).join(",") + "\r\n")}">Download CSV header</a>
       ${
         kind === "test"
           ? "<p>" +
             Object.entries(protocols)
               .map(([key, [, unit]]) => key + " (" + unit + ")")
               .join(" · ") +
             " · side = both, left or right</p>"
           : ""
       }
       ${table(["Name or activity", "ID · block / exercise"], ids)}</details>
       ${
         mode === "batch"
           ? '<label>Files from one week<input type="file" data-input-file multiple accept=".csv,.tsv,.json,.txt" required></label><p>Local check only · up to 20 files and 2,000 rows total. Use FS IDs. Review and save each source separately.</p>'
           : mode === "file"
             ? '<label>Choose file<input type="file" data-input-file accept=".csv,.tsv,.json,.txt" required></label>'
             : '<label>Rows with headers<textarea name="raw" rows="5" spellcheck="false" required></textarea></label>'
       }
       <details><summary>Reuse a column mapping</summary>
         <label>Field mapping (.json)<input type="file" data-template accept=".json"></label>
         <p>Mappings contain column names and units only. Confirm player and session IDs for each batch.</p>
       </details>
       <div data-columns class="pr-fields"></div><div data-links class="pr-fields"></div>`
    }
    ${mode === "batch" ? "" : `<label>Source or device<input name="label" required maxlength="80" value="${manualMode ? "FS staff" : ""}"></label>`}
    ${kind === "test" ? "<p>Use the same protocol and device for follow-up. A matching player, test, side, protocol and date updates that result. Best selects the fastest sprint or highest value.</p>" : ""}
    <button class="pr-source" type="submit">Review rows</button></form><div data-preview aria-live="polite"></div>`;
}

const units = { distance: "m", hsr: "m", sprint: "m", hml: "m", gpsMinutes: "min", maxSpeed: "km/h" };
function summary(r) {
  if (r.test)
    return esc(
      protocols[r.test][0] +
        " · " +
        r.protocol +
        " · " +
        r.side +
        " · " +
        r.value +
        " " +
        r.unit +
        (r.trials?.length > 1 ? " · " + r.selection + " (" + r.trials.join(", ") + ")" : ""),
    );
  if (!r.metrics) return esc(r.minutes) + " min";
  return (
    (r.blockId
      ? esc(r.blockId) + (r.intervalId ? " / " + esc(r.intervalId) : "") + " · " + r.startSec + "–" + r.endSec + " s · "
      : "") +
    Object.entries(r.metrics)
      .map(([key, v]) => esc(key + " " + v + " " + (units[key] || "")))
      .join(" · ") +
    (r.zoneSet ? " · " + esc(r.zoneSet) : "")
  );
}
export function previewRows(ctx, batch, earlier) {
  const known = new Map(earlier.map((r) => [entryIdentity(r), r]));
  const rows = batch.items.map((r) => {
    const saved = known.get(entryIdentity(r));
    return [
      r.row,
      esc(ctx.names.get(r.playerId)),
      r.activityId ? esc(sessionLabel(ctx.scope.activities.get(r.activityId))) : r.date,
      summary(r),
      saved ? summary(saved) : "—",
    ];
  });
  return `<h3>${batch.count - batch.issues.length} of ${batch.count} rows validated</h3>
    ${
      batch.issues.length
        ? `<p role="alert">Nothing saved. ${batch.issues.length} issues</p><ol>${batch.issues
            .map((issue) => `<li>Row ${issue.row} · ${esc(issue.message)}</li>`)
            .join("")}</ol>`
        : ""
    }
    ${rows.length ? table(["Row", "Player", "Date or activity", "Proposed", "Existing"], rows) : ""}
    ${batch.items.some((r) => known.has(entryIdentity(r))) ? "<p>Matching records found. Changes keep earlier revisions. Identical results are skipped.</p>" : ""}`;
}

export function filters(ctx, kind, selection) {
  const positions = [...new Set(ctx.players.map(positionGroup).filter(Boolean))];
  const players = ctx.players.filter((p) => !selection.group || positionGroup(p) === selection.group);
  return `<header><h2>${kind === "test" ? "Physical Testing" : kind === "exposure" ? "Participation & session RPE" : "Drill intervals"}</h2>
    ${
      kind === "test"
        ? select(
            "weeks",
            [
              ["1", "Week"],
              ["4", "4 weeks"],
              ["13", "13 weeks"],
            ],
            "Period",
            selection.weeks,
          )
        : ""
    }
    ${select("group", [["", "All positions"], ...positions.map((n) => [n, n])], "Unit", selection.group)}
    ${select("player", [["", "All players"], ...personOptions(players)], "Player", selection.player)}
    <button type="button" class="pr-source" data-add="${kind}">Add ${sources[kind].name.toLowerCase()} ›</button></header>`;
}

export function results(ctx, kind, items, selection = {}, history = false) {
  const ids = new Set(
    ctx.players
      .filter(
        (p) =>
          (!selection.group || positionGroup(p) === selection.group) && (!selection.player || p.id === selection.player),
      )
      .map((p) => p.id),
  );
  const rows = items.filter((r) => ids.has(r.playerId));
  const name = (r) => esc(ctx.names.get(r.playerId));
  if (history)
    return table(
      ["Player", "Date", "Source", "Status", "Record", "Received"],
      rows.map((r) => [
        name(r),
        r.date,
        source(r),
        r.current ? "Current" : "Superseded",
        summary(r),
        esc(r.receivedAt?.slice(0, 16)),
      ]),
    );
  if (kind === "exposure") return participation(ctx, ids, rows);
  if (!rows.length) return "<p>No records in this selection.</p>";
  if (kind === "test") {
    const grouped = new Map();
    for (const r of rows) {
      const id = JSON.stringify([
        r.playerId,
        r.test,
        r.protocol,
        r.side,
        r.unit,
        r.selection || "single",
        r.trials?.length || 1,
      ]);
      const series = grouped.get(id) || [];
      series.push(r);
      grouped.set(id, series);
    }
    return (
      "<p>Change from the previous test with the same protocol, device, side, trial count, selection and unit.</p>" +
      table(
        ["Player", "Test", "Protocol", "Side", "Selection", "Date", "Result", "Change", "Tests", "Source"],
        [...grouped.values()].map((series) => {
          const [r, prior] = series.sort((a, b) => b.date.localeCompare(a.date));
          return [
            name(r),
            esc(protocols[r.test][0]),
            esc(r.protocol),
            esc(r.side),
            esc((r.selection || "single") + " · " + (r.trials?.length || 1)),
            r.date,
            r.value + " " + esc(r.unit),
            prior ? fmt(r.value - prior.value) + " " + esc(r.unit) : "—",
            series.length,
            source(r),
          ];
        }),
      ) +
      `<details><summary>All results · ${rows.length}</summary>${table(
        ["Player", "Date", "Result", "Source"],
        rows.map((r) => [name(r), r.date, summary(r), source(r)]),
      )}</details>`
    );
  }
  const blocks = new Map();
  const detail = rows.map((r) => {
    const block =
      r.blockId &&
      ctx.blocks.find(
        (b) =>
          b.date === r.date &&
          b.blockId === r.blockId &&
          b.exerciseId === r.exerciseId &&
          (!r.blockVersion ||
            (blockVersion(b).revision === r.blockVersion.revision && blockVersion(b).minutes === r.blockVersion.minutes)),
      );
    const pace = r.blockId ? (r.metrics.distance * 60) / (r.endSec - r.startSec) : null;
    if (block) {
      const k = JSON.stringify([r.activityId, r.blockId]);
      const group = blocks.get(k) || { block, activityId: r.activityId, participants: new Map(), repeats: 0 };
      const member = group.participants.get(r.playerId) || { seconds: 0, distance: 0 };
      member.seconds += r.endSec - r.startSec;
      member.distance += r.metrics.distance;
      group.participants.set(r.playerId, member);
      group.repeats++;
      blocks.set(k, group);
    }
    return [
      name(r),
      r.date,
      esc(ctx.scope.activities.get(r.activityId)?.title || r.activityId),
      (block ? esc(block.title) + " · " + fmt(pace) + " m/min · " : r.blockId ? "Check block · " : "") + summary(r),
      source(r),
    ];
  });
  const mean = (list, key) => fmt(list.reduce((n, r) => n + r[key], 0) / list.length);
  return (
    (blocks.size
      ? table(
          ["Exercise · for review", "Activity", "Players", "Intervals", "Avg m", "Avg m/min"],
          [...blocks.values()].map(({ block, participants, repeats, activityId }) => {
            const players = [...participants.values()].map((p) => ({ ...p, pace: (p.distance * 60) / p.seconds }));
            return [
              esc(block.title),
              esc(sessionLabel(ctx.scope.activities.get(activityId))),
              players.length,
              repeats,
              mean(players, "distance"),
              mean(players, "pace"),
            ];
          }),
        ) +
        "<p>Within each block, add measured intervals per player. Average each player's total distance and speed with equal weight.</p>"
      : "") + table(["Player", "Date", "Activity", "Review only", "Source"], detail)
  );
}

function participation(ctx, ids, rows) {
  const lookup = new Map(rows.map((r) => [entryIdentity(r), r]));
  const data = ctx.checkins;
  const ratings = new Map((data?.rpe || []).map((r) => [JSON.stringify([r.activityId, r.playerId]), r.rating]));
  const details = [],
    totals = [];
  const weekly = new Map([...ids].map((id) => [id, { time: 0, reported: 0, sessions: 0, paired: 0, total: 0 }]));
  for (const a of ctx.scope.activities.values()) {
    const paired = [];
    for (const playerId of ids) {
      const r = lookup.get(entryIdentity({ playerId, activityId: a.id, date: a.date }));
      const rating = ratings.get(JSON.stringify([a.id, playerId]));
      const load = individualSessionLoad(rating, r?.minutes);
      const player = weekly.get(playerId);
      if (r) {
        player.time += r.minutes;
        player.reported++;
      }
      if (r?.minutes > 0 || (!r && Number.isInteger(rating))) player.sessions++;
      if (load != null) {
        paired.push(load);
        player.paired++;
        player.total += load;
      }
      if (r || Number.isInteger(rating))
        details.push([
          esc(ctx.names.get(playerId)),
          esc(sessionLabel(a)),
          r?.minutes ?? "—",
          rating ?? "—",
          fmt(load),
          r ? source(r) : "—",
        ]);
    }
    if (paired.length)
      totals.push([esc(sessionLabel(a)), paired.length, fmt(paired.reduce((n, v) => n + v, 0) / paired.length)]);
  }
  const weekRows = [...weekly.entries()]
    .filter(([, p]) => p.reported || p.sessions)
    .map(([id, p]) => [
      esc(ctx.names.get(id)),
      p.reported ? fmt(p.time) : "—",
      p.reported,
      p.paired + " / " + p.sessions,
      p.paired ? fmt(p.total) : "—",
    ]);
  return (
    `<p>Session RPE (AU) uses actual minutes × the player's rating. Missing pairs and zero participation are excluded. ${data?.phase !== "ready" ? "Ratings unavailable." : ""}</p>` +
    (totals.length ? table(["Session", "Paired players", "Mean AU"], totals) : "") +
    (details.length
      ? table(["Player", "Session", "Minutes", "RPE", "AU", "Source"], details)
      : "<p>No participation or ratings this week.</p>") +
    (weekRows.length
      ? `<details><summary>Player totals · recorded sessions only</summary>
      <p>Partial totals. Pairs require both minutes and RPE. Sessions with zero participation are excluded from the pair count.</p>
      ${table(["Player", "Known min", "Time entries", "Pairs / sessions", "Recorded AU"], weekRows)}</details>`
      : "")
  );
}

export function previewFiles(files, reports, connected) {
  const count = reports.filter((r) => !r.issues.length).length;
  const view = reports.map((r, i) => [
    r.file,
    esc(files[i].name),
    r.rows,
    connected ? r.existing : "—",
    r.issues.length ? "Review · " + r.issues.length : "Checked",
  ]);
  const issues = reports.flatMap((r) =>
    r.issues.map(
      (error) => "<li>File " + r.file + (error.row ? ", row " + error.row : "") + " · " + esc(error.message) + "</li>",
    ),
  );
  return `<h3>${count} of ${files.length} files checked without issues</h3>
    <p>Nothing uploaded. ${connected ? "Existing counts include both identical records and possible corrections." : "Saved records unavailable. Local files only."}</p>
    ${table(["File", "Source", "Rows", "Existing", "Result"], view)}
    ${issues.length ? "<ol>" + issues.join("") + "</ol>" : ""}`;
}
