import { focusEditor } from "./leadership-focus.mjs";
import { retentionEditor } from "./retention.mjs";
import { seasonSummary } from "./passport.mjs";
import { experimentEditor, observationContext } from "./experiments.mjs";
import { areaFields, listFields, profileFields, statuses, owners } from "./library.mjs";
import { area, button, check, displayDate, e, field, focusSelect, grid, lines, notes, select, unique } from "./ui.mjs";
import { shiftMonths } from "./process.mjs";
import { leadershipSummary, reflectionForm } from "./leadership.mjs";

function profile(model, row) {
  const { library } = model;
  const { plan, role, department } = row;
  const choices = (value, list) => ["", ...unique([value, ...list])];
  return grid(select("role", "Professional role", choices(role, [...library.roles, ...model.staff.map(s => s.role)]), role)
    + select("department", "Department", choices(department, library.departments), department))
    + notes(profileFields, plan.profile);
}

function focus(model, row, ref) {
  const a = row.areas.find(item => item.id === ref) || { slot: ref, startDate: model.today, reviewDate: shiftMonths(model.today, 3) };
  const catalog = model.library.competencies.map(c => [c.id, c.name]).sort((a, b) => a[1].localeCompare(b[1]));
  return `<p class="sd-hint">Identify a focus, explore why it matters and agree on something to try.</p>
    ${select("competencyId", "Competency", [["", "Individual focus"], ...catalog], a.competencyId)}
    <div data-custom ${a.competencyId ? "hidden" : ""}>${field("name", "Individual focus name", a.name, "text", 'maxlength="120"')}</div>
    <div data-guide></div>${check("strength", "Build on a super strength", a.strength)}
    ${grid(notes({ current: ref === "primary" || ref === "secondary" ? "Starting point" : "Current state", desired: areaFields.desired }, a))}
    ${area("actions", "What will you try?", a.actions)}
    <details><summary>Why, support & evidence</summary>
      ${notes({ why: areaFields.why, support: areaFields.support, evidence: areaFields.evidence }, a)}
    </details>
    ${grid(field("startDate", "Start date", a.startDate, "date", "required") + field("reviewDate", "Review date", a.reviewDate, "date", "required"))}
    ${select("status", "Development status", statuses, a.status)}
    <small>Use conversations, observations and evidence to decide what has changed.</small>`;
}

export function competencyGuide(c) {
  return `<p>${e(c.definition)}</p>${Object.entries(listFields).map(([key, label]) =>
    `<h4>${label}</h4>${lines(c[key])}`).join("")}`;
}

function editCompetency(library, c) {
  return `${grid(field("name", "Name", c.name, "text", 'required maxlength="120"') +
    select("category", "Category", ["Core", "Professional"], c.category))}
    <fieldset data-departments ${c.category === "Professional" ? "" : "hidden"}><legend>Departments</legend>
    ${grid(library.departments.map(d => `<label class="sd-check"><input type="checkbox" name="departments" value="${e(d)}"
      ${c.departments?.includes(d) ? "checked" : ""}>${e(d)}</label>`).join(""))}</fieldset>
    ${area("definition", "Definition", c.definition, 'maxlength="1500" required')}
    <small>Write one item per line in each section.</small>
    ${Object.entries(listFields).map(([key, label]) => area(key, label, c[key]?.join("\n"), "required")).join("")}`;
}

function libraryDialog({ library, admin }, type, ref) {
  const competency = library.competencies.find(c => c.id === ref);
  if (type === "competency") return [competency.name, competencyGuide(competency) +
    (admin ? button("competencyEdit", "Edit competency", ref) : ""), ""];
  if (type === "competencyEdit") return [ref ? "Edit competency" : "New competency", editCompetency(library, competency || {})];
  if (type === "taxonomy") return ["Departments & roles",
    `<small>These terms describe a job. They do not grant account permissions.</small>
    ${grid(select("kind", "Add to", [["departments", "Departments"], ["roles", "Professional roles"]]) +
      field("name", "Name", "", "text", 'required maxlength="120"'))}
    <h4>Departments</h4><p>${e(library.departments.join(" · "))}</p>
    <h4>Additional roles</h4><p>${e(library.roles.join(" · ") || "No custom roles yet.")}</p>`, "Add"];
  const t = library.templates.find(item => item.id === ref);
  return admin ? ["Meeting template",
    field("name", "Meeting name", t.name, "text", "required") +
    field("frequency", "Frequency description", t.frequency, "text", "required") +
    grid(field("duration", "Duration in minutes", t.duration, "number", "required min=5 max=480") +
      field("interval", "Interval in months", t.interval, "number", "required max=36 min=" + (t.id === "initial" ? 0 : 1))) +
    (t.id === "initial" ? "<small>Use zero for a one-off conversation.</small>" : "") +
    area("questions", "Questions · one per line", t.questions.join("\n"), "required class=sd-draft")]
    : [t.name, `<p>${e(t.frequency)} · ${t.duration} min</p>${lines(t.questions)}`, ""];
}

