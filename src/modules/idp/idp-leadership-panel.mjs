import { escapeHtml as esc } from "./idp-view-helpers.mjs";
import { formatPlayerReceiptTime } from "./idp-player-share-status.mjs";
import { waitingReplies } from "./idp-leadership.mjs";

export const examples = [
  ["Lead the warm-up", "Bring the group together and explain the first drill.", "How did you know everyone was ready?"],
  ["Recognize a teammate’s effort", "After a recovery run, call out your teammate’s name and give her a thumbs up.", "Who did you encourage and how did she react?"],
  ["Organize the back line", "Call the line up together as soon as we clear the ball.", "What changed when you gave the cue?"],
  ["Reset after a mistake", "Help a teammate refocus with one specific instruction for the next play.", "What did you say and what happened next?"],
  ["Bring a teammate in", "Invite a quieter teammate to share an idea in the huddle.", "How did their idea change the conversation?"],
];

function challengeLabel(goal) {
  const pending = waitingReplies(goal);
  if (goal.completed) return "Finished";
  if (!goal.shared) return "Draft";
  return [goal.isMain ? "Main" : "Active", pending ? "Needs reply" : ""].filter(Boolean).join(" · ");
}

function picker(goals, goal) {
  if (goals.length < 2 && goal && !goal.completed) return "";
  if (!goals.length) return "";
  const option = item => `<option value="${esc(item.id)}" ${goal?.id === item.id ? "selected" : ""}>${esc(item.title)} · ${challengeLabel(item)}</option>`;
  const active = goals.filter(item => !item.completed);
  const previous = goals.filter(item => item.completed);
  return `<select data-leader-choose aria-label="Challenges and history">
    ${active.length ? active.map(option).join("") : '<option value="">New challenge</option>'}
    ${previous.length ? `<optgroup label="History">${previous.map(option).join("")}</optgroup>` : ""}
  </select>`;
}

function editor(goal, draft, changed) {
  const fields = draft?.fields || goal;
  return `<form class="idp-leader-editor">
    <div class="idp-leader-line">
      <strong>${goal ? "Edit challenge" : "New challenge"}</strong>
      <select data-leader-template aria-label="Challenge templates">
        <option value="">Use a template…</option>
        ${examples.map(([title], index) => `<option value="${index}">${esc(title)}</option>`).join("")}
      </select>
    </div>
    <label>Focus<input name="title" maxlength="180" placeholder="Lead the warm-up" required value="${esc(fields?.title)}"></label>
    <label>Action<textarea aria-label="Action" name="description" rows="2" maxlength="1200" required placeholder="What should the player do?">${esc(fields?.description)}</textarea></label>
    <label>Reflection question<textarea aria-label="Reflection question" name="reflectionPrompt" rows="2" maxlength="400" required placeholder="How did you know everyone was ready?">${esc(fields?.reflectionPrompt)}</textarea></label>
    ${changed ? '<p role="alert">The challenge changed while you were editing. Copy any text you want to keep, then reload the latest version.</p>' : ""}
    <div class="idp-leader-line">
      <button type="button" data-leader-cancel>${changed ? "Reload latest" : draft ? "Discard edits" : "Cancel"}</button>
      <div class="idp-leader-tools">
        ${goal?.shared ? "" : '<button type="submit" value="draft">Save draft</button>'}
        <button type="submit" class="idp-leader-primary" value="share">${goal?.shared ? "Update challenge" : "Share challenge"}</button>
      </div>
    </div>
  </form>`;
}

export function renderPanel({ goals, goal, editing, draft, changed }) {
  // Older publications have no custom prompt. Show exactly what FS Player asks.
  if (goal?.shared && !goal.reflectionPrompt?.trim()) {
    goal = { ...goal, reflectionPrompt: "What did you do, and how did your teammate respond?" };
  }
  const edit = !goal?.completed && (!goal?.shared || editing);
  const canFinish = goal?.shared && !goal.completed && !waitingReplies(goal);
  const choose = picker(goals, goal);
  const history = goal?.completed;
  const tools = edit || history ? "" : `<div class="idp-leader-tools">
    <button type="button" data-leader-edit>${draft ? "Resume edit" : "Edit"}</button>
    ${canFinish ? '<button type="button" data-leader-finish>Finish challenge</button>' : ""}
  </div>`;
  const action = `<div class="idp-leader-task">
    <div class="idp-leader-line">
      <strong><svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 0v5m0 14v5M0 12h5m14 0h5"/></svg> Action${history ? " · Finished" : ""}</strong>
      ${tools}
    </div>
    <p>${esc(goal?.description)}</p>
    <p>${esc(goal?.reflectionPrompt)}</p>
  </div>
  <div class="idp-leader-thread"></div>`;
  return `<div class="idp-leader-inner">
    ${choose ? `<div class="idp-leader-line">${choose}</div>` : ""}
    ${edit ? editor(goal, draft, changed) : `<div class="idp-leader-detail">${action}</div>`}
    <p role="alert" hidden></p>
  </div>`;
}

export function needsAnswer(entry) {
  return entry.replies?.at(-1)?.author !== "coach";
}

function messageBubble(item, player) {
  const coach = item.author === "coach";
  const name = coach ? (item.authorName || "Coach") : player;
  return `<div class="idp-leader-message${coach ? " is-coach" : ""}">
    <div><strong>${esc(name)}</strong><time datetime="${esc(item.createdAt)}">${esc(formatPlayerReceiptTime(item.createdAt))}</time></div>
    <p>${esc(item.message)}</p>
  </div>`;
}

function reflectionPicker(entries, current, completed) {
  if (entries.length < 2) return "";
  const options = entries.map(entry => {
    const status = !completed && needsAnswer(entry) ? "Needs reply · " : "";
    const date = formatPlayerReceiptTime(entry.createdAt);
    const label = entry.message.length > 50 ? entry.message.slice(0, 48) + "…" : entry.message;
    return `<option value="${esc(entry.id)}" ${entry === current ? "selected" : ""}>${esc(status + date + " · " + label)}</option>`;
  });
  return `<label class="idp-leader-reflections">Reflections (${entries.length})<select data-leader-thread>${options.join("")}</select></label>`;
}

export function renderConversation({ profile, goal }, entries, entry, draft) {
  const name = profile.playerName || "Player";
  const first = name.split(" ")[0];
  return `${reflectionPicker(entries, entry, goal.completed)}
    <article class="idp-leader-chat" aria-label="Reflection and replies">
      ${messageBubble(entry, name)}
      ${(entry.replies || []).map(reply => messageBubble(reply, name)).join("")}
    </article>
    ${goal.completed ? "" : `<form class="idp-leader-composer">
      <textarea rows="2" required maxlength="1200" aria-label="Reply to ${esc(name)}" placeholder="Reply to ${esc(first)}…">${esc(draft?.text)}</textarea>
      <div class="idp-leader-line"><span>To ${esc(name)}</span>
        <button class="idp-leader-primary" type="submit" ${draft?.text?.trim() ? "" : "disabled"}>
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="m21 3-7 18-3-8-8-3 18-7ZM11 13 21 3"/></svg>
          Send reply</button>
      </div>
    </form>`}
  `;
}
