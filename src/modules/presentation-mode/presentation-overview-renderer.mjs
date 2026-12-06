function getLoadMeterModel(value = "") {
  const label = String(value || "").trim() || "Not set";
  const key = label.toLowerCase();
  if (key.includes("match") || key.includes("high")) {
    return { label, level: 5, tone: "match", color: "#d92d3f", soft: "rgba(217, 45, 63, .18)", glow: "rgba(217, 45, 63, .34)", angle: 68 };
  }
  if (key.includes("hard") || key.includes("medium-high") || key.includes("medium high")) {
    return { label, level: 4, tone: "hard", color: "#f57c2b", soft: "rgba(245, 124, 43, .18)", glow: "rgba(245, 124, 43, .32)", angle: 34 };
  }
  if (key.includes("moderate") || key === "medium") {
    return { label, level: 3, tone: "moderate", color: "#d9a514", soft: "rgba(217, 165, 20, .18)", glow: "rgba(217, 165, 20, .3)", angle: 0 };
  }
  if (key.includes("low")) {
    return { label, level: 2, tone: "low", color: "#1f9d61", soft: "rgba(31, 157, 97, .18)", glow: "rgba(31, 157, 97, .32)", angle: -34 };
  }
  if (key.includes("recovery") || key.includes("light")) {
    return { label, level: 1, tone: "recovery", color: "#74c69d", soft: "rgba(116, 198, 157, .16)", glow: "rgba(116, 198, 157, .28)", angle: -68 };
  }
  if (key.includes("off") || key === "not set" || key === "none") {
    return { label, level: 0, tone: "neutral", color: "#94a3b8", soft: "rgba(148, 163, 184, .13)", glow: "rgba(148, 163, 184, .22)", angle: -76 };
  }
  return { label, level: 3, tone: "moderate", color: "#d9a514", soft: "rgba(217, 165, 20, .18)", glow: "rgba(217, 165, 20, .3)", angle: 0 };
}

function getPitchTone(value = "") {
  const key = String(value || "").trim().toLowerCase();
  if (!key || key === "not set" || key === "none") return "empty";
  if (key.includes("gym") || key.includes("recovery")) return "gym-recovery";
  if (key === "ssg" || key.includes("small")) return "ssg";
  if (key === "msg" || key.includes("9")) return "msg";
  if (key === "bsg" || key.includes("full")) return "bsg";
  if (key === "lsg" || key.includes("large")) return "lsg";
  if (key.includes("half")) return "half-pitch";
  if (key.includes("final")) return "final-third";
  return key.replace(/[^a-z0-9]+/g, "-");
}