export function commitmentFields(plan, today, prefix = "") {
  const id = key => prefix + key;
  return field(id("action"), "Action", "", "text", 'maxlength="1000" required') +
    grid(select(id("owner"), "Responsible person", Object.entries(owners)) +
      field(id("dueDate"), "Due date", today, "date", "required")) + focusSelect(plan, "", id("areaId"));
}

export function formContents(model, row, type, ref, reportFocus) {
  if (["competency", "competencyEdit", "taxonomy", "template"].includes(type)) return libraryDialog(model, type, ref);
  if (type === "passport") return ["Season summary", seasonSummary(model, row, ref, reportFocus), ""];
  if (type === "leadershipFocus") return focusEditor(model, ref);
  if (type === "leadership") return ["My leadership", leadershipSummary(model, ref || undefined), ""];
  const { plan, staff } = row;
  switch (type) {
    case "assign": return ["Responsible manager",
      `<p>The manager is responsible for follow-up. Only the platform owner can open SDP.</p>` +
      select("managerId", "Manager", [["", "Unassigned"], ...model.staff.filter(s => s.id !== staff.id).map(s => [s.id, s.name])], staff.managerId)];
    case "profile": return ["Professional Profile", profile(model, row)];
    case "share": return ["Shared feedback", "<p>Keep feedback here to discuss with the staff member. Saving does not send it or grant access.</p>" +
      area("sharedFeedback", "Feedback for " + staff.name, plan.sharedFeedback), "Save feedback"];
    case "area": return [(row.areas.find(a => a.id === ref)?.slot || ref) === "primary" ? "Primary Focus" : "Secondary Focus", focus(model, row, ref)];
    case "archive": return ["Complete & archive", `<p>${e(row.areas.find(a => a.id === ref).name)} will remain in the Development Journey.</p>` +
      area("details", "What has changed?"), "Complete & archive"];
    case "commitment": return ["Add commitment", commitmentFields(plan, model.today)];
    case "followUp": {
      const item = row.open.find(c => c.id === ref);
      return ["Follow up", `<p>${e(item.action)}</p><small>${owners[item.owner]} · Due ${displayDate(item.dueDate)}</small>` +
        select("status", "Outcome", [["completed", "Complete"], ["open", "Reschedule"], ["cancelled", "Cancel commitment"]]) +
        `<div data-due hidden>${field("dueDate", "New due date", item.dueDate, "date")}</div>` + area("details", "Follow-up note")];
    }
    case "linkObservation": return ["Link observation to focus",
      `<p>${e(plan.observations.find(o => o.id === ref)?.observation)}</p>` +
      select("areaId", "Development area", [["", "Choose a focus"], ...row.areas.map(a => [a.id, a.name])], "", "required"), "Link to focus"];
    case "retention": return retentionEditor(row, ref, model.today);
    case "experiment": case "reviewExperiment": return experimentEditor(row, type, ref, model.today);
    case "observation": {
      const { label, context } = observationContext(row, ref, model.today);
      return ["Add observation",
        `<strong data-observation-focus ${label ? "" : "hidden"}>${e(label)}</strong>` +
        area("observation", "What did you see or hear?", "", 'required maxlength="4000" placeholder="Describe one moment…"') +
        `<div class="sd-tools sd-speech"><button type="button" data-dictate hidden>Dictate</button>
          <small data-speech-status role="status">Type or use your keyboard’s dictation.</small></div>
        <small><span data-observed>Today</span> · Formal record</small>
        <details data-observation-details><summary>More details</summary>${context}
          ${area("reflection", "Observer’s reflection · formal record")}
          ${field("question", "Follow-up question")}${field("attachment", "Video, image or document · up to 50 MB", "", "file",
            'accept=".pdf,.docx,.png,.jpg,.jpeg,.webp,.mp4,.mov,.webm"')}</details>`, "Save observation"];
    }
    case "reflection": return ["Leadership reflection", reflectionForm(), "Save privately"];
  }
}
