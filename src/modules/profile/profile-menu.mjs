export function bindProfileMenuOptions(menu) {
  const storage = menu.querySelector?.("#profileStorageButton");
  if (!storage) return;
  const backups = menu.querySelector("#profileBackupOptions");
  const install = menu.querySelector(".profile-menu-install");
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
    install.open = false;
    showBackups(backups.hidden);
    if (!backups.hidden) storage.scrollIntoView({ block: "nearest" });
  });
  install.addEventListener("toggle", () => {
    if (install.open) showBackups(false);
  });
  menu.parentElement.querySelector("#profileMenuButton").addEventListener("click", () => {
    showBackups(false);
    install.open = false;
    menu.scrollTop = 0;
  });
}
