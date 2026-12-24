import { categories, continuationSeasons, sources, directions, summaryTopics } from "./domain.mjs";
import { cadences } from "./cadence.mjs";
import { renderNoteHistory, savedSummary } from "./summary.mjs";
import { renderDocument } from "./document.mjs";
import { icon } from "./visuals.mjs";
import { areas, button, caption, dateRange, displayDate, e, frequency, nextReview, originNote, seasonDates, seasonLabel,
  select, sourceBlocks, targetSeasons } from "./ui.mjs";

function text(name, label, max, value = "", required = true, rows = 3) {
  return `<label>${e(label)}<textarea name="${name}" maxlength="${max}" rows="${rows}" ${required ? "required" : ""}>${e(value)}</textarea></label>`;
}

export function date(name, label, value = "", season, earliest) {
  const { min, max } = dateRange(season, earliest);
  return `<label>${label}<input type="date" name="${name}" required value="${e(value)}" min="${e(min)}" max="${e(max)}"></label>`;
}

function todayInSeason(today, season, earliest) {
  const { min, max } = dateRange(season, earliest);
  return today >= min && today <= max ? today : "";
}

export function wrapper(title, body, save) {
  return `<form autocomplete="off" method="dialog">
    <header class="sr-between"><h2 id="sr-title">${e(title)}</h2><span class="sr-private">Only you</span></header>
    <div class="sr-body">${body}</div>
    <footer><p role="alert" data-sr-error></p>
      <div class="sr-tools">${button("cancel", save ? "Cancel" : "Close")}
      ${save ? `<button type="submit" class="sr-primary">${e(save)}</button>` : ""}</div>
    </footer></form>`;
}

export function preview({ model, season }, parsed) {
  return wrapper("Private preview", `
    <div class="sr-preview-scope">
      <div>${caption("Club and team")}<strong>${e(model.clubName)} · ${e(model.teamName)}</strong></div>
      <div>${caption("Season")}<strong>${e(season.label)}</strong>${caption(seasonDates(season))}</div>
      <div>${caption("Account")}<strong>${e(model.actorName)}</strong></div>
    </div>
    ${renderDocument(parsed)}
    <label class="sr-confirm"><input type="checkbox" name="confirmed" required>
      I have checked the text, team and season. Save this private original for ${e(season.label)}. It cannot be replaced.
    </label><small>No follow-ups will be created.</small>`, "Import privately");
}

// Older notes may already have classifications. They stay editable without
// turning a new reflection into a form based on the imported season document.
function savedClassifications(note) {
  if (!note?.area && !note?.category && !note?.source) return "";
  return `<div class="sr-fields">
    ${note.area ? select("area", "Area", areas(), note.area, "No area") : ""}
    ${note.category ? select("category", "Category", categories, note.category, "No category") : ""}
    ${note.source ? select("source", "Source", sources, note.source, "No source") : ""}
  </div>`;
}

