import { escapeHtml } from "../../core/runtime-ui-helpers.mjs";
import { canPinSidebarItem, sidebarPinLimit } from "../platform/sidebar-favorites.mjs";

const icons = {
  next: '<path d="m9 6 6 6-6 6"/>',
  bell: '<path d="M18 9a6 6 0 0 0-12 0c0 5-2.5 6-2.5 8h17C20.5 15 18 14 18 9ZM10 20a2.3 2.3 0 0 0 4 0"/>',
  storage: '<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14a8 3 0 0 0 16 0V5M4 12a8 3 0 0 0 16 0"/>',
  star: '<path d="m12 2.8 2.95 6 6.65.96-4.8 4.69 1.13 6.61L12 17.94l-5.93 3.12 1.13-6.61-4.8-4.69 6.65-.96z"/>',
  light: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  dark: '<path d="M21 14a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z"/>',
  auto: '<rect x="2" y="3" width="20" height="14" rx="2"/><path d="M12 17v4m-4 0h8"/>',
  sidebar: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M5.8 8h.4m-.4 4h.4m-.4 4h.4"/>',
};
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name]}</svg>`;

// Both halves of the System preview use the same miniature coaching board.
const board = `<svg viewBox="0 0 200 92" class="settings-board" aria-hidden="true">
  <rect width="200" height="92" fill="var(--board-bg)"/>
  <g fill="var(--board-paper)">
    <rect x="9" y="8" width="20" height="76" rx="6"/>
    <rect x="35" y="30" width="98" height="54" rx="5"/>
    <rect x="139" y="30" width="52" height="54" rx="5"/>
  </g>
  <g fill="var(--board-ink)">
    <rect x="36" y="13" width="43" height="6" rx="3"/>
    <circle cx="19" cy="18" r="5"/>
    <circle cx="184" cy="16" r="6"/>
  </g>
  <path d="M19 34v1m0 11v1m0 11v1m0 11v1" stroke="var(--board-line)" stroke-width="6" stroke-linecap="round"/>
  <path d="M156 42h26m-26 10h19m-19 10h24m-24 10h20" stroke="var(--board-line)" stroke-width="4" stroke-linecap="round"/>
  <path d="M148 42h.1m-.1 10h.1m-.1 10h.1m-.1 10h.1" stroke="var(--board-blue)" stroke-width="5" stroke-linecap="round"/>
  <g fill="none" stroke="var(--board-line)" stroke-width="1.2">
    <rect x="41" y="35" width="86" height="44" rx="1.5"/>
    <path d="M84 35v44M41 45h13v24H41m86-24h-13v24h13"/>
    <circle cx="84" cy="57" r="8"/>
  </g>
  <g fill="var(--board-blue)">
    <circle cx="48" cy="57" r="2.7"/><circle cx="65" cy="46" r="2.7"/><circle cx="65" cy="68" r="2.7"/>
    <circle cx="85" cy="57" r="2.7"/><circle cx="104" cy="46" r="2.7"/><circle cx="104" cy="68" r="2.7"/>
  </g>
