import { normalizeDeck } from "./presentation-deck-normalization.mjs";
import { createPresentationAccessClient } from "./presentation-access-client.mjs";

import { normalizeMotion } from "./presentation-motion.mjs";

const fingerprint = "0f37ebd8405b44c3fbc1b58a8f86f70b539540e1936443001e4989045f360a51";
const date = "2027-01-03", type = "technical";
const target = { dateValue: date, meetingType: type };
const changed = "Meeting or access changed. Reopen and verify again.";
const stale = "The saved meeting changed. Reopen and verify again.";
const pending = "Resolve pending edits and wait for sync before continuing.";
const invalid = "Choose the approved file for this meeting.";
const requireCheck = (ok, reason) => { if (!ok) throw new Error(reason); };

export function canPrepareMeeting(model) {
  return model?.meetingType === type && model.dateValue === date && model.teamName === "North Carolina Courage"
    && model.restrictedAccess && model.canManageAccess && !model.viewOnly && !model.presenting
    && new URLSearchParams(globalThis.location?.search).get("prepareMeeting") === "1";
}

async function digest(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

// JSONB and the editor can enumerate keys differently. Preserve array order.
function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object" || Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every(k => Object.hasOwn(b, k) && equal(a[k], b[k]));
}

const normalized = deck => normalizeDeck(deck, date, type);
const targets = [{ id: "ncc27-feedback-staff", rows: 6 }, { id: "ncc27-feedback-players", rows: 7 }];
async function approved(bytes) {
  requireCheck(await digest(bytes) === fingerprint, invalid);
  const raw = JSON.parse(new TextDecoder().decode(bytes));
  requireCheck(equal(raw, { slides: targets }), invalid);
  return targets;
}

// Check both existing click sequences and geometry before changing any motion.
function sequences(deck, { id, rows }) {
  const slide = deck.infoSlides.filter(s => s.id === id);
  requireCheck(slide.length === 1 && slide[0].precisionCanvas && slide[0].canvasOnly, stale);
  const dots = deck.shapes[id], texts = deck.textBoxes[id];
  requireCheck(dots?.length === rows * 2 + 2 && texts?.length === rows * 2 + 4, stale);
  const previous = [[], [], []], points = [];
  for (const side of [0, 1]) {
    const panel = 1 + side * (rows + 1), heading = panel + 2;
    const lead = ["shape.s" + panel, "textbox.t" + heading + ".text"];
    requireCheck(dots.some(s => s.id === "s" + panel) && texts.some(t => t.id === "t" + heading), stale);
    if (side) previous[1].push(...lead);
    let lastY = -1;
    for (let i = 1; i <= rows; i++) {
      const dot = dots.find(s => s.id === "s" + (panel + i));
      const text = texts.find(t => t.id === "t" + (heading + i));
      requireCheck(dot?.type === "rect" && dot.width <= 2 && dot.height <= 2 &&
        text?.kind === "text" && dot.x < text.x && (dot.x > 50) === Boolean(side) &&
        (text.x > 50) === Boolean(side) && dot.y > lastY &&
        Math.abs(dot.y + dot.height / 2 - text.y - text.height / 2) <= 1.5, stale);
      lastY = dot.y;
      const pair = ["shape." + dot.id, "textbox." + text.id + ".text"];
      const oldClick = 2 * side + Number(i > Math.ceil(rows / 2));
      if (oldClick) previous[oldClick - 1].push(...pair);
      // The second section arrives with its first point, with no extra click.
      points.push(side && i === 1 ? [...lead, ...pair] : pair);
    }
  }
  return { previous: effects(previous, id), next: effects(points, id + "-row") };
}

function effects(groups, prefix) {
  let order = 0;
  return Object.fromEntries(groups.flatMap((fields, i) => fields.map((key, j) => [key, normalizeMotion([{
    effect: "fade-in", order: ++order, duration: 260, groupId: prefix + "-" + (i + 1), ...(j && { trigger: "with" }),
  }])])));
}

