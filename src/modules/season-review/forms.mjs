import { categories, continuationSeasons, sources } from "./domain.mjs";
import { renderNoteHistory } from "./summary.mjs";
import { renderDocument } from "./document.mjs";
import { areas, button, caption, dateRange, displayDate, e, frequency, nextReview, originNote, seasonDates, seasonLabel,
  select, sourceBlocks, targetSeasons } from "./ui.mjs";

function text(name, label, max, value = "", required = true, rows = 3) {
  return `<label>${e(label)}<textarea name="${name}" maxlength="${max}" rows="${rows}" ${required ? "required" : ""}>${e(value)}</textarea></label>`;
}

function date(name, label, value = "", season, earliest) {
  const { min, max } = dateRange(season, earliest);
  return `<label>${label}<input type="date" name="${name}" required value="${e(value)}" min="${e(min)}" max="${e(max)}"></label>`;
}

function todayInSeason(today, season, earliest) {
  const { min, max } = dateRange(season, earliest);
  return today >= min && today <= max ? today : "";
}

function wrapper(title, body, save) {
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
    ${caption(parsed.headings.length + " headings", parsed.tables.length + " tables", parsed.checklist.length + " suggestions")}
    ${renderDocument(parsed)}
    <label class="sr-confirm"><input type="checkbox" name="confirmed" required>
      I have reviewed Part B and confirmed the club, team, 2026 season and my account. Save this read-only original privately.
    </label><small>No follow-ups will be created.</small>`, "Import privately");
}

export function reflection({ model, season, parsed, today }, note, idp) {
  const open = model.followUps.filter(f => f.status === "open" && f.seasonId === season.id);
  const linked = idp || note?.idp;
  const initialDate = note?.date || todayInSeason(today, season);
  const areaNames = model.document?.seasonId === season.id ? parsed : null;
  const canPlan = !note || targetSeasons(model, note).length > 0;
  return wrapper(note ? "Edit reflection" : "Add Reflection", `
    ${caption(season.label, !initialDate && seasonDates(season))}
    ${linked ? '<strong>Linked to IDP focus</strong><small>Only a reference is saved. Nothing is sent to IDP.</small>' : ""}
    ${idp && open.length ? `<div class="sr-tools">${select("attach", "Use as evidence for a check-in", open.map(f => [f.id, f.agreement]), "", "Choose a follow-up")}
      ${button("attach", "Open check-in")}</div>` : ""}
    ${text("observation", "What are you reflecting on?", 4000, note?.text, true, 4)}
    <div class="sr-tools sr-voice"><button type="button" hidden data-dictate>Dictate</button><small data-speech-status></small></div>
    ${!initialDate ? date("date", "Date", "", season) : ""}
    <details ${note ? "open" : ""}><summary>Add details</summary>
      <div class="sr-fields">
        ${initialDate ? date("date", "Date", initialDate, season) : ""}
        ${select("area", "Area", areas(areaNames), note?.area, "Choose later")}
        ${select("category", "Category", categories, note?.category, "Choose later")}
        ${select("source", "Source", sources, note?.source, "Choose later")}
      </div>
    </details>
    <details ${note?.decision || note?.rationale || note?.lesson ? "open" : ""}><summary>Decision and learning</summary>
      ${text("decision", "What did I decide?", 2000, note?.decision, false, 2)}
      ${text("rationale", "Why did I make that choice?", 2000, note?.rationale, false, 2)}
      ${text("lesson", "What did I learn?", 2000, note?.lesson, false, 2)}
    </details>
    ${note ? renderNoteHistory(note, areaNames) : ""}
    ${canPlan ? '<label class="sr-confirm"><input type="checkbox" name="plan">Plan a follow-up after saving</label>' : ""}`,
    note ? "Save changes" : "Save reflection");
}

export function viewNote(note, archive, idpEnabled, model, parsed) {
  return wrapper(archive ? "Archive reflection?" : "Original reflection", `
    ${caption(model && seasonLabel(model, note.seasonId), displayDate(note.date), note.category, note.source, note.archivedAt && "Archived")}
    <p>${e(note.text)}</p>
    ${note.decision ? `<h3>Decision</h3><p>${e(note.decision)}</p>` : ""}
    ${note.rationale ? `<h3>Reason</h3><p>${e(note.rationale)}</p>` : ""}
    ${note.lesson ? `<h3>Lesson</h3><p>${e(note.lesson)}</p>` : ""}
    ${archive ? "" : renderNoteHistory(note, model?.document?.seasonId === note.seasonId ? parsed : null)}
    ${!archive && note.idp && idpEnabled ? button("idp", "Open IDP focus", note.id, "sr-link") : ""}`,
    archive ? "Archive reflection" : "");
}

function agreement(block, index, note) {
  const label = block ? block.area || block.section : displayDate(note.date);
  const initial = (block?.text || note.text).slice(0, 1000);
  return `<section class="sr-proposal" data-item="${index}">
    <div class="sr-between"><strong>${e(label)}</strong>
      ${index ? `<label class="sr-confirm"><input type="checkbox" name="merge">Merge with previous</label>` : ""}
    </div>
    <blockquote>${e(block?.text || note.text)}</blockquote>
    <fieldset>${text("agreement", "Agreement", 1000, initial)}
      <div class="sr-fields">${select("category", "Category", categories, note?.category, "Choose category")}
        ${date("dueDate", "Next check-in")}</div>
      <label>Follow up with<input name="contact" maxlength="160" placeholder="Name or role (optional)"></label>
    </fieldset></section>`;
}

export function activation({ model, season }, blocks, note) {
  const targets = targetSeasons(model, note, blocks.map(block => block.id));
  if (!targets.length) return wrapper("Plan a follow-up", "<p>No season is available for this selection. Check existing follow-ups or add a later season on Home.</p>");
  const initial = note && targets.some(s => s.id === season.id) ? season.id : targets.length === 1 ? targets[0].id : "";
  const options = targets.map(s => [s.id, s.label]);
  return wrapper("Plan a follow-up", `
    ${select("target", "Follow-up season", options, initial, "Choose a season", true)}
    <small data-sr-target>${e(initial ? seasonDates(targets.find(s => s.id === initial)) : "")}</small>
    <small>Names stay private. Nobody receives access, a task or a notification.</small>
    ${note ? agreement(null, 0, note) : blocks.map((block, i) => agreement(block, i)).join("")}
    ${blocks.length > 1 ? "<small>Combined passages keep all original links and use the first agreement. Edit it to cover the full group.</small>" : ""}
    `, "Confirm follow-up");
}

export function reschedule({ model, season }, item) {
  return wrapper("Reschedule follow-up", `
    ${caption(seasonLabel(model, item.seasonId), "Due " + displayDate(item.dueDate))}
    <h3>${e(item.agreement)}</h3>
    <p>Move this follow-up to <strong>${e(season.label)}</strong>. Its original date and history stay linked.
      No check-in will be recorded.</p>
    ${date("nextDate", "New check-in date", "", season)}
    ${caption(seasonDates(season))}`, "Confirm new date");
}

export function checkin({ model, parsed, today }, item, link) {
  const note = originNote(model, item);
  const passages = note ? [note] : sourceBlocks(parsed, item.blockIds);
  const season = model.seasons.find(s => s.id === item.seasonId);
  const earliest = item.history.at(-1)?.date || note?.date;
  const initialDate = todayInSeason(today, season, earliest);
  const next = continuationSeasons(model, item);
  const options = [season, ...next].map(s => [s.id, s.label + " · " + seasonDates(s)]);
  return wrapper("Check in", `
    ${caption(season.label, item.contact, frequency(item), nextReview(item))}
    <h3>${e(item.agreement)}</h3>
    ${item.focus ? `<p>${e(item.focus)}</p>` : ""}
    ${item.cadence === "matches-5" ? `<small>Confirm after match ${e(item.nextMatch)}. Use the date you actually reviewed it.</small>` : ""}
    <details><summary>Source · ${e(seasonLabel(model, item.sourceSeasonId))}</summary>
      ${passages.map(block => `<blockquote>${e(block.text)}</blockquote>`).join("")}</details>
    ${item.history.length ? `<details><summary>Last check-in</summary><p>${e(item.history.at(-1).action)}</p>
      <p>${e(item.history.at(-1).effect || "Effect unknown")}</p></details>` : ""}
    ${link ? "<strong>Evidence · Linked IDP focus</strong>" : ""}
    ${!initialDate ? caption("Choose a date in this season", seasonDates(season)) : ""}
    ${date("date", "Check-in date", initialDate, season, earliest)}
    ${text("action", "What did we do?", 2000)}
    ${text("effect", "What difference did we see?", 2000, "", false)}
    <small>Leave blank if the effect is still unknown.</small>
    ${select("decision", "Decision", [["keep", "Keep"], ["adjust", "Adjust"], ["close", "Close"]], "", "Choose", true)}
    ${item.cadence === "matches-5" ? "" : `<div class="sr-fields">
      ${next.length ? select("nextSeasonId", "Next season", options, season.id) : ""}
      ${date("nextDate", "Next check-in", "", season)}</div>`}
    <small data-sr-continuation hidden></small>
    `, "Save check-in");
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
    source: value("source"), category: value("category"), area: value("area"), idp,
  };
  if (type === "reschedule") return {
    type, id: item.id, seasonId: item.seasonId, nextSeasonId: seasonId, nextDate: value("nextDate"),
  };
  if (type === "checkin") return {
    type, id: item.id, seasonId: item.seasonId, date: value("date"), action: value("action"), effect: value("effect"),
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
    const { agreement, category, contact, dueDate } = row.querySelector("fieldset").elements;
    items.push({
      blockIds: block ? [block.id] : [], reflectionId: note?.id, agreement: agreement.value.trim(),
      category: category.value, contact: contact.value.trim(), dueDate: dueDate.value,
    });
  }
  return { type, seasonId: value("target"), items };
}
