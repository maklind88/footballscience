import { normalizeDeck } from "./presentation-deck-normalization.mjs";
import { createPresentationAccessClient } from "./presentation-access-client.mjs";

// One approved consolidation of two specific runs of slides. No source content is served.
const fingerprint = "6f6a01938921cd85e255ea4a7e65b780cefa4db19a91602956e671e938fa0193";
const date = "2027-01-03", type = "technical";
const target = { dateValue: date, meetingType: type };
const fields = ["textBoxes", "textFieldStyles", "shapes", "slideStyles"];
const changed = "Meeting or access changed. Reopen and verify again.";
const stale = "The saved meeting changed. Reopen and verify again.";
const pending = "Resolve pending edits and wait for sync before continuing.";
const invalid = "Choose the approved file for this meeting.";
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const requireCheck = (ok, reason) => { if (!ok) throw new Error(reason); };

export function canPrepareMeeting(model) {
  return model?.meetingType === type && model.dateValue === date && model.teamName === "North Carolina Courage"
    && model.canManageAccess && !model.viewOnly && !model.presenting
    && new URLSearchParams(globalThis.location?.search).get("prepareMeeting") === "1";
}

async function digest(bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, "0")).join("");
}

async function approved(bytes) {
  requireCheck(await digest(bytes) === fingerprint, invalid);
  const raw = JSON.parse(new TextDecoder().decode(bytes));
  const before = normalizeDeck(raw.before, date, type);
  const after = normalizeDeck(raw.after, date, type);
  const old = before.infoSlides.map(s => s.id);
  const ids = after.infoSlides.map(s => s.id);
  requireCheck(old.length === 10 && ids.length === 2 && new Set([...old, ...ids]).size === 12, invalid);
  return { before, after, old, ids };
}

const mapped = [...fields, "slideTransitions", "textOverrides", "textOverrideUpdatedAt"];

function matches(source, expected, ids) {
  return ids.every(id => {
    const slides = source.infoSlides.filter(s => s.id === id);
    return slides.length === 1 && equal(slides[0], expected.infoSlides.find(s => s.id === id))
      && mapped.every(key => equal(source[key]?.[id], expected[key]?.[id]));
  });
}

