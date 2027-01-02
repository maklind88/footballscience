// The finder and strip have separate selections but share the same key, range
// and drag rules. The strip can be remounted while a selection is active.
export function createSlideSelection(getList, onChange, { toggle, count } = {}) {
  let active = false;
  let anchor = null;
  const selected = new Set();
  const visible = () => [...getList().querySelectorAll('button[draggable="true"]:not([hidden])')];
  const key = card => card.dataset.slideKey;

  function refresh() {
    const list = getList();
    if (!list) return;
    const cards = [...list.children];
    // A search may hide cards. Only visible, movable cards can join a drag.
    const available = new Set(visible().map(key));
    for (const id of selected) if (!available.has(id)) selected.delete(id);
    if (!available.has(anchor)) anchor = null;
    if (!toggle && !selected.size) {
      active = false;
      anchor = null;
    }
    list.classList.toggle("is-selecting", active);
    if (toggle) {
      toggle.setAttribute("aria-pressed", String(active));
      toggle.textContent = active ? "Done" : "Select";
      const shown = cards.filter(card => !card.hidden).length;
      count.textContent = active ? `${selected.size} selected`
        : shown === cards.length ? String(shown) : `${shown} / ${cards.length}`;
    }
    for (const card of cards) {
      if (active && card.draggable) card.setAttribute("aria-pressed", String(selected.has(key(card))));
      else card.removeAttribute("aria-pressed");
      if (toggle && active && !card.draggable) card.setAttribute("aria-disabled", "true");
      else card.removeAttribute("aria-disabled");
    }
    onChange(active, selected);
  }

  function replace(keys) {
    if (keys.length) active = true;
    selected.clear();
    for (const id of keys) selected.add(id);
    anchor = keys[0] ?? null;
    refresh();
  }

  function clear() {
    if (!active) return false;
    active = false;
    selected.clear();
    anchor = null;
    refresh();
    return true;
  }

  function click(card, event) {
    const additive = event.metaKey || event.ctrlKey;
    if (!(active && toggle) && !additive && !event.shiftKey) return false;
    if (!card?.draggable || card.hidden) return true;
    active = true;
    const id = key(card);
    if (event.shiftKey) {
      const range = visible();
      anchor ??= key(range.find(item => item.hasAttribute("aria-current")) || card);
      const a = range.findIndex(item => key(item) === anchor);
      const b = range.indexOf(card);
      if (!additive) selected.clear();
      for (const item of range.slice(Math.min(a, b), Math.max(a, b) + 1)) selected.add(key(item));
    } else {
      if (selected.has(id)) selected.delete(id);
      else selected.add(id);
      anchor = id;
    }
    refresh();
    return true;
  }

  function contextKeys(card) {
    if (!selected.has(key(card))) clear();
    return selected.size ? new Set(selected) : new Set([key(card)]);
  }

  function dragKeys(card) {
    const id = key(card);
    if (!active) return new Set([id]);
    if (!selected.has(id)) {
      selected.clear();
      selected.add(id);
      anchor = id;
      refresh();
    }
    return new Set(selected);
  }

  toggle?.addEventListener("click", () => {
    if (clear()) return;
    active = true;
    refresh();
  });
  if (toggle) getList().addEventListener("keydown", event => {
    if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "a") return;
    event.preventDefault();
    active = true;
    for (const card of visible()) selected.add(key(card));
    refresh();
  });

  return { refresh, replace, clear, click, dragKeys, contextKeys, keys: () => new Set(selected), get active() { return active; } };
}