function plan(editor, { deck }, payload) {
  const order = editor.navigation.getResolvedSlideOrderForDate(normalized(deck), date);
  const styles = { ...deck.textFieldStyles };
  const done = payload.map(spec => {
    const id = spec.id;
    requireCheck(order.filter(key => key === id).length === 1, stale);
    const expected = sequences(deck, spec);
    const current = Object.fromEntries(Object.entries(styles[id] || {})
      .filter(([, style]) => style.motion?.length).map(([field, style]) => [field, style.motion]));
    if (equal(current, expected.next)) return true;
    requireCheck(equal(current, expected.previous), stale);
    styles[id] = { ...styles[id] };
    for (const [field, motion] of Object.entries(expected.next)) styles[id][field] = { ...styles[id][field], motion };
    return false;
  });
  requireCheck(done[0] === done[1], stale);
  return { complete: done[0], count: order.length, order, next: { ...deck, textFieldStyles: styles } };
}

function connection(editor, signal) {
  const { state, view, decks, win, storageKey: key, dependencies: { accessServices: services } } = editor;
  const client = createPresentationAccessClient({ win, storageKey: key, services });
  const scope = client.scope(), session = view.meetingSession;
  function current() {
    requireCheck(!signal.aborted && scope === client.scope() && session === view.meetingSession &&
      state.isOpen && !state.presenting && state.dateValue === date && state.meetingType === type &&
      canPrepareMeeting(view.renderedModel) && editor.access?.canManage() && editor.access.canRender(), changed);
    requireCheck(!services.pending() && !editor.text.textEditing.hasPendingChanges() &&
      !editor.text.textEditing.hasUnresolvedDrafts(), pending);
  }
  async function request(search, data) {
    current();
    const token = await services.getToken();
    requireCheck(token, changed);
    current();
    const response = await win.fetch("/api/app-state" + search, {
      cache: "no-store", credentials: "omit", redirect: "error", method: data ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, ...(data && { "Content-Type": "application/json" }) },
      signal: AbortSignal.any([signal, AbortSignal.timeout(45000)]), body: data,
    });
    current();
    requireCheck(response.ok, response.status === 409 ? stale : "Could not confirm the server response. Reopen and verify.");
    const result = await response.json();
    requireCheck(result?.ok === true, "Server did not confirm the request.");
    return result;
  }
  async function read() {
    current();
    const gate = await client.check(target, signal);
    requireCheck(gate.mode === "owner", changed);
    const result = await request("?fresh=1&keys=" + encodeURIComponent(key));
    current();
    const revision = result.metadata?.[key]?.revision;
    requireCheck(revision === gate.revision && result.entries?.[key], stale);
    const store = JSON.parse(result.entries[key]);
    const deck = store.meetingDecks?.technical?.[date];
    requireCheck(deck?.access?.mode === "owner" && deck.access.userId === gate.userId && deck.access.version === gate.version, changed);
    return { revision, store, deck };
  }
  async function inspect(payload) {
    await services.flush();
    const snapshot = await read();
    requireCheck(equal(normalized(snapshot.deck), normalized(decks.getDeckForDate())), pending);
    return { ...snapshot, ...plan(editor, snapshot, payload) };
  }
  async function add(previous, payload) {
    const now = await inspect(payload);
    requireCheck(now.revision === previous.revision && equal(now.store, previous.store)
      && !now.complete && equal(now.order, previous.order), stale);
    const oldTime = Date.parse(now.deck.updatedAt);
    now.next.updatedAt = new Date(Math.max(Date.now(), Number.isFinite(oldTime) ? oldTime + 1 : 0)).toISOString();
    now.store.meetingDecks.technical[date] = now.next;
    const data = JSON.stringify({ key, value: JSON.stringify(now.store), baseRevision: now.revision });
    requireCheck(new Blob([data]).size <= 4 * 1024 * 1024, "This update exceeds the server limit.");
    const receipt = await request("", data);
    requireCheck(receipt.key === key && receipt.revision === now.revision + 1, stale);
    const after = await read();
    requireCheck(after.revision === receipt.revision && equal(now.store, after.store), stale);
    const result = plan(editor, after, payload);
    requireCheck(result.complete && result.count === previous.count, stale);
    decks.resetUndoHistory();
    await services.bridge().hydrate({ fresh: true, keys: [key] });
    current();
    requireCheck(equal(normalized(after.deck), normalized(decks.getDeckForDate())),
      "Saved on the server. Reopen the meeting to refresh your copy.");
    editor.stage.render();
    return after.revision;
  }
  return { inspect, add, current };
}