export function reflection({ model, season, today }, note, idp) {
  const initialDate = note?.date || today;
  const open = idp && model.followUps.filter(f => f.status === "open" && f.seasonId === season.id);
  const canPlan = !note || targetSeasons(model, note).length > 0;
  const hasDetails = note?.decision || note?.rationale || note?.lesson || note?.direction;
  return wrapper(note ? "Edit reflection" : "Add Reflection", `
    <div class="sr-compose">
      <div class="sr-between sr-compose-date">
        ${date("date", "Date", initialDate, season)}
        ${caption(season.label)}
      </div>
      <div class="sr-date-hint sr-between" hidden>
        <small id="sr-date-help" role="status">Choose a date between ${e(displayDate(season.startsOn))} and ${e(displayDate(season.endsOn))}.</small>
        <button type="button" class="sr-link" data-sr-boundary></button>
      </div>
      ${idp || note?.idp ? '<small>Linked to IDP focus · Nothing is sent to IDP.</small>' : ""}
      ${open?.length ? `<div class="sr-tools">${select("attach", "Use as evidence for a check-in", open.map(f => [f.id, f.agreement]), "", "Choose a follow-up")}
        ${button("attach", "Open check-in")}</div>` : ""}
      <div class="sr-writing">
        <div class="sr-between">
          <label for="sr-observation">Reflection</label>
          <div class="sr-tools sr-voice">
            <select aria-label="Spoken language" data-speech-language>
              <option value="sv" lang="sv">Svenska</option><option value="en" lang="en">English</option>
            </select>
            <button type="button" data-dictate>${icon("mic")}<span>Record</span></button>
          </div>
        </div>
        <div class="sr-speech-info" hidden>
          <small role="status" data-speech-status></small>
          <button type="button" class="sr-link" data-speech-setup hidden>Download</button>
        </div>
        <textarea name="observation" id="sr-observation" placeholder="What do you want to remember?" maxlength="4000" rows="7" required>${e(note?.text)}</textarea>
        <div class="sr-tools sr-clip" hidden>
          <audio controls preload="metadata" controlslist="nodownload noplaybackrate" aria-label="Temporary recording"></audio>
          <button type="button" class="sr-link" data-speech-retry hidden>Retry</button>
          <button type="button" class="sr-link" data-speech-clear>Remove audio</button>
        </div>
      </div>
      <div class="sr-compose-actions">
        ${canPlan ? '<label class="sr-confirm"><input type="checkbox" name="plan">Plan a follow-up</label>' : ""}
        <details ${hasDetails ? "open" : ""}><summary>More options</summary>
          <div class="sr-compose-options">
            ${text("decision", "Decision", 2000, note?.decision, false, 2)}
            ${text("rationale", "Why", 2000, note?.rationale, false, 2)}
            ${text("lesson", "Lesson", 2000, note?.lesson, false, 2)}
            ${select("direction", "Season summary", directions, note?.direction, "No topic")}
            ${savedClassifications(note)}
          </div>
        </details>
      </div>
      ${note ? renderNoteHistory(note) : ""}
    </div>`, note ? "Save changes" : "Save reflection");
}

export function viewNote(note, archive, idpEnabled, model) {
  return wrapper(archive ? "Archive reflection?" : "Original reflection", `
    ${caption(model && seasonLabel(model, note.seasonId), displayDate(note.date), note.category, note.source, note.archivedAt && "Archived")}
    <p>${e(note.text)}</p>
    ${note.decision ? `<h3>Decision</h3><p>${e(note.decision)}</p>` : ""}
    ${note.rationale ? `<h3>Reason</h3><p>${e(note.rationale)}</p>` : ""}
    ${note.direction ? caption("Season Summary", note.direction) : ""}
    ${note.lesson ? `<h3>Lesson</h3><p>${e(note.lesson)}</p>` : ""}
    ${archive ? "" : renderNoteHistory(note)}
    ${!archive && note.idp && idpEnabled ? button("idp", "Open IDP focus", note.id, "sr-link") : ""}`,
    archive ? "Archive reflection" : "");
}

export function repeatFields(item) {
  const options = cadences.filter(c => !item || c !== "matches-5").map(c => [c, frequency({ cadence: c })]);
  return `${select("cadence", "Repeat", options, item?.cadence, "Once")}
    <label hidden>Number of days<input type="number" inputmode="numeric" name="intervalDays" min="1" step="1"
      required disabled value="${e(item?.intervalDays)}"></label>
    ${item ? "" : `<label hidden>First match number<input type="number" inputmode="numeric" name="firstMatch"
      min="5" step="5" required disabled value="5"><small>Count from the season start. Choose 5, 10, 15 or later.</small></label>`}`;
}

function agreement(block, index, note) {
  const initial = (block?.text || note.text).slice(0, 1000);
  if (note) {
    return `<section class="sr-proposal" data-item="${index}">
      <fieldset>${text("agreement", "What do you want to follow up?", 1000, initial, true, 2)}
        <div class="sr-fields">${date("dueDate", "Next check-in")}${repeatFields()}</div>
        <details><summary>Add a person</summary>
          <label>Follow up with<input name="contact" maxlength="160" placeholder="Name or role"></label>
        </details>
      </fieldset></section>`;
  }
  return `<section class="sr-proposal" data-item="${index}">
    <div class="sr-between"><strong>${e(block.area || block.section)}</strong>
      ${index ? `<label class="sr-confirm"><input type="checkbox" name="merge">Merge with previous</label>` : ""}
    </div>
    <blockquote>${e(block.text)}</blockquote>
    <fieldset>${text("agreement", "Agreement", 1000, initial)}
      <div class="sr-fields">${select("category", "Category", categories, "", "Choose category")}
        <label>Follow up with<input name="contact" maxlength="160" placeholder="Name or role (optional)"></label>
        ${repeatFields()}
        ${date("dueDate", "Next check-in")}</div>
    </fieldset></section>`;
}

