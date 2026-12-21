import { periodizationOptionLibrary } from "./periodization-state.mjs";

// Both editors share the controls. Only the Periodization board uses the coach order and folds.
export function renderEditForm(day, board, {
  renderSelectField, renderTextField, renderTextAreaField, multi, getLoadTone, renderPreview,
}) {
  const select = (label, key, className = "") => renderSelectField(label, key, day[key],
    periodizationOptionLibrary[key], className, board ? renderPreview(key, day[key]) : "");
  const text = (label, key) => renderTextField(label, key, day[key]);
  const notes = (label, key, className = "") => renderTextAreaField(label, key, day[key], className);
  const block = (label, key) => renderTextField(label, key, day[key], "periodizationBlockOptions");

  const season = select("Season Phase", "seasonPhase");
  const schedule = select("Day Schedule", "daySchedule");
  const md = select("Match Day", "matchDay");
  const type = select("Session Type", "sessionType");
  const nutrition = text("Nutrition Plan", "nutritionPlan");
  const load = select("Physical Load", "physicalLoad", `is-load-${getLoadTone(day.physicalLoad)}`);
  const pitch = select("Pitch Size", "pitchSize");
  const setup = board ? [schedule, type, md, season, load, pitch, nutrition]
    : [season, schedule, md, type, nutrition, load, pitch];
  const tactical = [multi("matchPhases"), multi("subPhases"), text("GK Focus", "gkFocus"),
    multi("teamPrinciples"), multi("miniGamePrinciples")];
  const preparation = [select("Pre-Training Video", "preTrainingVideo"), text("Psychological Focus", "psychologicalFocus"),
    notes("Video Notes", "preTrainingNotes"), notes("Psychological Notes", "psychologicalNotes")];
  const blocks = [block("Warm Up", "warmUp"), block("Block 1", "block1"), block("Block 2", "block2"),
    block("Block 3", "block3"), block("Block 4", "block4"), notes("Session Notes", "sessionNotes", "periodization-field-wide")];
  const links = [text("Session Plan Link", "sessionPlanLink"), text("Session Video Link", "sessionVideoLink"),
    text("Session GPS Report Link", "sessionGpsReportLink")];

  function group(key, title, fields, fold = false) {
    const grid = `<div class="periodization-field-grid${key === "blocks" ? " periodization-block-grid" : ""}">${fields.join("")}</div>`;
    if (!board) return `<section class="periodization-form-section"><h3>${title}</h3>${grid}</section>`;
    if (fold) return `<details data-edit-section="${key}"><summary>${title}</summary>${grid}</details>`;
    return `<section data-edit-section="${key}"><h3>${title}</h3>${grid}</section>`;
  }

  const prep = group("preparation", "Preparation", preparation, true);
  const focus = group("tactical", board ? "Tactical focus" : "Tactical Focus", tactical);
  return `<div class="periodization-form-grid">
    ${group("setup", board ? "Day setup" : "Day Setup", setup)}
    ${board ? focus + prep : prep + focus}
    ${group("blocks", board ? "Training blocks" : "Training Blocks", blocks, true)}
    ${group("links", "Links", links, true)}
  </div>`;
}
