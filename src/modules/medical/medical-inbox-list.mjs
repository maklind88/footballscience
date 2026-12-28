import { playerPortraitUrl } from "../../core/player-portrait.mjs";
const filters = { all: "All", new: "New", "follow-up": "Follow-up", acknowledged: "Acknowledged", reviewed: "Reviewed" };
const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: "UTC" });
const dayLabel = date => dateFormat.format(new Date(date + "T00:00:00Z"));

function node(doc, tag, className, text) {
  const el = doc.createElement(tag);
  if (tag === "button") el.type = "button";
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

export function playerAvatar(doc, name, player) {
  const words = name.trim().split(/\s+/);
  const initials = (words[0][0] + (words.length > 1 ? words.at(-1)[0] : "")).toUpperCase();
  const avatar = node(doc, "span", "medical-inbox-avatar", initials);
  avatar.setAttribute("aria-hidden", "true");
  // Keep third-party image requests out of the report queue.
  const photoUrl = playerPortraitUrl(player);
  if (photoUrl && URL.canParse?.(photoUrl, doc.baseURI)) {
    const source = new URL(photoUrl, doc.baseURI);
    if (source.origin !== doc.location.origin && !source.href.startsWith("data:image/")) return avatar;
    const photo = node(doc, "img");
    photo.alt = "";
    photo.loading = "lazy";
    photo.referrerPolicy = "no-referrer";
    photo.addEventListener("error", () => photo.remove(), { once: true });
    photo.src = source.href;
    avatar.append(photo);
  }
  return avatar;
}

// Only the owning view attaches its permitted action to this button.
export function inboxRow(doc, entry, player, action) {
  const { date, playerName, state } = entry;
  const button = node(doc, "button", "medical-inbox-entry");
  const identity = node(doc, "span", "medical-inbox-player");
  identity.append(playerAvatar(doc, playerName, player), node(doc, "strong", "", playerName));
  const kind = node(doc, "span", "medical-inbox-type", entry.rehab ? "Rehab" : "Body report");
  if (entry.rehab) {
    kind.classList.add("is-rehab");
    kind.append(node(doc, "small", "", entry.exercise));
  }
  const time = node(doc, "time", "", dayLabel(date));
  time.dateTime = date;
  time.prepend(node(doc, "span", "", weekday.format(new Date(date + "T00:00:00Z")) + " "));
  const detail = node(doc, "span", "medical-inbox-state");
  const personal = entry.acknowledgedByMe && state === "acknowledged";
  const status = personal ? "Acknowledged by you" : state === "new" ? "New report" : filters[state];
  const label = entry.due ? "Follow-up · " + dayLabel(entry.due) : status;
  detail.append(node(doc, "span", "medical-inbox-label is-" + state, label));
  const receipt = entry.acknowledgedByMe && !personal ? "Acknowledged by you" : "";
  if (receipt) detail.append(node(doc, "small", "", receipt));
  if (entry.tags?.length) detail.append(node(doc, "small", "", entry.tags.join(" · ")));
  const end = node(doc, "span", "medical-inbox-go", action);
  if (!action) button.setAttribute("aria-label", [playerName, dayLabel(date), status, receipt, "View"].filter(Boolean).join(" "));
  button.append(identity, kind, time, detail, end);
  return button;
}

export function createInboxList(doc) {
  const header = node(doc, "header", "medical-inbox-toolbar");
  const title = node(doc, "h3", "", "Player reports");
  title.append(node(doc, "small", "", "Last 30 days"));
  const search = node(doc, "input");
  search.type = "search";
  search.autocomplete = "off";
  search.placeholder = "Search player";
  search.setAttribute("aria-label", search.placeholder);
  const field = node(doc, "label", "medical-inbox-search");
  field.append(search);
  const typeField = node(doc, "label", "medical-inbox-type-filter");
  const type = node(doc, "select");
  typeField.append(type);
  type.setAttribute("aria-label", "Report type");
  for (const [value, label] of [["all", "All types"], ["body", "Body report"], ["rehab", "Rehab"]]) {
    const option = node(doc, "option", "", label);
    option.value = value;
    type.append(option);
  }
  const choices = node(doc, "div", "medical-inbox-filters");
  choices.setAttribute("role", "group");
  choices.setAttribute("aria-label", "Report status");
  const queryBar = node(doc, "div", "medical-inbox-query");
  queryBar.setAttribute("role", "search");
  queryBar.setAttribute("aria-label", "Player reports");
  queryBar.append(field, choices);
  const refresh = node(doc, "button", "medical-inbox-refresh");
  refresh.title = "Refresh reports";
  refresh.setAttribute("aria-label", refresh.title);
  header.append(title, typeField, queryBar, refresh);
  const results = node(doc, "div", "medical-inbox-results");
  const warning = node(doc, "p", "medical-inbox-warning");
  warning.setAttribute("role", "status");
  let selected = "all";
  let body = [];
  let rehab = [];
  let appendBody, groupRows, refreshRehab;
  let closed = false;
  let suspended = false;
  const expanded = new Set();
  const focusKeys = new WeakMap();
  refresh.addEventListener("click", () => refreshRehab?.());

  const buttons = Object.entries(filters).map(([key, label]) => {
    const button = node(doc, "button", "", label);
    const count = node(doc, "span");
    button.append(" ", count);
    button.addEventListener("click", () => {
      selected = key;
      render();
    });
    choices.append(button);
    return { key, button, count };
  });

  function render() {
    if (closed || suspended) return;
    const focused = focusKeys.get(doc.activeElement);
    const entries = [...body, ...rehab];
    typeField.hidden = !body.length || !rehab.length;
    if (typeField.hidden) type.value = "all";
    const scope = entries.filter(row => type.value === "all" || type.value === (row.rehab ? "rehab" : "body"));
    if (!scope.some(item => item.state === selected)) selected = "all";
    choices.hidden = search.disabled = !entries.length;
    const query = search.value.trim().toLowerCase();
    const matching = scope.filter(item => item.playerName.toLowerCase().includes(query));
    for (const { key, button, count } of buttons) {
      button.hidden = key !== "all" && !scope.some(item => item.state === key);
      button.setAttribute("aria-pressed", String(key === selected));
      count.textContent = key === "all" ? matching.length : matching.filter(item => item.state === key).length;
    }
    const filtered = selected === "all" ? matching : matching.filter(item => item.state === selected);
    results.replaceChildren();
    if (warning.textContent) results.append(warning);
    if (filtered.length) {
      const columns = node(doc, "div", "medical-inbox-columns");
      columns.setAttribute("aria-hidden", "true");
      for (const name of ["Player", "Type", "Report date", "Status"]) columns.append(node(doc, "span", "", name));
      results.append(columns);
      const groups = groupRows ? groupRows(filtered) : [["", filtered.sort((a, b) => b.date.localeCompare(a.date))]];
      for (const [name, rows] of groups) {
        if (!rows.length) continue;
        if (name) results.append(node(doc, "h4", name === "Due now" ? "is-due" : "", name + " · " + rows.length));
        for (const row of rows) {
          if (row.rehab) results.append(row.render(expanded));
          else appendBody(results, row);
          // Rows can move between groups or share a player and date. Never restore focus by index.
          const item = results.lastElementChild;
          const key = row.rehab ? row.key : JSON.stringify([row.playerId, row.date]);
          const toggle = row.rehab ? item.querySelector(".medical-inbox-entry") : item;
          focusKeys.set(toggle, key);
          if (focused === key) toggle.focus({ preventScroll: true });
          for (const action of item.querySelectorAll(".medical-inbox-issue button")) {
            const id = key + (action.hasAttribute("data-rx-open") ? ":open" : ":review");
            focusKeys.set(action, id);
            if (focused === id) action.focus({ preventScroll: true });
          }
        }
      }
      return;
    }
    if (!entries.length) {
      if (appendBody && !warning.textContent) {
        results.append(node(doc, "p", "medical-inbox-empty",
          groupRows ? "No open player reports." : "No player reports in the last 30 days."));
      }
      return;
    }
    const empty = node(doc, "div", "medical-inbox-empty", "No matching reports");
    empty.setAttribute("role", "status");
    const reset = node(doc, "button", "", "Clear filters");
    reset.addEventListener("click", () => {
      search.value = "";
      selected = "all";
      type.value = "all";
      render();
      search.focus();
    });
    empty.append(reset);
    results.append(empty);
  }

  search.addEventListener("input", render);
  type.addEventListener("change", render);
  // A schedule response must not redraw the previous queue during a reader transition.
  function suspend() {
    suspended = true;
    body = [];
    results.replaceChildren();
  }
  function show(rows, append, group) {
    if (closed) return;
    suspended = false;
    body = rows;
    appendBody = append;
    groupRows = group;
    render();
  }
  function setRehab(rows, reload, error = "") {
    if (closed) return;
    refreshRehab = reload;
    if (!rows.length && !rehab.length && warning.textContent === error) return;
    if (!rows.length) expanded.clear();
    rehab = rows;
    warning.textContent = error;
    render();
  }
  function close() {
    closed = true;
    expanded.clear();
    body = rehab = [];
    appendBody = groupRows = refreshRehab = undefined;
    results.replaceChildren();
  }
  render();
  return { header, refresh, results, close, suspend, show, setRehab };
}
