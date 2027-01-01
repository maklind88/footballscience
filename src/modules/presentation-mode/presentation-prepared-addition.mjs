import { normalizeDeck } from "./presentation-deck-normalization.mjs";
import { createPresentationAccessClient } from "./presentation-access-client.mjs";

// Only the approved local file can supply presentation content.
const fingerprint = "42c6eb55161504f37c3009f2834f805f9e73b91e8ac7a4ba7df061264719d2b4";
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
const anchor = "ncc27-feedback-players";
const ids = ["ncc27-feedback-discussion"];
const fields = ["textBoxes", "textFieldStyles", "shapes", "slideStyles"];
const mapped = [...fields, "textOverrides", "textOverrideUpdatedAt", "slideTransitions"];
const titleKey = title => String(title ?? "").trim().replace(/\s+/g, " ").toLowerCase();

async function approved(bytes) {
  requireCheck(await digest(bytes) === fingerprint, invalid);
  const raw = JSON.parse(new TextDecoder().decode(bytes));
  requireCheck(raw.anchor === anchor && Object.keys(raw).every(k => ["anchor", "infoSlides", ...fields].includes(k))
    && Array.isArray(raw.infoSlides) && equal(raw.infoSlides.map(s => s.id), ids), invalid);
  for (const k of fields) {
    requireCheck(raw[k] && !Array.isArray(raw[k]) && typeof raw[k] === "object"
      && Object.keys(raw[k]).every(id => ids.includes(id)), invalid);
  }
  const prepared = normalized(raw);
  const titles = prepared.infoSlides.map(s => titleKey(s.title));
  requireCheck(titles.every(Boolean) && new Set(titles).size === ids.length, invalid);
  return prepared;
}

function matches(current, payload) {
  return ids.every((id, i) => {
    const slides = current.infoSlides.filter(s => s.id === id);
    return slides.length === 1 && equal(slides[0], payload.infoSlides[i])
      && mapped.every(k => equal(current[k]?.[id], payload[k]?.[id]));
  });
}

function plan(editor, { deck }, payload) {
  const current = normalized(deck);
  const resolve = d => editor.navigation.getResolvedSlideOrderForDate(d, date);
  const order = resolve(current);
  const insertion = order.indexOf(anchor) + 1;
  const anchorIndex = current.infoSlides.findIndex(s => s.id === anchor);
  requireCheck(insertion && anchorIndex >= 0 && current.infoSlides.filter(s => s.id === anchor).length === 1
    && titleKey(current.infoSlides[anchorIndex].title) === "player feedback",
    "Could not confirm the insertion point.");
  const titles = payload.infoSlides.map(s => titleKey(s.title));
  requireCheck(!current.infoSlides.some(s => !ids.includes(s.id) && titles.includes(titleKey(s.title))),
    "A slide with this title already exists.");
  const used = new Set([...current.slideOrder, ...order, ...current.infoSlides.map(s => s.id)]);
  for (const k of mapped) for (const id of Object.keys(deck[k] || {})) used.add(id.trim());
  if (ids.some(id => used.has(id))) {
    requireCheck(equal(order.slice(insertion, insertion + ids.length), ids) && matches(current, payload),
      "A slide ID is already in use. No changes made.");
    return { count: order.length, complete: true };
  }
  // Add to the current server snapshot without rewriting any existing objects or access markers.
  const next = { ...deck, infoSlides: [...deck.infoSlides], slideOrder: [...order] };
  next.infoSlides.splice(anchorIndex + 1, 0, ...payload.infoSlides);
  next.slideOrder.splice(insertion, 0, ...ids);
  for (const k of fields) if (Object.keys(payload[k]).length) next[k] = { ...deck[k], ...payload[k] };
  const checked = normalized(next);
  requireCheck(matches(checked, payload) && equal(resolve(checked), next.slideOrder), invalid);
  return { count: order.length, insertion, next, order };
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
    requireCheck(new Blob([data]).size <= 4 * 1024 * 1024, "This addition exceeds the server limit.");
    const receipt = await request("", data);
    requireCheck(receipt.key === key && receipt.revision === now.revision + 1, stale);
    const after = await read();
    requireCheck(after.revision === receipt.revision && equal(now.store, after.store), stale);
    const result = plan(editor, after, payload);
    requireCheck(result.complete && result.count === previous.count + ids.length, stale);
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
  dialog.setAttribute("aria-label", "Add discussion slide");
  dialog.innerHTML = `<header><div><h2>Add discussion slide</h2><p></p></div></header>
    <section class="presentation-access-body">
      <input type="file" accept=".json,application/json" aria-label="Prepared slide">
      <details><summary>Paste prepared data</summary>
        <textarea aria-label="Prepared data" autocomplete="off" spellcheck="false"></textarea>
        <button type="button" data-check>Verify data</button>
      </details>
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
    for (const element of dialog.querySelectorAll("button,input,textarea")) element.disabled = value;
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
      status.textContent = `Add after slide ${preview.insertion} · ${preview.count} → ${preview.count + ids.length} slides. Revision ${preview.revision}. SHA-256 ${fingerprint}`;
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
      link.download = `technical-${date}-before-discussion-${preview.revision}.json`;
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
      verified(revision, preview.count + ids.length);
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
