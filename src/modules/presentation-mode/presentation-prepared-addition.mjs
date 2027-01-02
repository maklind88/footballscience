import { normalizeDeck } from "./presentation-deck-normalization.mjs";
import { createPresentationAccessClient } from "./presentation-access-client.mjs";

// Only the approved local file can supply presentation content.
const fingerprint = "1006bde74d48f390dde7065be5f993e1c3d09707f1e81c5d59756a2e0af6bcf0";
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
const id = "ncc27-kickoff-18", position = 24;
const objects = ["textBoxes", "shapes", "textFieldStyles"];
const keysAre = (item, keys) => item && equal(Object.keys(item).sort(), [...keys].sort());
const field = box => "textbox." + box.id + ".text";

async function approved(bytes) {
  requireCheck(await digest(bytes) === fingerprint, invalid);
  const raw = JSON.parse(new TextDecoder().decode(bytes));
  const { before, after } = raw;
  requireCheck(raw.id === id && raw.position === position && keysAre(raw, ["id", "position", "before", "after"])
    && keysAre(before, ["title", ...objects, "textOverrides"]) && keysAre(after, ["title", ...objects]), invalid);
  requireCheck(typeof after.title === "string" && after.title.trim()
    && Array.isArray(after.textBoxes) && after.textBoxes.length > 0
    && after.textBoxes.every(box => box.kind === "text" && box.id && typeof box.text === "string")
    && new Set(after.textBoxes.map(field)).size === after.textBoxes.length
    && Array.isArray(after.shapes) && new Set(after.shapes.map(s => s.id)).size === after.shapes.length, invalid);
  const fields = new Set([...after.textBoxes.map(field), ...after.shapes.map(s => "shape." + s.id)]);
  requireCheck(Object.keys(after.textFieldStyles).every(k => fields.has(k)), invalid);
  return raw;
}

function snapshot(deck, slide) {
  return {
    title: slide.title, textBoxes: deck.textBoxes[id], shapes: deck.shapes[id],
    textFieldStyles: deck.textFieldStyles[id], textOverrides: deck.textOverrides?.[id] || {},
  };
}

function plan(editor, { deck }, { before, after }) {
  const resolve = d => editor.navigation.getResolvedSlideOrderForDate(normalized(d), date);
  const order = resolve(deck), matches = deck.infoSlides.filter(s => s.id === id);
  const slide = matches[0];
  requireCheck(deck.slideOrder[position - 1] === id && order[position - 1] === id
    && deck.slideOrder.filter(k => k === id).length === 1 && matches.length === 1
    && slide.layout === "blank" && slide.canvasOnly === true && slide.precisionCanvas === true, stale);
  const textOverrides = Object.fromEntries(after.textBoxes.map(box => [field(box), box.text]));
  const expected = { ...after, textOverrides };
  const current = snapshot(deck, slide);
  const count = order.length;
  if (equal(current, expected) && slide.fieldUpdatedAt?.title &&
      Object.keys(textOverrides).every(k => deck.textOverrideUpdatedAt?.[id]?.[k])) {
    return { count, complete: true };
  }
  requireCheck(equal(current, before), stale);

  // Explicit clocks keep older synced text from winning a subsequent merge.
  const clocks = [deck.updatedAt, slide.fieldUpdatedAt?.title, ...Object.values(deck.textOverrideUpdatedAt?.[id] || {})];
  const updatedAt = new Date(Math.max(Date.now(), ...clocks.map(t => (Date.parse(t) || 0) + 1))).toISOString();
  const textOverrideUpdatedAt = Object.fromEntries(Object.keys(textOverrides).map(k => [k, updatedAt]));
  const replacement = { ...slide, title: after.title, fieldUpdatedAt: { ...slide.fieldUpdatedAt, title: updatedAt } };
  const next = { ...deck, updatedAt, infoSlides: deck.infoSlides.map(s => s.id === id ? replacement : s) };
  for (const key of [...objects, "textOverrides"]) next[key] = { ...deck[key], [id]: expected[key] };
  next.textOverrideUpdatedAt = { ...deck.textOverrideUpdatedAt, [id]: textOverrideUpdatedAt };
  const checked = normalized(next);
  requireCheck(equal(snapshot(checked, checked.infoSlides.find(s => s.id === id)), expected)
    && equal(checked.textOverrideUpdatedAt[id], textOverrideUpdatedAt) && equal(resolve(next), order), invalid);
  return { count, next, order };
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
  dialog.setAttribute("aria-label", "Update department expectations");
  dialog.innerHTML = `<header><div><h2>Update department expectations</h2><p></p></div></header>
    <section class="presentation-access-body">
      <input type="file" accept=".json,application/json" aria-label="Prepared slide">
      <p role="status">Select the prepared file for this meeting.</p>
      <p role="alert"></p>
    </section>
    <footer><button data-close-dialog>Close</button>
      <button data-backup hidden>Download backup</button>
      <button data-save hidden>Save slide</button></footer>`;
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
      status.textContent = `Update slide 24 · ${preview.count} slides. Revision ${preview.revision}. SHA-256 ${fingerprint}`;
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
      link.download = `technical-${date}-before-departments-${preview.revision}.json`;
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