export function activation({ model, season }, blocks, note) {
  const targets = targetSeasons(model, note, blocks.map(block => block.id));
  if (!targets.length) return wrapper("Plan a follow-up", "<p>No season is available for this selection. Check existing follow-ups or add a later season in Admin.</p>");
  const initial = note && targets.some(s => s.id === season.id) ? season.id : targets.length === 1 ? targets[0].id : "";
  const options = targets.map(s => [s.id, s.label]);
  return wrapper("Plan a follow-up", `
    ${note && targets.length === 1
      ? `<input type="hidden" name="target" value="${e(initial)}"><strong>${e(targets[0].label)}</strong>`
      : select("target", "Follow-up season", options, initial, "Choose a season", true)}
    <small data-sr-target>${e(initial ? seasonDates(targets.find(s => s.id === initial)) : "")}</small>
    <small>Reminders appear only in your Home bell. People you name are never notified.</small>
    ${note ? agreement(null, 0, note) : blocks.map((block, i) => agreement(block, i)).join("")}
    ${blocks.length > 1 ? "<small>Combined passages keep all original links and use the first agreement. Edit it to cover the full group.</small>" : ""}
    `, "Confirm follow-up");
}

function daysAfter(value, days) {
  return new Date(Date.parse(value) + days * 86400000).toISOString().slice(0, 10);
}

export function reschedule({ model, season, today }, item) {
  if (item.seasonId === season.id) {
    const last = item.history.at(-1);
    const earliest = [season.startsOn, today, originNote(model, item)?.date,
      last?.date && daysAfter(last.date, 1)].filter(Boolean).sort().at(-1);
    const choices = [[1, "Tomorrow"], [7, "Next week"]].map(([days, label]) => {
      const day = daysAfter(today, days);
      return day >= earliest && day <= season.endsOn && day !== item.dueDate ?
        button("quick-date", label, day) : "";
    }).join("");
    return wrapper("Reschedule follow-up", `
      ${caption(season.label, "Due " + displayDate(item.dueDate), frequency(item))}
      <h3>${e(item.agreement)}</h3>
      ${choices ? `<div class="sr-tools">${choices}</div>` : ""}
      ${date("nextDate", "Choose date", "", season, earliest)}
      <small>Your private reminder will move. No check-in will be recorded.</small>`, "Confirm new date");
  }
  return wrapper("Reschedule follow-up", `
    ${caption(seasonLabel(model, item.seasonId), "Due " + displayDate(item.dueDate))}
    <h3>${e(item.agreement)}</h3>
    <p>Move this follow-up to <strong>${e(season.label)}</strong>. Its original date and history stay linked.
      No check-in will be recorded.</p>
    ${date("nextDate", "New check-in date", "", season)}
    ${caption(seasonDates(season))}`, "Confirm new date");
}

const decisions = { keep: "Keep", adjust: "Adjust", close: "Close" };

export function lastCheckin(item) {
  const last = item.history.at(-1);
  if (!last) return "";
  const more = [];
  function line(label, value) {
    if (!value) return "";
    const chars = Array.from(value);
    if (chars.length > 140) more.push([label, value]);
    return `<div><strong>${label}</strong> · ${e(chars.length > 140 ? chars.slice(0, 139).join("").trimEnd() + "…" : value)}</div>`;
  }
  const focus = line(last.decision === "adjust" ? "Planned change" : "Look for", last.nextFocus);
  const lines = line("Action", last.action) + line("Last outcome", last.effect || "Unknown");
  if (last.rationale) more.push(["Why", last.rationale]);
  return `<div class="sr-last-checkin">
    <div class="sr-between"><strong>Last decision · ${e(decisions[last.decision] || "Unknown")}</strong>
      ${caption(displayDate(last.date))}</div>
    ${last.decision === "adjust" ? focus + lines : lines + focus}
    ${more.length ? `<details><summary>More from last check-in</summary>
      ${more.map(([label, value]) => `<p><strong>${label}</strong> · ${e(value)}</p>`).join("")}</details>` : ""}
  </div>`;
}

