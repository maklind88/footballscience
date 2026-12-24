// Keep the workspace node and its delegated handlers when the archive opens in Team.
export function createSquadArchiveHost({ getWorkspace, switchMode, render }) {
  let squadHost;
  let archiveHost;

  return (active, mount) => {
    const workspace = getWorkspace();
    if (!workspace) return;

    if (active && mount) {
      if (mount !== archiveHost) {
        squadHost ??= workspace.parentElement;
        if (!squadHost) return;
        switchMode(true);
        mount.append(workspace);
        archiveHost = mount;
      }
      render();
    } else if (archiveHost) {
      switchMode(false);
      workspace.replaceChildren();
      squadHost.append(workspace);
      archiveHost = undefined;
    }
  };
}
