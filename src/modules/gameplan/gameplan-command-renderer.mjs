import { playerPortraitUrl } from "../../core/player-portrait.mjs";
import { gameplanCommandPhases, getGameplanPhaseLabel } from "./gameplan-preparation-selectors.mjs";
import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";

function getInitials(name = "") {
  return String(name || "")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase() || "P";
}

function renderAvatar(player = {}, escapeHtml = String, className = "gp-command-avatar") {
  const photoUrl = playerPortraitUrl(player);
  const name = player.name || "Player";
  return `
    <span class="${className}${photoUrl ? " has-photo" : ""}" aria-hidden="true">
      ${photoUrl ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy">` : escapeHtml(getInitials(name))}
    </span>
  `;
}

function renderPhaseOptions(selected = "", escapeHtml = String) {
  return gameplanCommandPhases
    .map((phase) => `<option value="${escapeHtml(phase.key)}" ${phase.key === selected ? "selected" : ""}>${escapeHtml(phase.label)}</option>`)
    .join("");
}

function getTargetLabel(item = {}, playersById = new Map()) {
  if (item.targetType === "unit") return item.unit || "Unit not set";
  if (item.targetType === "players") {
    const names = (item.targetIds || item.playerIds || []).map((playerId) => playersById.get(playerId)?.name).filter(Boolean);
    return names.length ? names.join(", ") : "Players not set";
  }
  return "Team";
}

export function renderGameplanCommandHeader(model = {}) {
  const { plan, fixtureView, isPreview, canCreate, escapeHtml, formatDate, syncLabel = "" } = model;
  const identity = renderWorkspaceTopCardIdentity({ title: "Gameplan" });
  if (!plan || !fixtureView) return `<header class="gp-command-header workspace-top-card">${identity}</header>`;
  const { current, options, nextKey, today } = fixtureView;
  const meta = [plan.date && formatDate(plan.date), plan.kickoff, plan.venue, plan.competition].filter(Boolean).join(" · ");
  const heading = current.key === nextKey ? "Next match" : plan.date < today ? "Past match" : "Upcoming match";
  return `
    <header class="gp-command-header workspace-top-card">
      ${identity}
      <div class="gp-command-head-actions workspace-top-card__actions">
        <label class="gp-command-plan-picker">
          <span>Match plan</span>
          <select data-gameplan-open-select aria-label="Select match plan">
            ${options
              .map(
                (item) => `<option value="${escapeHtml(item.key)}" ${item.key === current.key ? "selected" : ""}>${escapeHtml(
                  `${formatDate(item.date)} · ${item.title || "Match"}${item.plan ? "" : " (no plan)"}`
                )}</option>`
              )
              .join("")}
          </select>
        </label>
        ${
          nextKey && current.key !== nextKey
            ? `<button type="button" class="gp-command-secondary" data-gameplan-next-fixture>Go to next match</button>`
            : ""
        }
      </div>
    </header>
    <section class="gp-command-fixture" aria-labelledby="gameplan-match-title">
      <div class="gp-command-identity">
        <span>${heading}</span>
        <h2 id="gameplan-match-title">${escapeHtml(plan.title || plan.opponent || "Match plan")}</h2>
        <div class="gp-command-fixture-meta">
          ${meta ? `<p>${escapeHtml(meta)}</p>` : ""}
          <output class="gp-command-sync-status" data-gameplan-sync-status>${escapeHtml(syncLabel)}</output>
        </div>
      </div>
      ${
        isPreview && canCreate
          ? `<button type="button" class="gp-command-primary" data-gameplan-create-match="${escapeHtml(current.match.id)}">Create plan</button>`
          : ""
      }
    </section>
  `;
}

export function renderGameplanCommandTabs(model = {}) {
  const { activeTab = "plan", canEdit, canDelete, mode, matchdayEditing, plan, escapeHtml } = model;
  const isEditing = mode === "edit";
  const showEditAction = activeTab === "plan" && canEdit;
  const showDelete = activeTab === "plan" && isEditing && canDelete;
  const showMatchdayAction = activeTab === "matchday" && canEdit;
  const tabs = [
    ["plan", "Plan"],
    ["staff", "Staff"],
    ["player-brief", "Player Brief"],
    ["matchday", "Matchday"],
  ];
  return `
    <div class="gp-command-toolbar">
      <nav class="gp-command-tabs" aria-label="Gameplan sections">
        ${tabs.map(([tab, label]) =>
          `<button type="button"${activeTab === tab ? ' aria-current="page"' : ""} data-gameplan-tab="${tab}">${label}</button>`
        ).join("")}
      </nav>
      ${showEditAction || showDelete || showMatchdayAction ? `<div class="gp-command-tools" role="group" aria-label="${showMatchdayAction ? "Matchday actions" : "Plan actions"}">
        ${showDelete ? `<button type="button" class="gp-command-delete" data-gameplan-delete="${escapeHtml(plan.id)}">Delete plan</button>` : ""}
        ${showEditAction ? `<button type="button" class="${isEditing ? "gp-command-primary" : "gp-command-secondary"}" data-gameplan-plan-mode="${isEditing ? "briefing" : "edit"}">${isEditing ? "Done" : "Edit plan"}</button>` : ""}
        ${showMatchdayAction ? `<button type="button" class="${matchdayEditing ? "gp-command-primary" : "gp-command-secondary"}" data-gameplan-matchday-mode="${matchdayEditing ? "briefing" : "edit"}">${matchdayEditing ? "Done" : "Edit matchday"}</button>` : ""}
      </div>` : ""}
    </div>
  `;
}

function renderPitchPlayer(slot = {}, escapeHtml = String) {
  const player = slot.player;
  const name = player?.name || (slot.playerId ? "Unavailable player" : slot.label);
  return `
    <article class="gp-command-pitch-player${player ? " is-selected" : ""}" style="--x:${Number(slot.x) || 50}%;--y:${Number(slot.y) || 50}%" aria-label="${escapeHtml(`${slot.label}: ${name}`)}" title="${escapeHtml(name)}">
      ${player ? renderAvatar(player, escapeHtml, "gp-command-pitch-avatar") : `<span class="gp-command-pitch-empty">${escapeHtml(slot.label)}</span>`}
      ${slot.playerId ? `<strong>${escapeHtml(name)}</strong>` : ""}
    </article>
  `;
}

function renderPresentationLink({ date, meeting, slide, label, escapeHtml }) {
  return `<button type="button" data-gameplan-open-presentation="${escapeHtml(date)}"
    data-gameplan-presentation-meeting="${escapeHtml(meeting || "team")}"
    data-gameplan-presentation-slide="${slide}">${label} <span aria-hidden="true">&nearr;</span></button>`;
}

function renderLineupPanel(model = {}) {
  const { lineup, plan, escapeHtml } = model;
  const xiLink = renderPresentationLink({
    date: lineup.startingXiSourceDate || plan.date || "",
    meeting: lineup.startingXiSourceMeetingType,
    slide: "starting-xi",
    label: "Presentation",
    escapeHtml,
  });
  const squadLink = lineup.hasMatchSquad && lineup.source === "Presentation"
    ? renderPresentationLink({
        date: lineup.matchSquadSourceDate, meeting: lineup.matchSquadSourceMeetingType,
        slide: "match-squad", label: "Match Squad", escapeHtml,
      })
    : "";
  const hasXi = lineup.startingPlayerIds.length > 0;
  const benchCount = lineup.benchPlayers.length;
  const benchStatus = !lineup.hasMatchSquad ? "Match squad not set" : !hasXi ? "Starting XI needed" : "No substitutes listed";
  return `
    <section class="gp-command-lineup" aria-label="Match selection">
      <header class="gp-command-section-head"><h2>Match selection</h2></header>
      <div class="gp-command-selection-row">
        <div>
          <h3>Starting XI</h3>
          <small>${hasXi ? `${escapeHtml(lineup.formationLabel)} · ${lineup.startingPlayerIds.length}/11 selected` : "Not selected"}</small>
        </div>
        <div class="gp-command-source-actions">${xiLink}</div>
      </div>
      ${hasXi ? `<div class="gp-command-pitch" role="group" aria-label="${escapeHtml(`${lineup.formationLabel} starting eleven`)}">
          <span class="gp-command-pitch-half" aria-hidden="true"></span>
          <span class="gp-command-pitch-circle" aria-hidden="true"></span>
          <span class="gp-command-pitch-box is-top" aria-hidden="true"></span>
          <span class="gp-command-pitch-box is-bottom" aria-hidden="true"></span>
          ${lineup.slots.map((slot) => renderPitchPlayer(slot, escapeHtml)).join("")}
        </div>` : ""}
      <footer class="gp-command-bench">
        <div class="gp-command-selection-row">
          <div>
            <h3>Bench${hasXi && lineup.hasMatchSquad ? ` <small>${benchCount}</small>` : ""}</h3>
            ${benchCount ? "" : `<small>${benchStatus}</small>`}
          </div>
          ${squadLink ? `<div class="gp-command-source-actions">${squadLink}</div>` : ""}
        </div>
        ${benchCount ? `<div class="gp-command-bench-list">
          ${lineup.benchPlayers.map((player) => `<article>${renderAvatar(player, escapeHtml)}<span>${escapeHtml(player.name || "Player")}</span></article>`).join("")}
        </div>` : ""}
      </footer>
      ${lineup.source === "Legacy Gameplan" ? '<p class="gp-command-muted">Saved Gameplan selection</p>' : ""}
    </section>
  `;
}

function renderFocusItem(item = {}, model = {}) {
  const { mode, escapeHtml, renderUserOptions, getUserName, players, playersById } = model;
  const sourceLabels = [...new Set((item.sourceRefs || []).map((source) => source.label).filter(Boolean))];
  const assignedPlayers = (item.targetIds || []).map((id) => playersById.get(id)).filter(Boolean);
  if (mode === "edit") {
    return `
      <article class="gp-command-focus-item is-editing">
        <header>
          <select data-gameplan-focus="${escapeHtml(item.id)}" data-gameplan-focus-field="phaseKey" aria-label="Focus phase">
            ${renderPhaseOptions(item.phaseKey, escapeHtml)}
          </select>
          <label class="gp-command-approve"><input type="checkbox" data-gameplan-focus-approved="${escapeHtml(item.id)}" ${item.approved ? "checked" : ""}> Approved</label>
          <button type="button" data-gameplan-remove-focus="${escapeHtml(item.id)}" aria-label="Remove focus">Remove</button>
        </header>
        <label><span>Principle</span><textarea rows="2" placeholder="Write the match focus" data-gameplan-focus="${escapeHtml(item.id)}" data-gameplan-focus-field="principle">${escapeHtml(item.principle)}</textarea></label>
        <label><span>Match cue</span><textarea rows="2" data-gameplan-focus="${escapeHtml(item.id)}" data-gameplan-focus-field="cue">${escapeHtml(item.cue)}</textarea></label>
        <div class="gp-command-focus-controls">
          <label><span>Owner</span><select data-gameplan-focus="${escapeHtml(item.id)}" data-gameplan-focus-field="ownerUserId">${renderUserOptions(item.ownerUserId)}</select></label>
          <label><span>Target</span><select data-gameplan-focus="${escapeHtml(item.id)}" data-gameplan-focus-field="targetType"><option value="team" ${item.targetType === "team" ? "selected" : ""}>Team</option><option value="unit" ${item.targetType === "unit" ? "selected" : ""}>Unit</option><option value="players" ${item.targetType === "players" ? "selected" : ""}>Players</option></select></label>
          ${
            item.targetType === "unit"
              ? `<label><span>Unit</span><input value="${escapeHtml(item.unit || "")}" data-gameplan-focus="${escapeHtml(item.id)}" data-gameplan-focus-field="unit" placeholder="e.g. Midfield"></label>`
              : ""
          }
          ${
            item.targetType === "players"
              ? `<label><span>Add player</span><select data-gameplan-add-focus-player="${escapeHtml(item.id)}"><option value="">Select player</option>${players
                  .filter((player) => !(item.targetIds || []).includes(player.id))
                  .map((player) => `<option value="${escapeHtml(player.id)}">${escapeHtml(player.name)}</option>`)
                  .join("")}</select></label>`
              : ""
          }
        </div>
        ${
          item.targetType === "players" && assignedPlayers.length
            ? `<div class="gp-command-focus-assignees" aria-label="Assigned players">${assignedPlayers
                .map(
                  (player) => `<button type="button" data-gameplan-remove-focus-player="${escapeHtml(item.id)}" data-gameplan-focus-player-id="${escapeHtml(player.id)}" aria-label="Remove ${escapeHtml(player.name)}">${escapeHtml(player.name)} <span aria-hidden="true">&times;</span></button>`
                )
                .join("")}</div>`
            : ""
        }
        ${sourceLabels.length ? `<small>Source · ${escapeHtml(sourceLabels.join(" + "))}</small>` : ""}
      </article>
    `;
  }
  return `
    <article class="gp-command-focus-item${item.approved ? " is-approved" : ""}">
      <header><span>${escapeHtml(getGameplanPhaseLabel(item.phaseKey))}</span><em>${item.approved ? "Approved" : "Draft"}</em></header>
      <h3>${escapeHtml(item.principle || item.cue || "Untitled focus")}</h3>
      ${item.cue && item.principle ? `<p>${escapeHtml(item.cue)}</p>` : ""}
      <footer>
        <span>${escapeHtml([getTargetLabel(item, playersById), ...sourceLabels].join(" · "))}</span>
        ${item.ownerUserId ? `<span>${escapeHtml(getUserName(item.ownerUserId))}</span>` : ""}
      </footer>
    </article>
  `;
}

function renderCandidate(candidate = {}, model = {}) {
  const { escapeHtml, canEdit, focusItems, mode, formatDate } = model;
  const selected = focusItems.some((item) =>
    item.sourceRefs?.some((source) => candidate.sourceRefs.includes(source.ref)) ||
    (item.phaseKey === candidate.phaseKey && item.principle.trim().toLowerCase() === candidate.principle.trim().toLowerCase()));
  return `
    <article class="gp-command-candidate">
      <div><strong>${escapeHtml(candidate.principle)}</strong><small>${escapeHtml([...candidate.dates.map(formatDate), candidate.sources.join(" + ")].join(" · "))}</small></div>
      ${mode === "edit" ? `<button type="button" data-gameplan-add-focus-candidate="${escapeHtml(candidate.id)}" aria-label="Add focus: ${escapeHtml(candidate.principle)}" ${!canEdit || selected || focusItems.length >= 3 ? "disabled" : ""}>${selected ? "Added" : "Add"}</button>` : ""}
    </article>
  `;
}

function renderFocusPanel(model = {}) {
  const { focusItems, focusSuggestions = [], mode, canEdit, isPreview, escapeHtml, formatDate } = model;
  const approvedCount = focusItems.filter((item) => item.approved && (item.principle || item.cue)).length;
  const hasSuggestions = focusSuggestions.length > 0;
  const markup = focusItems.length
    ? focusItems.map((item) => renderFocusItem(item, model)).join("")
    : focusSuggestions.map((candidate) => `
        <article class="gp-command-focus-item is-suggestion">
          <header><span>${escapeHtml(getGameplanPhaseLabel(candidate.phaseKey))}</span><em>Suggested</em></header>
          <h3>${escapeHtml(candidate.principle)}</h3>
          <footer><span>${escapeHtml([...candidate.dates.map(formatDate), candidate.sources.join(" + ")].join(" · "))}</span></footer>
        </article>
      `).join("");
  return `
    <section class="gp-command-focus" aria-label="Match focus">
      <header class="gp-command-section-head">
        <div><h2>Match focus</h2>${focusItems.length ? `<small>${approvedCount} of ${focusItems.length} approved</small>` : ""}</div>
        ${canEdit ? `<div class="gp-command-focus-actions">
          ${hasSuggestions ? '<button type="button" data-gameplan-use-focus-suggestions>Use suggestions</button>' : ""}
          ${mode === "edit" && focusItems.length < 3 ? '<button type="button" data-gameplan-add-focus>Add focus</button>' : ""}
        </div>` : ""}
      </header>
      <div class="gp-command-focus-list">
        ${markup || `<div class="gp-command-focus-empty"><p>${isPreview ? "No training focus available." : "No match focus selected."}</p>${mode !== "edit" && canEdit ? '<button type="button" data-gameplan-choose-focus>Choose focus</button>' : ""}</div>`}
      </div>
    </section>
  `;
}

function renderPreparation(model = {}) {
  const { preparation, fixtureView, trainingSourcesOpen, formatDate, escapeHtml, mode, miniGamePrinciples } = model;
  const { days, teamCandidates, miniGameCandidates } = preparation;
  const count = teamCandidates.length + miniGameCandidates.length;
  if (!count) return "";
  const phases = gameplanCommandPhases.map((phase) => ({
    ...phase,
    team: teamCandidates.filter((candidate) => candidate.phaseKey === phase.key),
    mini: miniGameCandidates.filter((candidate) => candidate.phaseKey === phase.key),
  })).filter((phase) => phase.team.length || phase.mini.length);
  return `
    <section class="gp-command-preparation" aria-label="Training this week">
      <details class="gp-command-training-sources" data-gameplan-training-sources="${escapeHtml(fixtureView.current.key)}"${trainingSourcesOpen ? " open" : ""}>
        <summary class="gp-command-section-head">
          <div><h2>Training sources</h2><small>${count} principle${count === 1 ? "" : "s"} · ${escapeHtml(formatDate(days[0].date))}${
          days.length > 1 ? ` &ndash; ${escapeHtml(formatDate(days.at(-1).date))}` : ""
        }</small></div>
        </summary>
      ${phases.map((phase) => `
        <details class="gp-command-phase" open>
          <summary><strong>${phase.label}</strong><span>${phase.team.length + phase.mini.length}</span></summary>
          ${phase.team.map((candidate) => renderCandidate(candidate, model)).join("")}
          ${phase.mini.map((candidate) => {
            const added = miniGamePrinciples.some((item) => item.principle === candidate.principle);
            return `<article class="gp-command-candidate">
              <div><strong>${escapeHtml(candidate.principle)}</strong><small>Mini-game · ${escapeHtml([...candidate.dates.map(formatDate), candidate.sources.join(" + ")].join(" · "))}</small></div>
              ${mode === "edit" ? `<button type="button" data-gameplan-add-mini-candidate="${escapeHtml(candidate.id)}" ${added ? "disabled" : ""}>${added ? "Assigned" : "Assign"}<span class="gp-sr-only"> ${escapeHtml(candidate.principle)}</span></button>` : ""}
            </article>`;
          }).join("")}
        </details>
      `).join("")}
      </details>
    </section>
  `;
}

function renderMiniPrinciple(item = {}, model = {}) {
  const { mode, escapeHtml, players, playersById } = model;
  const assigned = (item.playerIds || []).map((id) => playersById.get(id)).filter(Boolean);
  const phaseLabel = item.phaseKey ? getGameplanPhaseLabel(item.phaseKey) : item.phase || "Mini-game";
  const targetLabel =
    item.targetType === "unit"
      ? item.unit || "Unit not set"
      : item.targetType === "players"
        ? assigned.map((player) => player.name).join(", ") || "Players not set"
        : "Team";

  if (mode !== "edit") {
    return `<article><div><span>${escapeHtml(phaseLabel)}</span><strong>${escapeHtml(item.principle || "Mini-game principle")}</strong><small>${escapeHtml(targetLabel)}</small></div></article>`;
  }

  return `
    <article class="is-editing">
      <div class="gp-command-mini-fields">
        <label>
          <span>Phase</span>
          <select data-gameplan-mini-principle="${escapeHtml(item.id)}" data-gameplan-mini-field="phaseKey">
            <option value="" ${item.phaseKey ? "" : "selected"}>Select phase</option>
            ${renderPhaseOptions(item.phaseKey, escapeHtml)}
          </select>
        </label>
        <label class="gp-command-mini-principle-field">
          <span>Principle</span>
          <input value="${escapeHtml(item.principle || "")}" data-gameplan-mini-principle="${escapeHtml(item.id)}" data-gameplan-mini-field="principle" placeholder="Write the coaching cue">
        </label>
      </div>
      <div class="gp-command-mini-targets">
        <label>
          <span>Target</span>
          <select data-gameplan-mini-principle="${escapeHtml(item.id)}" data-gameplan-mini-field="targetType">
            <option value="team" ${item.targetType === "team" ? "selected" : ""}>Team</option>
            <option value="unit" ${item.targetType === "unit" ? "selected" : ""}>Unit</option>
            <option value="players" ${item.targetType === "players" ? "selected" : ""}>Players</option>
          </select>
        </label>
        ${
          item.targetType === "unit"
            ? `<label><span>Unit</span><input value="${escapeHtml(item.unit || "")}" data-gameplan-mini-principle="${escapeHtml(item.id)}" data-gameplan-mini-field="unit" placeholder="e.g. Back line"></label>`
            : ""
        }
        ${
          item.targetType === "players"
            ? `<label><span>Add player</span><select data-gameplan-add-mini-player="${escapeHtml(item.id)}"><option value="">Select player</option>${players
                .filter((player) => !(item.playerIds || []).includes(player.id))
                .map((player) => `<option value="${escapeHtml(player.id)}">${escapeHtml(player.name)}</option>`)
                .join("")}</select></label>`
            : ""
        }
      </div>
      ${
        item.targetType === "players" && assigned.length
          ? `<div class="gp-command-mini-assignees" aria-label="Assigned players">${assigned
              .map(
                (player) => `<button type="button" data-gameplan-remove-mini-player="${escapeHtml(item.id)}" data-gameplan-mini-player-id="${escapeHtml(player.id)}" aria-label="Remove ${escapeHtml(player.name)}">${escapeHtml(player.name)} <span aria-hidden="true">&times;</span></button>`
              )
              .join("")}</div>`
          : ""
      }
      <button type="button" class="gp-command-mini-remove" data-gameplan-remove-mini-principle="${escapeHtml(item.id)}">Remove principle</button>
    </article>
  `;
}

function renderMiniPrinciples(model = {}) {
  const { miniGamePrinciples = [], mode, canEdit } = model;
  if (!miniGamePrinciples.length && mode !== "edit") return "";
  return `
    <section class="gp-command-mini" aria-label="Mini-game principles">
      <header class="gp-command-section-head"><h2>Mini-game assignments</h2>${mode === "edit" ? `<button type="button" data-gameplan-add-mini-principle ${canEdit ? "" : "disabled"}>Add assignment</button>` : ""}</header>
      <div class="gp-command-mini-list">
        ${
          miniGamePrinciples.length
            ? miniGamePrinciples.map((item) => renderMiniPrinciple(item, model)).join("")
            : ""
        }
      </div>
    </section>
  `;
}

function renderCommandSummary(model = {}) {
  const { plan, mode, escapeHtml } = model;
  const objective = plan.summary?.objective || "";
  if (!objective && mode !== "edit") return "";
  return `
    <section class="gp-command-objective">
      <h2>Match intention</h2>
      ${mode === "edit" ? `<textarea rows="2" aria-label="Match intention" data-gameplan-field="summary.objective">${escapeHtml(objective)}</textarea>` : `<p>${escapeHtml(objective)}</p>`}
    </section>
  `;
}

export function renderGameplanCommandPlan(model = {}) {
  return `
    <section class="gp-command-plan ${model.mode === "edit" ? "is-editing" : "is-command"}">
      <div class="gp-command-primary-grid">
        <div class="gp-command-work">
          ${renderCommandSummary(model)}
          ${renderFocusPanel(model)}
          ${renderPreparation(model)}
          ${renderMiniPrinciples(model)}
        </div>
        ${renderLineupPanel(model)}
      </div>
    </section>
  `;
}