</svg>`;

function themeChoice(mode, label) {
  return `<label class="settings-choice">
    <input type="radio" name="settingsTheme" value="${mode}">
    <span class="settings-preview" data-preview="${mode}">${board}${mode === "auto" ? board : ""}</span>
    <span class="settings-caption">${icon(mode)}${label}</span>
  </label>`;
}

function action(key, graphic, title, subtitle, workspaceId = "") {
  const target = workspaceId ? `data-open-workspace="${workspaceId}"` : 'aria-haspopup="dialog"';
  return `<button type="button" class="settings-link" data-settings-action="${key}" ${target}>
    <span class="settings-glyph">${graphic}</span>
    <span><strong>${title}</strong><span class="settings-detail">${subtitle}</span></span>
    ${icon("next")}
  </button>`;
}

function settingsMarkup(renderIcon) {
  return `<div id="settingsWorkspace">
    <div class="settings-main">
      <section class="settings-box settings-look" aria-labelledby="settingsLookTitle">
        <h2 id="settingsLookTitle">Appearance</h2>
        <div class="settings-themes" role="radiogroup" aria-label="Theme for this browser">
          ${themeChoice("auto", "System")}${themeChoice("light", "Light")}${themeChoice("dark", "Midnatt")}
        </div>
        <button type="button" data-settings-action="sidebar" role="switch" aria-checked="false">
          ${icon("sidebar")} Show sidebar labels <span class="settings-switch" aria-hidden="true"></span>
        </button>
      </section>
      <section class="settings-box settings-favorites" aria-labelledby="settingsPinsTitle" hidden>
        <div class="settings-heading">
          <h2 id="settingsPinsTitle">Sidebar favorites</h2>
          <span role="status"></span>
        </div>
        <p class="settings-detail" id="settingsPinHelp"></p>
        <div class="settings-pins" role="group" aria-labelledby="settingsPinsTitle" aria-describedby="settingsPinHelp"></div>
      </section>
    </div>
    <aside class="settings-personal" aria-label="Account and device">
      <button type="button" class="settings-profile" data-open-workspace="my-profile" data-settings-action="profile">
        <span class="settings-avatar" aria-hidden="true"></span>
        <span><strong></strong><span>Edit profile</span></span>${icon("next")}
      </button>
      <section class="settings-box settings-device" aria-labelledby="settingsDeviceTitle">
        <h2 id="settingsDeviceTitle">This device</h2>
        ${action("notifications", icon("bell"), "Desktop notifications", "Manage alerts and send a test")}
        ${action("storage", icon("storage"), "Storage health", "Check local storage")}
        <div data-install-app-surface="settings" hidden></div>
      </section>
      <section class="settings-box settings-club" aria-labelledby="settingsClubTitle" hidden>
        <h2 id="settingsClubTitle">Club management</h2>
        ${action("staff", renderIcon("staff"), "Team", "Staff directory and accounts", "staff")}
        ${action("admin", renderIcon("admin"), "Access &amp; users", "Roles and permissions", "admin")}
      </section>
      <section class="settings-box settings-presence" aria-label="Staff presence">
        <h2>Staff presence</h2>
        <p>The platform admin can see your last sign-in, last activity and which Staff view is in focus while you’re active. Presence does not record what you type or read.</p>
      </section>
    </aside>
  </div>`;
}

function attachPreferences(root, ui) {
  const doc = root.ownerDocument;
  const select = ui.platformThemeModeSelect;
  const switcher = select?.closest(".platform-theme-switcher");
  const notify = doc.getElementById("staffDesktopNotificationsButton");
  const status = ui.dataSafetyStatus;
  const button = name => root.querySelector(`[data-settings-action="${name}"]`);
  const controls = { notifications: notify, storage: ui.dataSafetyHealthButton, sidebar: ui.sidebarToggle };
  const available = control => Boolean(control && !control.disabled && !control.hidden);
  const canChoose = () => available(select) && !switcher?.hidden;
  const events = new AbortController();
  const { signal } = events;

  function sync() {
    const themes = root.querySelector(".settings-themes");
    themes.hidden = !canChoose();
    for (const radio of themes.querySelectorAll("input")) radio.checked = radio.value === select?.value;
    for (const [key, control] of Object.entries(controls)) button(key).hidden = !available(control);
    button("sidebar").setAttribute("aria-checked", String(ui.sidebarToggle?.getAttribute("aria-expanded") === "true"));
    const detail = button("storage").querySelector(".settings-detail");
    detail.textContent = status?.textContent.trim() || "Check local storage";
    detail.classList.toggle("needs-attention", Boolean(status?.classList.contains("is-error")));
  }

  root.addEventListener("change", event => {
    const radio = event.target;
    if (radio.name !== "settingsTheme" || !radio.checked || !canChoose()) return;
    select.value = radio.value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    sync();
  }, { signal });
  select?.addEventListener("change", sync, { signal });
  root.addEventListener("click", event => {
    const trigger = event.target.closest("[data-settings-action]");
    if (!trigger) return;
    const key = trigger.dataset.settingsAction;
    if (!available(controls[key])) return;
    // WebKit does not focus a tapped button. Let Storage health capture the
    // actual Settings opener before delegating to the shared menu action.
    if (key === "storage") trigger.focus({ preventScroll: true });
    controls[key].click();
    if (key === "notifications") {
      doc.querySelector("dialog.staff-desktop-notifications[open]")?.addEventListener("close", () => {
        trigger.focus({ preventScroll: true });
      }, { once: true, signal });
    }
  }, { signal });

  const observer = new MutationObserver(sync);
  for (const control of [switcher, select, ...Object.values(controls)]) {
    if (control) observer.observe(control, { attributeFilter: ["hidden", "disabled", "aria-expanded"] });
  }
  if (status) observer.observe(status, { childList: true, characterData: true, subtree: true, attributeFilter: ["class"] });
  sync();
  return () => { observer.disconnect(); events.abort(); };
}

export function mountSettingsWorkspace({ ui, getWorkspaceById, togglePin, getLabel, renderIcon }) {
  const host = ui.placeholderModules;
  host.innerHTML = settingsMarkup(renderIcon);
  const root = host.firstElementChild;
  const disconnect = attachPreferences(root, ui);
  const profile = root.querySelector(".settings-profile");
  const favoriteBox = root.querySelector(".settings-favorites");
  const pins = root.querySelector(".settings-pins");
  let itemsKey;
  pins.addEventListener("click", event => {
    const button = event.target.closest("[data-settings-pin]");
    if (button && !button.disabled) togglePin(button.dataset.settingsPin);
  });

  function updateAccount() {
    profile.hidden = !getWorkspaceById("my-profile");
    profile.querySelector("strong").textContent = ui.profileMenuPanelName?.textContent || "My profile";
    const avatar = ui.profileMenuPanelAvatar;
    if (avatar) profile.querySelector(".settings-avatar").replaceChildren(...avatar.cloneNode(true).childNodes);
    const club = root.querySelector(".settings-club");
    for (const button of club.querySelectorAll("[data-open-workspace]")) {
      button.hidden = !getWorkspaceById(button.dataset.openWorkspace);
    }
    club.hidden = !club.querySelector("button:not([hidden])");
  }

  function updateFavorites(state) {
    const items = (state?.all || []).filter(item => canPinSidebarItem(item.id));
    favoriteBox.hidden = !items.length;
    const key = JSON.stringify(items.map(item => [item.id, getLabel(item)]));
    if (key !== itemsKey) {
      itemsKey = key;
      pins.innerHTML = items.map(item => `
        <button type="button" data-settings-pin="${escapeHtml(item.id)}" aria-pressed="false">
          ${renderIcon(item.id)}<span>${escapeHtml(getLabel(item))}</span>${icon("star")}
        </button>`).join("");
    }
    if (!items.length) return;
    const count = state.pins.length;
    const full = count >= sidebarPinLimit;
    const sync = state.syncFailed ? "Sync pending · " : state.pending ? "Saving… · " : "";
    favoriteBox.querySelector('[role="status"]').textContent = `${sync}${count} / ${sidebarPinLimit} pinned`;
    favoriteBox.querySelector("p").textContent = full
      ? "Unpin a favorite to choose another."
      : `Pin up to ${sidebarPinLimit} shortcuts for this team across your devices.`;
    for (const button of pins.children) {
      const pinned = state.pins.includes(button.dataset.settingsPin);
      button.setAttribute("aria-pressed", String(pinned));
      button.disabled = full && !pinned;
    }
  }

  function destroy() {
    disconnect();
    root.remove();
  }
  return { updateAccount, updateFavorites, destroy };
}
