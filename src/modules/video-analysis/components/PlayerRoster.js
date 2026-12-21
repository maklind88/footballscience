import { escapeHtml as html } from "./renderHelpers.js";
import { playerHeaderIcon as icon } from "./playerHeaderIcons.js";
import { playerChoice } from "./PlayerSelection.js";
import { lastGroupButton, trainingPitches } from "./TrainingQuickPick.js";
import { renderTagButtonFeedback } from "../services/tagButtonFeedbackService.js";
import { bibs, exerciseAt, groupFor, isMatch, matchGroups, playerSelection, sessionGroups, setupFor } from "../services/trainingSession.js";

const fold = text => String(text).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

function playerRow(state, player, shortName) {
  const name = player.name || player.playerName || player.player_label || player.id;
  const number = String(player.number ?? "").trim();
  const selected = playerSelection(state).ids.includes(player.id);
  return `<button type="button" data-video-analysis-player-tag="${html(player.id)}"
    data-number="${html(number)}" data-name="${html(fold(name))}" title="${html(name)}"
    ${playerChoice(state, player.id, (number ? "number " + number + ", " : "") + name)}>
    <b>${html(number)}</b><span class="fs-roster-name">${html(shortName)}</span>
    ${selected ? icon("check") : '<i aria-hidden="true"></i>'}
    ${playerSelection(state).multi ? "" : renderTagButtonFeedback(state, "player:" + player.id)}
  </button>`;
}

function rosterRows(state, players) {
  const names = players.map(p => String(p.name || p.playerName || p.player_label || p.id).trim());
  const surnames = names.map(name => name.split(/\s+/).at(-1));
  return players.map((player, i) => {
    const surname = surnames[i];
    const unique = surnames.indexOf(surname) === surnames.lastIndexOf(surname);
    return playerRow(state, player, unique && !/^\d+$/.test(surname) ? surname : names[i]);
  }).join("");
}

export function renderPlayerRoster(state) {
  const { multi, ids, bib } = playerSelection(state);
  const match = isMatch(state);
  const groups = sessionGroups(state);
  const labels = match ? matchGroups : bibs.filter(bib => groups.some(row => row.bib === bib));
  const buckets = new Map(labels.map(label => [label, []]));
  for (const p of state.players) buckets.get(groupFor(state, p.id))?.push(p);
  buckets.set("", state.players);
  const eligible = buckets.get(bib) || [];
  const full = eligible.length && eligible.every(p => ids.includes(p.id));
  const current = exerciseAt(state, state.timeline?.playheadMs ?? 0);
  const lineupSize = buckets.get("Starting XI")?.length;
  const canSub = match && lineupSize && lineupSize < state.players.length && (setupFor(state).substitutions?.length || 0) < 80;
  const label = value => value === "Starting XI" ? "On pitch" : value || "All";
  const disabled = state.savingPlayers ? "disabled" : "";
  const filters = ["", ...labels].map(value => `<button type="button" data-fs-session="bib"
    data-bib="${value}" aria-pressed="${value === bib}" ${disabled}>${label(value)} <small>${buckets.get(value).length}</small></button>`).join("");
  const select = `<button type="button" data-fs-session="${multi ? "all" : "select-group"}"
    ${eligible.length ? disabled : "disabled"}>${multi && full ? "Deselect" : "Select"} ${html(bib === "Starting XI" ? "on pitch" : bib || "all")}</button>`;
  return `<section class="fs-roster" data-video-analysis-code-window data-video="${html(state.video.id)}" data-filter="${html(bib)}" data-exercise="${html(current?.id || "")}">
    <header><strong>Players <small>${state.players.length}</small></strong>
      <button type="button" data-fs-session="groups" ${disabled}>${match ? "Lineup" : "Groups"}</button>
      <button type="button" data-fs-session="roster" ${disabled}>${icon("chevronLeft")} Tags</button>
    </header>
    ${match && current ? `<div class="fs-roster-drill">${html(current.name)}</div>` : trainingPitches(state)}
    ${groups.length ? `<div class="fs-bibs" role="group" aria-label="Filter players">${filters}</div>` : ""}
    <label>${icon("search")}<input type="search" aria-label="Find player by name or shirt number" placeholder="Name or shirt number" autocomplete="off"></label>
    <div class="fs-roster-actions">
      ${select}${lastGroupButton(state)}
      <button type="button" data-fs-session="multi" aria-pressed="${multi}" ${disabled}>${multi ? "Cancel" : "Multi-select"}</button>
      ${multi ? `<button type="button" class="fs-primary" data-fs-session="tag" ${ids.length ? disabled : "disabled"}>
        ${state.savingPlayers ? "Saving..." : "Tag " + ids.length + (ids.length === 1 ? " player" : " players")}</button>`
        : canSub ? '<button type="button" data-fs-session="sub" title="Substitution at video time">Sub</button>' : ""}
    </div>
    <div class="fs-roster-grid">${rosterRows(state, eligible)}
      <p role="status" ${eligible.length ? "hidden" : ""}>No matching players</p>
    </div>
  </section>`;
}

// Filter only the roster, without repainting the video or timeline on each keystroke.
function filterRoster(panel, value) {
  const query = fold(value);
  const words = query.split(/\s+/);
  const players = [...panel.querySelectorAll("[data-number]")];
  const exactNumber = query && players.some(p => p.dataset.number === query);
  for (const p of players) {
    p.hidden = exactNumber ? p.dataset.number !== query :
      !words.every(word => p.dataset.name.includes(word) || p.dataset.number.startsWith(word));
  }
  panel.querySelector('[role="status"]').hidden = players.some(p => !p.hidden);
  panel.querySelector('[data-fs-session="all"],[data-fs-session="select-group"]').hidden = !!query;
}

export function preservePlayerRoster(root) {
  const previous = root.querySelector(".fs-roster");
  const field = previous?.querySelector("input");
  const focused = field && field === root.ownerDocument.activeElement;
  const scroll = previous?.querySelector(".fs-roster-grid").scrollTop;
  return () => {
    const panel = root.querySelector(".fs-roster");
    if (!panel) return;
    const input = panel.querySelector("input");
    const grid = panel.querySelector(".fs-roster-grid");
    if (previous?.dataset.video === panel.dataset.video && previous.dataset.filter === panel.dataset.filter
      && previous.dataset.exercise === panel.dataset.exercise) {
      input.value = field.value;
      filterRoster(panel, input.value);
      grid.scrollTop = scroll;
      if (focused) {
        input.focus({ preventScroll: true });
        input.setSelectionRange(field.selectionStart, field.selectionEnd);
      }
    }
    input.oninput = () => { filterRoster(panel, input.value); grid.scrollTop = 0; };
    input.onkeydown = event => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      const choices = grid.querySelectorAll("button:not([hidden]):enabled");
      if (!event.repeat && input.value.trim() && choices.length === 1) {
        input.value = "";
        filterRoster(panel, "");
        choices[0].click();
      }
    };
  };
}
