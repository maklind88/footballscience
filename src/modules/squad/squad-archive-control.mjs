import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";

export function createSquadArchiveControl({ win, workspaceElement, actions, getProfilesState, onDone }) {
  let archiveChangeInProgress = false;

  function showArchiveFeedback(message) {
    const feedback = workspaceElement.querySelector?.("[data-player-profile-archive-feedback]");
    if (!feedback) return;
    feedback.textContent = message;
    feedback.hidden = !message;
  }

  const archiveAccessMessages = {
    "revoked": "Player archived. Player App access revoked.",
    "archive-unconfirmed": "Player archived on this device. Could not confirm the server save. Player App access was not changed. Check access under Team → Archived players.",
    "revoke-unconfirmed": "Player archived. Could not confirm that Player App access was revoked. Check access under Team → Archived players.",
  };

  return async (button) => {
    if (archiveChangeInProgress || !actions.canManagePlayerArchive?.()) return;
    actions.ensurePlayerProfilesState?.();
    const playerId = button.dataset.playerProfileArchiveId;
    const archive = button.dataset.playerProfileArchiveAction === "archive";
    const profiles = getProfilesState();
    const players = archive ? profiles?.players : profiles?.archivedPlayers;
    const player = players?.find((candidate) => candidate.id === playerId);
    if (!player || (archive && actions.flushPlayerProfileAutosave?.()?.saveFailed)) return;

    const account = archive ? actions.beginArchiveAccountOption?.(player) : null;
    archiveChangeInProgress = true;
    let revoke = false;
    try {
      const confirmed = await confirmPlatformAction({
        eyebrow: "Squad Room",
        title: archive ? "Archive player?" : "Restore player?",
        message: archive
          ? `${player.name} will be hidden from team views. Their profile, statistics and history will stay in Team → Archived players.`
          : `${player.name} will return to team views with their existing profile and history. Revoked Player App access will stay off.`,
        confirmLabel: archive ? "Archive player" : "Restore player",
        checkbox: account ? {
          label: "Also revoke Player App access",
          description: "The player will lose access to this team's Player App after the archive is saved.",
          onConfirm: (checked) => { revoke = checked; },
        } : undefined,
        signal: account?.signal,
        tone: archive ? "warning" : "default",
        win,
      });
      if (!confirmed || button.isConnected === false || (account && !account.isCurrent())) return;

      let linkedAccount;
      if (revoke) {
        showArchiveFeedback("Checking Player App access…");
        try {
          linkedAccount = await account.readLink();
        } catch {
          if (account.isCurrent()) {
            showArchiveFeedback("Could not verify Player App access. Try again, or archive without revoking access.");
          }
          return;
        }
        if (!account.isCurrent()) return;
      }

      if (!await actions.changePlayerArchive?.(player.id, archive)) {
        if (!account || account.isCurrent()) {
          showArchiveFeedback(archive ? "The player could not be archived." : "The player could not be restored.");
        }
        return;
      }

      let message = archive ? "Player archived on this device." : "Player restored on this device.";
      if (linkedAccount) {
        showArchiveFeedback("Saving the archive and updating Player App access…");
        const outcome = await account.revoke(linkedAccount);
        const outcomeMessage = archiveAccessMessages[outcome];
        message = outcome === "revoked" ? outcomeMessage : { status: "warning", lines: [outcomeMessage] };
      } else if (revoke) {
        message = "Player archived on this device. No active Player App access.";
      }
      if (account && !account.isCurrent()) return;
      onDone(message);
    } finally {
      account?.close();
      archiveChangeInProgress = false;
    }
  };
}