function checkinDecision() {
  return `<fieldset class="sr-decision"><legend>Decision</legend><div>
    ${Object.entries(decisions).map(([value, label]) => `<label>
      <input type="radio" name="decision" value="${value}" required><span>${label}</span></label>`).join("")}
  </div></fieldset>`;
}

function checkinSchedule(model, season, item) {
  const next = continuationSeasons(model, item);
  const options = [season, ...next].map(s => [s.id, s.label + " · " + seasonDates(s)]);
  return `<section class="sr-next-checkin" hidden>
    ${item.cadence === "matches-5" ? "" : `
      ${date("nextDate", "Next check-in", "", season)}
      <details><summary>Change schedule</summary><div class="sr-fields">
        ${repeatFields(item)}
        ${next.length ? select("nextSeasonId", "Season for next check-in", options, season.id) : ""}
      </div></details>`}
    <small data-sr-continuation aria-live="polite"></small>
  </section>`;
}

function summaryFields(summary) {
  return `<fieldset ${summary ? "" : "hidden disabled"}>
    ${select("summaryTopic", "Topic", summaryTopics, summary?.topic || "", "Choose a topic", true)}
    ${text("summaryText", "What should I remember?", 2000, summary?.text || "", true, summary ? 4 : 2)}
  </fieldset>`;
}

function checkinSummary() {
  return `<div class="sr-include-summary">
    <label class="sr-confirm"><input name="includeSummary" type="checkbox">Include in Season Summary</label>
    ${summaryFields()}
  </div>`;
}

export function historySummary({ model }, { item, entry }) {
  const saved = savedSummary(model, entry);
  const year = seasonLabel(model, entry.seasonId || item.seasonId);
  return wrapper("Season Summary", `
    ${caption(year, displayDate(entry.date))}
    <h3>${e(item.agreement)}</h3>
    <div class="sr-include-summary">
      ${summaryFields(saved || { text: entry.effect || entry.action })}
      ${saved ? `<label class="sr-confirm"><input name="removeSelection" type="checkbox">
        Remove from this topic</label>` : ""}
    </div>
    <small>Your original check-in stays in history.</small>`, "Save to summary");
}

export function checkin({ model, parsed, parsedBySeason, today }, item, link) {
  const note = originNote(model, item);
  const passages = note ? [note] : sourceBlocks(parsedBySeason ? parsedBySeason.get(item.sourceSeasonId) : parsed, item.blockIds);
  const season = model.seasons.find(s => s.id === item.seasonId);
  const last = item.history.at(-1);
  const hasPlan = last?.decision === "adjust" && last.nextFocus;
  const earliest = last?.date || note?.date;
  const initialDate = todayInSeason(today, season, earliest);
  return wrapper("Check in", `
    <div class="sr-checkin">
      <div class="sr-checkin-heading">
        <div>${caption(season.label, item.contact, frequency(item), nextReview(item))}
          <h3>${e(item.agreement)}</h3>
          ${item.focus && !hasPlan ? `<p>${e(item.focus)}</p>` : ""}
          ${item.cadence === "matches-5" ? `<small>Confirm after match ${e(item.nextMatch)}. Use the date you actually reviewed it.</small>` : ""}
          ${link ? "<strong>Evidence · Linked IDP focus</strong>" : ""}
          <details class="sr-checkin-source"><summary>Source · ${e(seasonLabel(model, item.sourceSeasonId))}</summary>
            ${item.focus && hasPlan ? `<p><strong>Original focus</strong> · ${e(item.focus)}</p>` : ""}
            ${passages.map(block => `<blockquote>${e(block.text)}</blockquote>`).join("")}</details>
        </div>
        <div>${date("date", "Check-in date", initialDate, season, earliest)}
          ${!initialDate ? caption(seasonDates(season)) : ""}</div>
      </div>
      ${lastCheckin(item)}
      <div class="sr-checkin-notes">
        ${text("action", "What happened?", 2000, "", true, 2)}
        ${text("effect", "What was the outcome? (optional)", 2000, "", false, 2)}
      </div>
      ${checkinDecision()}
      ${checkinSchedule(model, season, item)}
      <div class="sr-checkin-options">
        ${checkinSummary()}
        <details><summary>Why and what to look for next</summary>
          <div class="sr-checkin-notes">
            ${text("rationale", "Why did I make this decision?", 2000, "", false, 2)}
            ${text("nextFocus", "What do I want to see next?", 2000, "", false, 2)}
          </div>
        </details>
      </div>
    </div>`, "Save check-in");
}