function plan(editor, { deck }, { before, after, old, ids }) {
  const normalized = normalizeDeck(deck, date, type);
  const resolve = d => editor.navigation.getResolvedSlideOrderForDate(d, date);
  const order = resolve(normalized);
  const used = new Set([...order, ...normalized.slideOrder, ...normalized.infoSlides.map(s => s.id)]);
  for (const k of mapped) for (const id of Object.keys(deck[k] || {})) used.add(id);
  if (ids.some(id => used.has(id))) {
    requireCheck(old.every(id => !used.has(id)) && ids.every(id => order.includes(id))
      && matches(normalized, after, ids), stale);
    return { count: order.length, complete: true };
  }
  const sourceChanged = "Source slides have changed. No changes made.";
  requireCheck(matches(normalized, before, old), sourceChanged);
  for (const start of [0, 5]) {
    const i = order.indexOf(old[start]);
    requireCheck(i >= 0 && equal(order.slice(i, i + 5), old.slice(start, start + 5)), sourceChanged);
  }
  const replace = (item, id, replacements) => {
    const i = old.indexOf(id);
    if (i === -1) return [item];
    return i % 5 === 0 ? [replacements[i / 5]] : [];
  };
  const nextOrder = order.flatMap(id => replace(id, id, ids));
  const next = {
    ...deck,
    infoSlides: deck.infoSlides.flatMap(s => replace(s, s.id, after.infoSlides)),
    slideOrder: nextOrder,
  };
  for (const key of mapped) {
    if (!deck[key] && !after[key]) continue;
    const values = { ...deck[key] };
    for (const id of old) delete values[id];
    next[key] = { ...values, ...after[key] };
  }
  const checked = normalizeDeck(next, date, type);
  requireCheck(nextOrder.length === order.length - 8 && equal(resolve(checked), nextOrder)
    && matches(checked, after, ids), stale);
  return { count: order.length, next, order };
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
    requireCheck(["open", "owner"].includes(gate.mode), changed);
    const result = await request("?fresh=1&keys=" + encodeURIComponent(key));
    current();
    const revision = result.metadata?.[key]?.revision;
    requireCheck(revision === gate.revision && result.entries?.[key], stale);
    const store = JSON.parse(result.entries[key]);
    const deck = store.meetingDecks?.technical?.[date];
    requireCheck(deck && (gate.mode === "open" ? !deck.access :
      deck.access?.mode === "owner" && deck.access.userId === gate.userId && deck.access.version === gate.version), changed);
    return { revision, store, deck };
  }
  async function inspect(payload) {
    await services.flush();
    const snapshot = await read();
    requireCheck(decks.decksMatch(snapshot.deck, decks.getDeckForDate(), date, type), pending);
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
    requireCheck(new Blob([data]).size <= 4 * 1024 * 1024, "This addition exceeds the server limit.");
    const receipt = await request("", data);
    requireCheck(receipt.key === key && receipt.revision === now.revision + 1, stale);
    const after = await read();
    requireCheck(after.revision === receipt.revision && equal(now.store, after.store), stale);
    const result = plan(editor, after, payload);
    requireCheck(result.complete && result.count === previous.count - 8, stale);
    decks.resetUndoHistory();
    await services.bridge().hydrate({ fresh: true, keys: [key] });
    current();
    requireCheck(decks.decksMatch(after.deck, decks.getDeckForDate(), date, type),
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
  dialog.setAttribute("aria-label", "Combine prepared slides");
  dialog.innerHTML = `<header><div><h2>Combine prepared slides</h2><p></p></div></header>
    <section class="presentation-access-body">
      <input type="file" accept=".json,application/json" aria-label="Prepared slides">
      <details><summary>Paste prepared data</summary>
        <textarea aria-label="Prepared data" autocomplete="off" spellcheck="false"></textarea>
        <button type="button" data-check>Verify data</button>
      </details>
      <p role="status">Select the prepared file for this meeting.</p>
      <p role="alert"></p>
    </section>
    <footer><button data-close-dialog>Close</button>
      <button data-backup hidden>Download backup</button>
      <button data-save hidden>Combine 10 slides into 2</button></footer>`;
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
    for (const element of dialog.querySelectorAll("button,input,textarea")) element.disabled = value;
  }
  function verified(revision, count) {
    status.textContent = `Verified ${payload.ids.length} prepared slides on the server. ${count} slides total. Revision ${revision}. SHA-256 ${fingerprint}`;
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
      const title = payload.after.infoSlides.map(s => s.title).join(" / ");
      status.textContent = `${title} · ${preview.count} existing → ${preview.count - 8} slides. Revision ${preview.revision}. SHA-256 ${fingerprint}`;
      backup.hidden = false;
    } catch (e) { error.textContent = e.message; status.textContent = ""; }
    finally { busy(false); }
  }
  find("input").onchange = event => {
    const file = event.target.files[0];
    if (file) inspect(file.arrayBuffer());
    event.target.value = "";
  };
  find("[data-check]").onclick = () => inspect(new TextEncoder().encode(find("textarea").value));
  backup.onclick = () => {
    try {
      api.current();
      const link = doc.createElement("a");
      const data = JSON.stringify({ date, meetingType: type, revision: preview.revision, deck: preview.deck });
      link.href = URL.createObjectURL(new Blob([data], { type: "application/json" }));
      link.download = `technical-${date}-before-builds-${preview.revision}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 60000);
      save.hidden = false;
    } catch (e) { error.textContent = e.message; }
  };
  save.onclick = async () => {
    busy(true);
    error.textContent = "";
    status.textContent = "Checking revision and confirming the replacement…";
    try {
      const revision = await api.add(preview, payload);
      verified(revision, preview.count - 8);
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
