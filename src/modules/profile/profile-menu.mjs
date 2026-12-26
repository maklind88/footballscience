export function bindProfileMenuOptions(menu) {
  const storage = menu.querySelector?.("#profileStorageButton");
  if (!storage) return;
  const backups = menu.querySelector("#profileBackupOptions");
  const themes = menu.querySelector(".profile-menu-themes");
  const select = themes.querySelector("select");

  // Pointer shortcuts share the native select's keyboard, policy and persistence path.
  themes.addEventListener("click", event => {
    const mode = event.target.closest("[data-profile-theme]")?.dataset.profileTheme;
    if (!mode || select.disabled || select.value === mode) return;
    select.value = mode;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });

  function showBackups(open) {
    storage.setAttribute("aria-expanded", String(open));
    backups.hidden = !open;
  }

  storage.addEventListener("click", () => {
    if (storage.disabled || storage.hidden) return;
    showBackups(backups.hidden);
    if (!backups.hidden) storage.scrollIntoView({ block: "nearest" });
  });
  menu.parentElement.querySelector("#profileMenuButton").addEventListener("click", () => {
    showBackups(false);
    menu.scrollTop = 0;
  });
}
