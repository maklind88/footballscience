import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";

// Keyboard order follows the pitch from the attacking end down to the goalkeeper.
export const pitchPositions = [
  ["LW", "Left winger", 17, 22], ["ST", "Striker", 50, 16], ["RW", "Right winger", 83, 22],
  ["10", "Attacking midfielder", 50, 34],
  ["LWB", "Left wing-back", 15, 49], ["8", "Central midfielder", 50, 47], ["RWB", "Right wing-back", 85, 49],
  ["6", "Defensive midfielder", 50, 60],
  ["LB", "Left back", 16, 70], ["CB", "Centre back", 50, 73], ["RB", "Right back", 84, 70],
  ["GK", "Goalkeeper", 50, 86],
].map(([role, name, x, y]) => ({ role, name, x, y }));

const levels = [
  { score: 5, label: "Natural", detail: "Plays this role instinctively." },
  { score: 4, label: "Accomplished", detail: "Performs consistently in this role." },
  { score: 3, label: "Competent", detail: "Can perform the core tasks of this role." },
  { score: 2, label: "Developing", detail: "Needs guidance in this role." },
  { score: 1, label: "Unfamiliar", detail: "Is just starting to learn this role." },
];

export const isPitchRole = (role) => pitchPositions.some((item) => item.role === role);
const levelFor = (value) => levels.find(({ score }) => score === value);

export function validPositionRatings(ratings) {
  return !!ratings && typeof ratings === "object" && !Array.isArray(ratings)
    && Object.entries(ratings).every(([key, value]) => isPitchRole(key) && levelFor(value));
}

export function positionRatingFromForm(data, role, playerId) {
  const value = data.get("rating");
  if (!isPitchRole(role) || data.get("role") !== role || data.get("playerId") !== playerId) {
    throw new Error("Reopen this position on the player profile.");
  }
  if (value === "clear") return { role, rating: null };
  const level = levels.find(({ score }) => String(score) === value);
  if (!level) throw new Error("Choose a rating.");
  return { role, rating: level.score };
}

export function renderPositionButton({ role, name, x, y }, primary, others, ratings) {
  const assigned = role === primary ? "primary" : others.includes(role) ? "secondary" : "";
  const level = levelFor(ratings[role]);
  const label = [`${name} (${role})`, assigned === "primary" ? "Primary position" : assigned ? "Also plays" : "",
    level?.label || "Not rated"].filter(Boolean).join(" · ");
  return `<button type="button" class="idp-bio-pin${assigned ? " is-" + assigned : ""}"
    data-role="${role}" data-idp-action="position-rating" data-idp-action-default="${role}"
    ${level ? `data-rating="${level.score}"` : ""} style="left:${x}%;top:${y}%"
    aria-haspopup="dialog" title="${label}" aria-label="${label}">${role}</button>`;
}

export function renderPositionSummary(ratings) {
  const rows = levels.map(({ score, label }) => {
    const roles = pitchPositions.filter(({ role }) => ratings[role] === score).map(({ role }) => role);
    return roles.length ? `<div data-rating="${score}"><dt>${label}</dt><dd>${roles.join(", ")}</dd></div>` : "";
  }).join("");
  return `<p class="idp-pitch-hint">Select a position to rate</p>
    ${rows ? `<dl class="idp-pitch-ratings" aria-label="Position ratings">${rows}</dl>` : ""}`;
}

export function positionRatingDialog(profile, role, ratings, footer) {
  const { name } = pitchPositions.find((item) => item.role === role);
  const current = ratings[role];
  const choices = current ? [...levels, { score: "clear", label: "Remove rating", detail: "" }] : levels;
  return {
    title: `${name} (${role})`, playerName: `${profile.playerName || "Player"} · Coaching staff only`,
    className: "idp-position-dialog", focusHeading: false,
    form: `<form class="idp-action-form" data-idp-save-position>
      <input type="hidden" name="role" value="${role}">
      <input type="hidden" name="playerId" value="${escapeHtml(profile.playerId)}">
      <div class="idp-form-dialog-body">
        <fieldset>
          <legend>Position rating</legend>
          ${choices.map(({ score, label, detail }) => `<label data-rating="${score}">
            <b aria-hidden="true">${detail ? score : "−"}</b>
            <span>${label}${detail ? `<small>${detail}</small>` : ""}</span>
            <input type="radio" name="rating" value="${score}" aria-label="${label}" required${score === current ? " checked" : ""}>
          </label>`).join("")}
        </fieldset>
      </div>
      ${footer("Save rating", true)}
    </form>`,
  };
}

export function mountPositionRating(dialog) {
  const form = dialog.querySelector("[data-idp-save-position]");
  if (!form) return;
  const submit = form.querySelector('button[type="submit"]');
  const selected = form.elements.rating.value;
  form.addEventListener("change", () => {
    submit.disabled = form.dataset.saving === "true" || form.elements.rating.value === selected;
  });
}
