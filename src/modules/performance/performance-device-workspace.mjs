import { assignmentRows, deviceTemplate, parseAssignmentCsv, provider } from "./performance-gps-devices.mjs";
import { esc, options } from "./performance-register-views.mjs";
import { mountNames } from "./performance-identity-workspace.mjs";
import { readUTF8 } from "./performance-preflight.mjs";

async function request(getToken, signal, week, session, body, source = provider) {
  const token = await getToken();
  if (!token) throw new Error("Sign in to view assignments.");
  const activityId = session?.id || "", date = session?.date || "";
  const query = new URLSearchParams({ view: "gps-devices", week, activityId, date, provider: source });
  const response = await fetch("/api/performance-load-plan?" + query, {
    headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
    cache: "no-store", signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    ...(body ? { method: "POST", body: JSON.stringify({ week, ...body }) } : {}),
  });
  const data = await response.json();
  if (!response.ok || !data.ok || data.provider !== source || data.week !== week ||
      data.activityId !== activityId || data.date !== date || !Number.isSafeInteger(data.revision) || !Array.isArray(data.items))
    throw new Error(data.reason || "Could not verify assignments.");
  return data;
}

function download(ctx, rows) {
  const link = document.createElement("a");
  const csv = deviceTemplate(ctx.players, rows);
  link.href = URL.createObjectURL(new Blob([csv], { type:"text/csv;charset=utf-8" }));
  link.download = "FS-GPS-Devices.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const byPlayer = items => new Map(items.map(r => [r.playerId, r]));
const description = row => row ? [row.deviceId && "Pod " + row.deviceId, row.athleteId && "Athlete " + row.athleteId].filter(Boolean).join(" · ") : "Unassigned";
function difference(before, after, players) {
  const prev = byPlayer(before), next = byPlayer(after);
  return players.flatMap(p => {
    const a = prev.get(p.id), b = next.get(p.id);
    if (a?.deviceId === b?.deviceId && a?.athleteId === b?.athleteId) return [];
    return [`<li><strong>${esc(p.name)}</strong><span>${esc(description(a))}</span><span>→ ${esc(description(b))}</span></li>`];
  });
}

function fields(player, item) {
  const name = esc(player.name);
  return `<div class="pr-pod-line" data-pod-row>
    <div><strong>${name}</strong><small>${esc(player.position || player.roleGroup || "Squad")}</small></div>
    <label><span>GPS device ID</span><input autocomplete="off" spellcheck="false" maxlength="64" aria-label="GPS device ID for ${name}" value="${esc(item?.deviceId)}"></label>
    <label><span>STATSports athlete ID</span><input autocomplete="off" spellcheck="false" maxlength="96" aria-label="STATSports athlete ID for ${name}" value="${esc(item?.athleteId)}"></label>
    <button type="button" class="pr-link" data-pod-clear aria-label="Clear IDs for ${name}">Clear</button>
  </div>`;
}

function board(ctx, session, saved) {
  const sessions = [...ctx.scope.activities.values()].map(a => [a.id,[a.date, a.time, a.title || a.type].filter(Boolean).join(" · ")]);
  const existing = byPlayer(saved.items);
  return `<div class="pr-pod-tools">
    <label>Assignments<select data-pod-session>${options([["","Squad defaults"], ...sessions], session?.id || "")}</select></label>
    <button type="button" class="pr-link" data-pod-template>Download template</button>
    <input hidden data-pod-file type="file" accept=".csv,text/csv">
    <button type="button" class="pr-source" data-pod-import>Import CSV</button>
  </div>
  <p>${session ? "Only this session changes. Check who wore each device." : "Use the ID on the GPS unit. Add the STATSports athlete ID when available. Defaults never change past sessions."}</p>
  <div class="pr-pod-tools">
    <input type="search" placeholder="Find player or device" aria-label="Find player or device">
    <label class="pr-pod-filter"><input type="checkbox"> Missing device</label>
    ${session && !saved.items.length ? '<button type="button" class="pr-link" data-pod-copy>Use squad defaults</button>' : ""}
    <button class="pr-link" type="button" data-pod-discard hidden>Discard changes</button>
    <button class="pr-plan-primary" type="button" data-pod-review disabled>Review changes</button>
  </div>
  <div data-pod-rows>
    <div class="pr-pod-line pr-pod-columns"><span>Player</span><span>GPS device ID</span><span>STATSports athlete ID</span></div>
    ${ctx.players.map(player => fields(player,existing.get(player.id))).join("")}
    <p data-pod-empty hidden>No matching players.</p>
  </div>
  <details><summary>CSV format and sync</summary>
    <p>Fill in the template using text columns to keep leading zeros. Keep playerId unchanged. Blank fields keep saved values. Use Clear to remove a link.</p>
    <p>Only device assignments are accepted. STATSports sync is not connected. No session measurements will be imported.</p>
  </details>`;
}

export function mountDevices(node, ctx, getToken, signal) {
  node.classList.add("pr-devices");
  node.innerHTML = `<div class="pr-segment pr-pod-tabs" role="group" aria-label="GPS Devices">
    <button type="button" aria-pressed="true">Device assignments</button>
    <button type="button" aria-pressed="false">Whistle names</button>
  </div><div class="pr-pod-body"></div>`;
  const area = node.querySelector(".pr-pod-body");
  const tabs = node.querySelectorAll(".pr-pod-tabs button");
  let controller, current;
  function open(index) {
    if (current && !current.canLeave()) return;
    controller?.abort();
    controller = new AbortController();
    const active = AbortSignal.any([signal, controller.signal]);
    tabs.forEach((tab,i) => tab.setAttribute("aria-pressed",String(i===index)));
    area.replaceChildren();
    area.onclick = null;
    const call = body => request(getToken, active, ctx.week, null, body, "whistle");
    current = index ? mountNames(area,ctx,call,active) : mountAssignments(area,ctx,getToken,active);
  }
  tabs.forEach((tab,i) => tab.onclick = () => { if (tab.getAttribute("aria-pressed") !== "true") open(i); });
  open(0);
  return { canLeave: () => current.canLeave() };
}

function mountAssignments(node, ctx, getToken, signal) {
  let session, saved, busy = false, dirty = false, reviewing = false;
  const get = selector => node.querySelector(selector);
  const call = (target, data) => request(getToken,signal,ctx.week,target,data);
  const canLeave = () => !dirty || (!busy && window.confirm("Discard unsaved GPS device changes?"));
  const notice = (message, error=false) => {
    const area = get("[data-pod-message]");
    area.setAttribute("role",error ? "alert" : "status");
    area.textContent = message;
  };
  node.innerHTML = `<div class="pr-pod-top"><div><h2>GPS Devices</h2><p data-pod-count></p></div>
    <span>STATSports · Sync not connected</span></div>
    <div data-pod-message role="status"></div><div data-pod-content></div>`;
  const content = get("[data-pod-content]");

  async function task(action) {
    if (busy || signal.aborted) return;
    busy = true;
    content.inert = true;
    try {
      await action();
    } catch (error) {
      if (!signal.aborted) {
        notice(error.message || "Check the device register.", true);
        get("[data-pod-message]").insertAdjacentHTML("beforeend",' <button type="button" class="pr-link" data-pod-retry>Reload</button>');
      }
    } finally {
      busy = false;
      content.inert = false;
    }
  }
  function draw(message = "") {
    dirty = reviewing = false;
    content.innerHTML = board(ctx,session,saved);
    const n = saved.items.filter(row => row.deviceId).length;
    get("[data-pod-count]").textContent = n + " of " + ctx.players.length + " players with a device" +
      (saved.revision ? " · Revision " + saved.revision + (saved.source === "csv" ? " · CSV" : "") : "");
    notice(message);
    refresh();
  }
  function load(target) {
    return task(async () => {
      notice("Loading assignments…");
      const result = await call(target);
      if (signal.aborted) return;
      assignmentRows(result.items,ctx.scope.players);
      session = target;
      saved = result;
      draw();
    });
  }
  function rows() {
    return [...node.querySelectorAll("[data-pod-row]")].map((row,i) => {
      const [device, athlete] = row.querySelectorAll("input");
      return { row, device, athlete, player: ctx.players[i] };
    });
  }
  function draft() {
    return rows().flatMap(({device, athlete, player}) => {
      const deviceId = device.value.trim(), athleteId = athlete.value.trim();
      return deviceId || athleteId ? [{ playerId:player.id,deviceId,athleteId }] : [];
    });
  }
  function refresh(editing = false) {
    const search = get("[type=search]").value.trim().toLowerCase();
    const missing = get("[type=checkbox]").checked;
    let visible = 0;
    const duplicates = [new Map(),new Map()];
    for (const {row,device,athlete,player} of rows()) {
      if (!editing) row.hidden = (missing && !!device.value.trim()) ||
        ![player.name,device.value,athlete.value].some(v => String(v).toLowerCase().includes(search));
      if (!row.hidden) visible++;
      row.querySelector("button").disabled = !device.value && !athlete.value;
      [device,athlete].forEach((input,i) => {
        input.removeAttribute("aria-invalid");
        const value = input.value.trim().toLowerCase();
        if (!value) return;
        const other = duplicates[i].get(value);
        if (other) {
          input.setAttribute("aria-invalid","true");
          other.setAttribute("aria-invalid","true");
        }
        duplicates[i].set(value,input);
      });
    }
    get("[data-pod-empty]").hidden = !!visible;
    get("[data-pod-import]").disabled = dirty;
    get("[data-pod-discard]").hidden = !dirty;
    get("[data-pod-review]").disabled = !dirty || !!get("[aria-invalid=true]");
    if (get("[data-pod-copy]")) get("[data-pod-copy]").disabled = dirty;
    if (dirty) notice(get("[aria-invalid=true]") ? "An ID is assigned twice. Check the highlighted fields." : "Unsaved changes",!!get("[aria-invalid=true]"));
  }
  function review(items, body, back) {
    const changes = difference(saved.items,items,ctx.players);
    if (!changes.length) return draw("No changes to save.");
    dirty = reviewing = true;
    notice("");
    content.innerHTML = `<div class="pr-pod-tools"><h3>Review ${changes.length} ${changes.length===1?"change":"changes"}</h3>
      <button type="button" class="pr-link" data-pod-cancel>${back ? "Back to editing" : "Cancel"}</button>
      <button type="button" class="pr-plan-primary" data-pod-save>Save assignments</button></div>
      <p>${esc(session ? [session.date,session.time,session.title || session.type].filter(Boolean).join(" · ") : "Squad defaults")} · GPS measurements stay unchanged.</p>
      <ul>${changes.join("")}</ul>`;
    get("[data-pod-cancel]").onclick = () => {
      if (!back) return draw();
      reviewing = false;
      content.replaceChildren(back);
      refresh();
    };
    get("[data-pod-save]").onclick = () => task(async () => {
      notice("Saving…");
      const result = await call(session,{mode:"save",revision:saved.revision,...body});
      if (signal.aborted) return;
      saved = result;
      draw("Assignments saved.");
    });
  }
  content.oninput = event => {
    if (reviewing || event.target.type === "file") return;
    const editing = !!event.target.closest("[data-pod-row]");
    if (editing) dirty = true;
    refresh(editing);
  };
  content.onchange = event => {
    if (event.target.matches("[data-pod-session]")) {
      const next = ctx.scope.activities.get(event.target.value);
      event.target.value = session?.id || "";
      if (canLeave()) load(next);
    }
    if (event.target.matches("[data-pod-file]") && event.target.files[0]) {
      const file = event.target.files[0];
      event.target.value = "";
      task(async () => {
        const raw = await readUTF8(file);
        parseAssignmentCsv(raw,ctx.scope.players,saved.items);
        const result = await call(session,{ mode:"preview", revision:saved.revision, raw });
        if (!signal.aborted && result.preview) review(result.items,{raw});
      });
    }
  };
  node.onclick = event => {
    const button = event.target.closest("button");
    if (!button || busy) return;
    if (button.matches("[data-pod-retry]") && canLeave()) load(session);
    if (button.matches("[data-pod-discard]") && canLeave()) draw();
    if (button.matches("[data-pod-template]")) download(ctx,saved.items);
    if (button.matches("[data-pod-import]")) get("[data-pod-file]").click();
    if (button.matches("[data-pod-clear]")) {
      button.closest("[data-pod-row]").querySelectorAll("input").forEach(el => { el.value=""; });
      dirty = true;
      refresh();
    }
    if (button.matches("[data-pod-copy]")) task(async () => {
      const defaults = byPlayer((await call(undefined)).items);
      if (signal.aborted) return;
      if (!defaults.size) return notice("No squad defaults saved.");
      for (const { device, athlete, player } of rows()) {
        const item = defaults.get(player.id);
        device.value = item?.deviceId || "";
        athlete.value = item?.athleteId || "";
      }
      dirty = true;
      refresh();
    });
    if (button.matches("[data-pod-review]")) {
      try {
        const items = assignmentRows(draft(),ctx.scope.players);
        const fragment = document.createDocumentFragment();
        fragment.append(...content.childNodes);
        review(items,{items},fragment);
      } catch(error) { notice(error.message,true); }
    }
  };
  load();
  return { canLeave };
}
