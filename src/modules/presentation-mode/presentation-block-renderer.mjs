import { renderReadonlyTacticalPlayback } from "../session-planner/session-planner-readonly-playback-renderer.mjs";
import { getReadablePresentationTextColor } from "./presentation-mode-themes.mjs";
import { normalizeHexColor } from "./presentation-style-values.mjs";

export function createPresentationBlockRenderer({
  escapeHtml, getParticipationTone, getPhaseLibraryEntryForSubPhase, getSlideText, getStableTextKey,
  normalizePhaseLabel, renderEditableElement, renderEditableTextArea, renderExerciseVisual, renderSlideFrame,
}) {
  function renderPlayerChip(model = {}, slide = {}, item = {}, options = {}, index = 0) {
    const player = item.player || {};
    const participation = Number(item.participation);
    const color = normalizeHexColor(item.color, "");
    const playerKey = getStableTextKey(player.id || player.name, `player-${index + 1}`);
    const colorStyle = color
      ? `style="--presentation-player-color: ${escapeHtml(color)}; --presentation-player-text: ${escapeHtml(getReadablePresentationTextColor(color, ""))};"`
      : "";
    const meta = [
      player.position || player.role || player.playerBoardRoleLabel || "",
      item.statusLabel || "",
    ].filter(Boolean);
    return `
      <span class="presentation-player-chip is-${escapeHtml(getParticipationTone(participation))}${options.muted ? " is-muted" : ""}${color ? " has-color" : ""}" ${colorStyle}>
        ${renderEditableElement(model, slide, `${options.keyPrefix || "players"}.${playerKey}.name`, player.name || "Player", "strong", "", { label: "Player name" })}
        ${renderEditableElement(model, slide, `${options.keyPrefix || "players"}.${playerKey}.meta`, meta.join(" / "), "small", "", { label: "Player status" })}
      </span>
    `;
  }

  function renderPlayerPanel(model = {}, slide = {}, title, items = [], emptyLabel = "", options = {}) {
    const playerCountLabel = items.length === 1 ? "Player" : "Players";
    const countText = options.inlineCount ? `(${items.length} ${playerCountLabel})` : String(items.length);
    return `
      <section class="presentation-player-panel ${options.muted ? "is-muted" : ""}">
        <header class="${options.inlineCount ? "is-inline-count" : ""}">
          ${renderEditableElement(model, slide, `${options.keyPrefix || "players"}.title`, title, "span", "", { label: "Player panel title" })}
          <strong>${escapeHtml(countText)}</strong>
        </header>
        <div class="presentation-player-list">
          ${
            items.length
              ? items.map((item, index) => renderPlayerChip(model, slide, item, options, index)).join("")
              : renderEditableElement(model, slide, `${options.keyPrefix || "players"}.empty`, emptyLabel, "p", "", { label: "Empty player panel text" })
          }
        </div>
      </section>
    `;
  }

  function renderTextBlock(model = {}, slide = {}, title, value, keyPrefix = "") {
    const bodyKey = `${keyPrefix}.body`;
    const body = getSlideText(slide, bodyKey, value).replace(/\r\n?/g, "\n").trim();
    if (!body) {
      return "";
    }
    return `
      <section class="presentation-detail-block">
        ${renderEditableElement(model, slide, `${keyPrefix}.title`, title, "span", "", { label: `${title} title` })}
        ${renderEditableTextArea(model, slide, bodyKey, value, "class=\"presentation-detail-text\"", { label: `${title} text` })}
      </section>
    `;
  }

  function getBlockPhaseParts(value = "") {
    const values = Array.isArray(value) ? value : String(value || "").split(/[,;\n]+/);
    return values.map((part) => String(part || "").trim()).filter(Boolean);
  }

  function formatBlockPhaseLine(phaseValue = "", subPhaseValue = "") {
    const phases = getBlockPhaseParts(phaseValue);
    const subPhases = getBlockPhaseParts(subPhaseValue);
    const formatPhaseWithSubPhases = (phase, pairedSubPhases = []) => {
      const phaseKey = normalizePhaseLabel(phase);
      const uniqueSubPhases = pairedSubPhases.filter((subPhase) => normalizePhaseLabel(subPhase) !== phaseKey);
      const subPhase = uniqueSubPhases.join(", ");
      return subPhase ? `${phase} (${subPhase})` : phase;
    };
    if (!phases.length) {
      return subPhases.join(", ");
    }
    const groups = phases.map((phase) => ({
      phase,
      key: normalizePhaseLabel(phase),
      subPhases: [],
    }));
    const groupByKey = new Map(groups.map((group) => [group.key, group]));
    const leftovers = [];
    subPhases.forEach((subPhase) => {
      const entry = getPhaseLibraryEntryForSubPhase(subPhase);
      const phaseKey = normalizePhaseLabel(entry?.[0] || "");
      if (phaseKey && groupByKey.has(phaseKey)) {
        groupByKey.get(phaseKey).subPhases.push(subPhase);
        return;
      }
      if (groups.length === 1) {
        groups[0].subPhases.push(subPhase);
        return;
      }
      leftovers.push(subPhase);
    });
    leftovers.forEach((subPhase) => {
      const alreadyUsed = groups.some((group) =>
        normalizePhaseLabel(group.phase) === normalizePhaseLabel(subPhase) ||
        group.subPhases.some((item) => normalizePhaseLabel(item) === normalizePhaseLabel(subPhase))
      );
      if (!alreadyUsed) {
        groups[groups.length - 1]?.subPhases.push(subPhase);
      }
    });
    return groups
      .map((group) => formatPhaseWithSubPhases(group.phase, group.subPhases))
      .join("\n");
  }

  function renderBlockSlide(model = {}, slide = {}) {
    const block = slide.block || {};
    const playerSummary = slide.playerSummary || {};
    const visual = renderReadonlyTacticalPlayback(block, renderExerciseVisual);
    const phase = formatBlockPhaseLine(block.phase, block.subPhase);
    const blockLabel = [
      block.label || slide.label || "Block",
    ]
      .filter(Boolean)
      .join(" ");
    const frameSlide = {
      id: slide.id || block.id || "block",
      type: "block",
      label: slide.label,
      accentColor: slide.accentColor || "#f59e0b",
      style: slide.style,
      shapes: slide.shapes,
      textBoxes: slide.textBoxes,
      textFieldStyles: slide.textFieldStyles,
      textOverrides: slide.textOverrides,
    };
    const phaseText = getSlideText(frameSlide, "block.phase", phase);
    return renderSlideFrame(
      model,
      frameSlide,
      `
        <section class="presentation-block-layout">
          <div class="presentation-block-visual">
            ${visual || `<div class="presentation-empty-visual">No visual</div>`}
          </div>
          <div class="presentation-block-copy">
            <div class="presentation-section-heading">
              ${renderEditableElement(model, frameSlide, "block.label", blockLabel, "span", "", { label: "Block label" })}
              ${renderEditableElement(model, frameSlide, "block.title", block.title || "Exercise", "h2", "", { label: "Block title" })}
              ${phaseText ? renderEditableElement(model, frameSlide, "block.phase", phaseText, "p", "", { label: "Block phase", multiline: true }) : ""}
            </div>
            <div class="presentation-block-details">
              ${renderTextBlock(model, frameSlide, "Objective", block.objective, "detail.objective")}
              ${renderTextBlock(model, frameSlide, "Organization", block.organization, "detail.organization")}
              ${renderTextBlock(model, frameSlide, "Team Principles & MG Principles", block.principles, "detail.principles")}
            </div>
          </div>
          <div class="presentation-block-players">
            ${renderPlayerPanel(model, frameSlide, "Not in this block", playerSummary.nonParticipants || [], "Everyone available is included.", {
              keyPrefix: "players.notInBlock",
              inlineCount: true,
              muted: true,
            })}
          </div>
        </section>
      `
    );
  }

  return { renderBlockSlide };
}