export function createPresentationOverviewRenderer({
  escapeHtml, renderSlideFrame, renderEditableElement, renderEditableTextArea,
  getSlideText, getStableTextKey, getInitials, getParticipationLabel, getParticipationTone,
  normalizePhaseLabel, getPhaseLibraryEntryForSubPhase,
}) {
  function renderOverviewMetric(model = {}, slide = {}, label, value, className = "", keyPrefix = "") {
    return `
      <div class="presentation-overview-metric ${escapeHtml(className)}">
        ${renderEditableElement(model, slide, `${keyPrefix}.label`, label, "span", "", { label })}
        ${renderEditableElement(model, slide, `${keyPrefix}.value`, value || "Not set", "strong", "", { label: `${label} value` })}
      </div>
    `;
  }

  function renderOverviewVideoMetric(model = {}, slide = {}, videoValue = "", notesValue = "") {
    const notes = getSlideText(slide, "overview.video.notes", notesValue || "").trim();
    return `
      <div class="presentation-overview-metric is-video">
        ${renderEditableElement(model, slide, "overview.video.label", "Video", "span", "", { label: "Video label" })}
        ${renderEditableElement(model, slide, "overview.video.value", videoValue || "None", "strong", "", { label: "Video value" })}
        ${notes ? renderEditableTextArea(model, slide, "overview.video.notes", notes, "class=\"presentation-overview-video-notes\"", { label: "Video notes" }) : ""}
      </div>
    `;
  }

  function renderPitchSizeMetric(model = {}, slide = {}, value = "") {
    const label = String(value || "").trim() || "Not set";
    const tone = getPitchTone(label);
    return `
      <div class="presentation-overview-metric is-pitch is-pitch-size">
        ${renderEditableElement(model, slide, "overview.pitch.label", "Pitch", "span", "", { label: "Pitch label" })}
        <strong>
          <span class="periodization-pitch-icon is-${escapeHtml(tone)}" aria-hidden="true">
            <span class="periodization-pitch-lines"></span>
            <span class="periodization-pitch-highlight"></span>
          </span>
          ${renderEditableElement(model, slide, "overview.pitch.value", label, "span", "class=\"presentation-pitch-text\"", { label: "Pitch value" })}
        </strong>
      </div>
    `;
  }

  function renderOverviewLoadMetric(model = {}, slide = {}, value = "") {
    const load = getLoadMeterModel(value);
    return `
      <div
        class="presentation-overview-metric is-load is-${escapeHtml(load.tone)} is-level-${escapeHtml(String(load.level))}"
        style="--presentation-load-angle: ${escapeHtml(String(load.angle))}deg; --presentation-load-color: ${escapeHtml(load.color)}; --presentation-load-soft: ${escapeHtml(load.soft)}; --presentation-load-glow: ${escapeHtml(load.glow)};"
      >
        ${renderEditableElement(model, slide, "overview.load.label", "Planned Load", "span", "", { label: "Planned load label" })}
        <strong class="presentation-load-value" aria-label="${escapeHtml(`Physical load: ${load.label}`)}">
          <i style="background:${escapeHtml(load.color)}" aria-hidden="true"></i>${escapeHtml(load.label)}
        </strong>
      </div>
    `;
  }

  function getOverviewPhaseParts(value = "") {
    const values = Array.isArray(value) ? value : String(value || "").split(/\s*(?:\/|,|;|\n)\s*/);
    return values.map((part) => String(part || "").trim()).filter(Boolean);
  }

  function buildOverviewPhaseGroups(phaseValue = "", subPhaseValue = "") {
    const explicitPhases = getOverviewPhaseParts(phaseValue);
    const subPhases = getOverviewPhaseParts(subPhaseValue);
    const inferredPhases = subPhases
      .map((subPhase) => getPhaseLibraryEntryForSubPhase(subPhase)?.[0] || "")
      .filter(Boolean)
      .filter((phase, index, phases) => phases.findIndex((item) => normalizePhaseLabel(item) === normalizePhaseLabel(phase)) === index);
    const phases = explicitPhases.length ? explicitPhases : inferredPhases;
    const groups = (phases.length ? phases : ["Not set"]).map((phase) => ({
      phase,
      subPhases: [],
      key: normalizePhaseLabel(phase),
    }));
    const groupByKey = new Map(groups.map((group) => [group.key, group]));
    const leftovers = [];

    subPhases.forEach((subPhase) => {
      const entry = getPhaseLibraryEntryForSubPhase(subPhase);
      const phase = entry?.[0] || "";
      const phaseKey = normalizePhaseLabel(phase);
      const subPhaseKey = normalizePhaseLabel(subPhase);
      if (phaseKey && phaseKey === subPhaseKey) {
        return;
      }
      if (phaseKey && groupByKey.has(phaseKey)) {
        groupByKey.get(phaseKey).subPhases.push(subPhase);
        return;
      }
      if (groups.length === 1 && groups[0].phase !== "Not set") {
        groups[0].subPhases.push(subPhase);
        return;
      }
      leftovers.push(subPhase);
    });

    if (leftovers.length) {
      groups.push({
        phase: "Additional Focus",
        subPhases: leftovers,
        key: "additional-focus",
      });
    }
    return groups;
  }

  function renderOverviewPhaseSummary(model = {}, slide = {}, phaseValue = "", subPhaseValue = "") {
    const phaseGroups = buildOverviewPhaseGroups(phaseValue, subPhaseValue);
    return `
      <article class="presentation-day-overview">
        ${renderEditableElement(model, slide, "overview.phase.label", "Phase", "span", "", { label: "Phase label" })}
        <div class="presentation-day-phase-list">
          ${phaseGroups
            .map((group, index) => {
              const fieldKey = getStableTextKey(group.phase, `phase-${index + 1}`);
              const subPhaseText = group.subPhases.join(" / ");
              const phaseField = index === 0 ? "overview.phase.value" : `overview.phase.${fieldKey}.value`;
              const subPhaseField = index === 0 ? "overview.subPhase.value" : `overview.phase.${fieldKey}.subPhase`;
              return `
                <div class="presentation-day-phase-item">
                  ${renderEditableElement(model, slide, phaseField, group.phase, "strong", "class=\"presentation-day-phase-value\"", { label: "Phase value" })}
                  ${
                    subPhaseText
                      ? `<em class="presentation-day-subphase">(${renderEditableElement(model, slide, subPhaseField, subPhaseText, "span", "", { label: "Sub phase value" })})</em>`
                      : ""
                  }
                </div>
              `;
            })
            .join("")}
        </div>
      </article>
    `;
  }

  function renderRecommendationAvatar(player = {}) {
    const photoUrl = String(player.photoUrl || player.avatarUrl || player.imageUrl || "").trim();
    const label = String(player.name || "Player").trim();
    if (photoUrl) {
      return `
        <span class="presentation-medical-avatar has-photo">
          <img src="${escapeHtml(photoUrl)}" alt="${escapeHtml(label)}" loading="lazy" />
        </span>
      `;
    }
    return `<span class="presentation-medical-avatar">${escapeHtml(getInitials(label).toUpperCase())}</span>`;
  }

  function renderMedicalRecommendation(model = {}, slide = {}, item = {}, index = 0) {
    const player = item.player || {};
    const participation = item.participation;
    const participationLabel = getParticipationTone(participation) === "unset" ? "Not set" : getParticipationLabel(participation);
    const tone = getParticipationTone(participation);
    const key = getStableTextKey(player.id || player.name, `player-${index + 1}`);
    const participationKey = getStableTextKey(participationLabel, "participation");
    return `
      <article class="presentation-medical-player is-${escapeHtml(tone)}">
        ${renderRecommendationAvatar(player)}
        ${renderEditableElement(model, slide, `medical.${key}.name`, player.name || "Player", "strong", "", { label: "Player name" })}
        ${renderEditableElement(model, slide, `medical.${key}.participation.${participationKey}`, participationLabel, "span", "", { label: "Player participation" })}
      </article>
    `;
  }

  function renderMedicalRecommendationsPanel(model = {}, slide = {}, items = []) {
    const unsetCount = items.filter(item => getParticipationTone(item.participation) === "unset").length;
    return `
      <section class="presentation-medical-overview" aria-label="Medical participation recommendations">
        <header class="presentation-overview-panel-heading"><h3>Player participation</h3><span>${items.length} players${unsetCount ? ` · ${unsetCount} not set` : ""}</span></header>
        <div class="presentation-medical-list">
          ${
            items.length
              ? items.map((item, index) => renderMedicalRecommendation(model, slide, item, index)).join("")
              : renderEditableElement(
                  model,
                  slide,
                  "medical.empty",
                  "No medical recommendations for this day.",
                  "p",
                  "",
                  { label: "Empty medical recommendation text" }
                )
          }
        </div>
      </section>
    `;
  }

  function renderOverviewSlide(model = {}, slide = {}) {
    const periodization = model.periodization || {};
    const overviewSlide = slide.id ? slide : model.slides?.find((item) => item.type === "overview") || {};
    const frameSlide = {
      id: overviewSlide.id || "overview",
      type: "overview",
      label: "Overview",
      accentColor: overviewSlide.accentColor || "#22c55e",
      style: overviewSlide.style,
      shapes: overviewSlide.shapes,
      textBoxes: overviewSlide.textBoxes,
      textFieldStyles: overviewSlide.textFieldStyles,
      textOverrides: overviewSlide.textOverrides,
    };
    const matchPhases = (Array.isArray(periodization.matchPhases) ? periodization.matchPhases : []).filter(Boolean);
    const phaseValue = matchPhases.length ? matchPhases : periodization.seasonPhase || periodization.sessionType;
    const subPhaseValue = (Array.isArray(periodization.subPhases) ? periodization.subPhases : []).filter(Boolean);
    const hasBlocks = (model.blocks || []).length > 0;
    const hasValue = (field, value) => {
      const text = getSlideText(frameSlide, field, value || "").trim();
      return text && !/^(not set|none)$/i.test(text);
    };
    const pitch = periodization.pitchSize || model.pitchLabel;
    const hasVideo = hasValue("overview.video.value", periodization.preTrainingVideo) || hasValue("overview.video.notes", periodization.preTrainingNotes);
    return renderSlideFrame(
      model,
      frameSlide,
      `
        <section class="presentation-overview is-session-brief${hasBlocks ? " has-session-plan" : " is-unplanned"}">
          <div class="presentation-section-heading">
            ${renderEditableElement(model, frameSlide, "overview.heading", "Training Overview", "h2", "", { label: "Overview heading" })}
          </div>
          <div class="presentation-overview-facts">
            ${renderOverviewLoadMetric(model, frameSlide, model.loadLabel)}
            ${hasValue("overview.pitch.value", pitch) ? renderPitchSizeMetric(model, frameSlide, pitch) : ""}
            ${hasValue("overview.matchDay.value", periodization.matchDay) ? renderOverviewMetric(model, frameSlide, "Match Day", periodization.matchDay, "is-match-day", "overview.matchDay") : ""}
            ${renderOverviewPhaseSummary(model, frameSlide, phaseValue, subPhaseValue)}
          </div>
          <div class="presentation-overview-grid">
            <section class="presentation-overview-plan" aria-label="Session plan">
              ${hasBlocks ? `<header class="presentation-overview-panel-heading"><h3>Session plan</h3><span>${model.blocks.length} ${model.blocks.length === 1 ? "block" : "blocks"}</span></header>` : ""}
            <div class="presentation-block-flow">
              ${(model.blocks || [])
                .map((block, index) => {
                  const blockKey = getStableTextKey(block.id || block.label || block.title, `block-${index + 1}`);
                  const slideIndex = model.slides?.findIndex(candidate => candidate.type === "block" && candidate.block?.id === block.id) ?? -1;
                  return `
                    <article>
                      ${renderEditableElement(model, frameSlide, `overview.${blockKey}.label`, block.label || `Block ${index + 1}`, "span", "", { label: "Overview block label" })}
                      ${renderEditableElement(model, frameSlide, `overview.${blockKey}.title`, block.title || "Exercise", "strong", "", { label: "Overview block title" })}
                      ${slideIndex >= 0 ? `<button type="button" data-presentation-goto="${slideIndex}" aria-label="${escapeHtml(`Open ${block.label || `Block ${index + 1}`}`)}" title="Open block">↗</button>` : ""}
                    </article>
                  `;
                })
                .join("") ||
                `<article class="is-empty">
                  ${renderEditableElement(model, frameSlide, "overview.empty.label", "Plan", "span", "", { label: "Empty plan label" })}
                  ${renderEditableElement(model, frameSlide, "overview.empty.title", "No blocks planned", "strong", "", { label: "Empty plan title" })}
                  ${renderEditableElement(model, frameSlide, "overview.empty.meta", "Open Session Planner to build the training.", "small", "", { label: "Empty plan meta" })}
                </article>`}
            </div>
            ${hasVideo ? renderOverviewVideoMetric(model, frameSlide, periodization.preTrainingVideo, periodization.preTrainingNotes) : ""}
            </section>
            ${renderMedicalRecommendationsPanel(model, frameSlide, model.medicalRecommendations || [])}
          </div>
        </section>
      `
    );
  }

  return { renderOverviewSlide };
}
