import { playerPortraitUrl } from "../../core/player-portrait.mjs";
import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { homeIcon } from "./home-icons.mjs";

function getBirthdayInitials(item = {}) {
  return (
    String(item.name || "Player")
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "P"
  );
}

export function renderBirthdayAvatar(item = {}, className = "dashboard-birthday-avatar") {
  const photoUrl = playerPortraitUrl(item);
  const image = photoUrl ? `<img src="${escapeHtml(photoUrl)}" alt="" loading="lazy" referrerpolicy="no-referrer"
    onerror="this.hidden=true;this.parentElement.classList.replace('has-photo','is-initials')">` : "";
  return `<span class="${escapeHtml(className)} ${photoUrl ? "has-photo" : "is-initials"}" aria-hidden="true">
    ${image}<strong>${escapeHtml(getBirthdayInitials(item))}</strong>
  </span>`;
}

function getBirthdayItemKey(item = {}) {
  const birthdayItem = item || {};
  return `${birthdayItem.id || ""}|${birthdayItem.nextBirthday || ""}|${birthdayItem.name || ""}`;
}

export function getBirthdayCalendarItems(calendar = {}, limit = 20) {
  const items = Array.isArray(calendar.items) ? calendar.items : [];
  const nextBirthday = calendar.next || items[0] || null;
  const seen = new Set();
  const birthdayItems = [];
  const addItem = (item) => {
    if (!item) {
      return;
    }
    const key = getBirthdayItemKey(item);
    if (seen.has(key)) {
      return;
    }
    seen.add(key);
    birthdayItems.push(item);
  };
  const matchingNextItem = nextBirthday
    ? items.find((item) => getBirthdayItemKey(item) === getBirthdayItemKey(nextBirthday))
    : null;
  addItem(matchingNextItem || nextBirthday);
  items.forEach(addItem);
  return birthdayItems.slice(0, limit);
}

export function birthdaysOn(calendar, date) {
  return getBirthdayCalendarItems(calendar).filter((item) => item.nextBirthday === date);
}

export function renderDayBirthdays(birthdays, past) {
  return birthdays.map((item) => {
    const age = Number(item.turningAge);
    const label = Number.isInteger(age) && age > 0 ? `${past ? "Turned" : "Turns"} ${age}` : "";
    return `<button type="button" class="home-birthday-row" data-dashboard-open-birthday-calendar="day"
        aria-haspopup="dialog">
      ${renderBirthdayAvatar(item)}
      <span class="home-copy">
        <strong>${escapeHtml(item.name || "Player")}</strong>
        <small>${homeIcon("cake")} Birthday</small>
      </span>
      ${label ? `<span class="home-birthday-turns">${label}</span>` : ""}
    </button>`;
  }).join("");
}