export function buildCommand(form, editor, state) {
  const fields = new FormData(form);
  const { type, note, idp, item, blocks } = editor;
  const seasonId = state.season.id;
  const value = key => String(fields.get(key) || "").trim();
  if (type === "import") return { type, seasonId, text: editor.text, confirmed: fields.get("confirmed") === "on" };
  if (type === "archive") return { type, id: note.id };
  if (type === "reflection") return {
    type, id: note?.id, seasonId, date: value("date"), text: value("observation"),
    decision: value("decision"), rationale: value("rationale"), lesson: value("lesson"),
    ...((note?.direction || value("direction")) && { direction: value("direction") }),
    ...(fields.has("source") && { source: value("source") }),
    ...(fields.has("category") && { category: value("category") }),
    ...(fields.has("area") && { area: value("area") }), idp,
  };
  if (type === "reschedule" && item.seasonId === seasonId) {
    return { type: "rebook", id: item.id, seasonId, nextDate: value("nextDate") };
  }
  if (type === "reschedule") return {
    type, id: item.id, seasonId: item.seasonId, nextSeasonId: seasonId, nextDate: value("nextDate"),
  };
  if (type === "checkin-summary") return {
    type, id: item.id, entryId: editor.entry.id, seasonId: editor.entry.seasonId || item.seasonId,
    summary: fields.has("removeSelection") ? null : { topic: value("summaryTopic"), text: value("summaryText") },
  };
  if (type === "checkin") return {
    type, id: item.id, seasonId: item.seasonId, date: value("date"), action: value("action"), effect: value("effect"),
    ...(value("rationale") && { rationale: value("rationale") }),
    ...(value("nextFocus") && { nextFocus: value("nextFocus") }),
    ...(fields.has("includeSummary") && { summary: { topic: value("summaryTopic"), text: value("summaryText") } }),
    ...(fields.has("cadence") && { nextCadence: value("cadence") }),
    ...(value("cadence") === "custom" && { nextIntervalDays: Number(value("intervalDays")) }),
    ...(value("nextSeasonId") && value("nextSeasonId") !== item.seasonId && { nextSeasonId: value("nextSeasonId") }),
    decision: value("decision"), nextDate: value("nextDate"), link: idp,
  };
  if (type !== "activate") throw new Error("No action available.");
  const items = [];
  for (const row of form.querySelectorAll("[data-item]")) {
    const block = blocks[Number(row.dataset.item)];
    if (row.querySelector("[name=merge]")?.checked) {
      items.at(-1).blockIds.push(block.id);
      continue;
    }
    const { agreement, category, contact, dueDate, cadence, intervalDays, firstMatch } = row.querySelector("fieldset").elements;
    items.push({
      blockIds: block ? [block.id] : [], reflectionId: note?.id, agreement: agreement.value.trim(),
      category: category?.value ?? note?.category ?? "", contact: contact.value.trim(), dueDate: dueDate.disabled ? "" : dueDate.value,
      ...(cadence.value && { cadence: cadence.value }),
      ...(cadence.value === "custom" && { intervalDays: intervalDays.valueAsNumber }),
      ...(cadence.value === "matches-5" && { firstMatch: firstMatch.valueAsNumber }),
    });
  }
  return { type, seasonId: value("target"), items,
    ...(!note && Array.isArray(state.model.additionalOriginals) && { sourceSeasonId: seasonId }) };
}