export function openPreparedAddition(editor) {
  const { view, documentRef: doc } = editor;
  const model = view.renderedModel;
  if (!canPrepareMeeting(model) || !editor.access?.canManage()) return;
  editor.text.textEditing.leave();
  view.cancelSlideDialog?.();
  const dialog = doc.createElement("dialog");
  dialog.className = "presentation-access-dialog";
  dialog.setAttribute("aria-label", "Feedback animations");
  dialog.innerHTML = `<header><div><h2>Feedback animations</h2><p></p></div></header>
    <section class="presentation-access-body">
      <input type="file" accept=".json,application/json" aria-label="Prepared animation plan">
      <p role="status">Select the prepared file for this meeting.</p>
      <p role="alert"></p>
    </section>
    <footer><button data-close-dialog>Close</button>
      <button data-backup hidden>Download backup</button>
      <button data-save hidden>Save animations</button></footer>`;
  const find = selector => dialog.querySelector(selector);
  find("header p").textContent = `${model.teamName} · ${model.meetingLabel} · ${date}`;
  const status = find("[role=status]"), error = find("[role=alert]");
  const backup = find("[data-backup]"), save = find("[data-save]");
  const closeButton = find("[data-close-dialog]");
  const abort = new AbortController();
  const api = connection(editor, abort.signal);
  let preview, payload;
  function close() {
    abort.abort();
    dialog.close();
    dialog.remove();
    if (view.cancelSlideDialog === close) view.cancelSlideDialog = null;
  }
  function busy(value) {
    for (const element of dialog.querySelectorAll("button,input")) element.disabled = value;
  }
  function verified(revision, count) {
    status.textContent = `Verified ${count} slides on the server. Revision ${revision}. SHA-256 ${fingerprint}`;
  }
  async function inspect(bytes) {
    busy(true);
    error.textContent = "";
    status.textContent = "Verifying file and saved meeting…";
    backup.hidden = save.hidden = true;
    try {
      payload = await approved(await bytes);
      preview = await api.inspect(payload);
      if (preview.complete) return verified(preview.revision, preview.count);
      status.textContent = `12 + 14 clicks · ${preview.count} slides. Revision ${preview.revision}. SHA-256 ${fingerprint}`;
      backup.hidden = false;
    } catch (e) { error.textContent = e.message; status.textContent = ""; }
    finally { busy(false); }
  }
  find("input").onchange = event => {
    const file = event.target.files[0];
    if (file) inspect(file.arrayBuffer());
    event.target.value = "";
  };
  backup.onclick = () => {
    try {
      api.current();
      const link = doc.createElement("a");
      const data = JSON.stringify({ date, meetingType: type, revision: preview.revision, deck: preview.deck });
      link.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
      link.download = `technical-${date}-before-animations-${preview.revision}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      save.hidden = false;
    } catch (e) { error.textContent = e.message; }
  };
  save.onclick = async () => {
    busy(true);
    error.textContent = "";
    status.textContent = "Checking revision and confirming the update…";
    try {
      const revision = await api.add(preview, payload);
      verified(revision, preview.count);
    } catch (e) { error.textContent = e.message; status.textContent = "Reopen and verify before retrying."; }
    finally { save.hidden = backup.hidden = true; busy(false); }
  };
  closeButton.onclick = close;
  dialog.oncancel = event => { event.preventDefault(); if (!closeButton.disabled) close(); };
  dialog.onkeydown = event => event.stopPropagation();
  view.cancelSlideDialog = close;
  doc.body.append(dialog);
  dialog.showModal();
}
