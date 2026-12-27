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

function playerAvatar(doc, name, player) {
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
  button.append(identity, time, detail, end);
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
  header.append(title, queryBar, refresh);
  const results = node(doc, "div", "medical-inbox-results");
  let selected = "all";
  let entries = [];
  let renderRows;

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
    if (!renderRows) return;
    const query = search.value.trim().toLowerCase();
    const matching = entries.filter(item => item.playerName.toLowerCase().includes(query));
    for (const { key, button, count } of buttons) {
      button.hidden = key !== "all" && !entries.some(item => item.state === key);
      button.setAttribute("aria-pressed", String(key === selected));
      count.textContent = key === "all" ? matching.length : matching.filter(item => item.state === key).length;
    }
    const filtered = selected === "all" ? matching : matching.filter(item => item.state === selected);
    results.replaceChildren();
    if (filtered.length) return renderRows(results, filtered);
    if (!entries.length) return;
    const empty = node(doc, "div", "medical-inbox-empty", "No matching reports");
    empty.setAttribute("role", "status");
    const reset = node(doc, "button", "", "Clear filters");
    reset.addEventListener("click", () => {
      search.value = "";
      selected = "all";
      render();
      search.focus();
    });
    empty.append(reset);
    results.append(empty);
  }

  search.addEventListener("input", render);
  function show(rows, draw) {
    entries = rows;
    renderRows = draw;
    choices.hidden = !rows.length;
    if (!entries.some(item => item.state === selected)) selected = "all";
    search.disabled = !rows.length;
    render();
  }
  function clear() {
    entries = [];
    renderRows = undefined;
    results.replaceChildren();
    choices.hidden = true;
    search.disabled = true;
  }
  clear();
  return { header, refresh, results, clear, show };
}
