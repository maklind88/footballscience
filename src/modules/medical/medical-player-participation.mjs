const publisherRoles = new Set(["admin", "club-admin", "team-admin", "medical"]);
const participationLevels = new Set([0, 10, 25, 50, 75, 100]);
const newYorkDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
}).format;

export function canShareMedicalParticipation(win = globalThis) {
  return publisherRoles.has(win.platformAuthStore?.getCurrentUser?.()?.role);
}

export function renderMedicalParticipationSharing({ player, date, record, escapeHtml, now = new Date() }) {
  if (date !== newYorkDay(now)) return "";
  const canPublish = record?.id && record.date === date && record.playerId === player.id &&
    !record.source && !record.injuryPlanId && !record.archivedAt && !record.deletedAt &&
    (record.updatedAt || record.createdAt) && participationLevels.has(record.participation);
  const publish = canPublish ? `<button type="button" class="secondary medical-secondary-button"
    data-medical-participation-action="publish" data-record-id="${escapeHtml(record.id)}"
    data-record-updated-at="${escapeHtml(record.updatedAt || record.createdAt)}" data-percent="${record.participation}">
      Share ${record.participation}% with player
    </button>` : "";

  return `<div class="medical-player-participation" data-medical-participation-share
    data-player-id="${escapeHtml(player.id)}" data-date="${escapeHtml(date)}">
    <div class="medical-form-actions">${publish}
      <button type="button" class="secondary medical-secondary-button" data-medical-participation-action="withdraw">
        Withdraw from player
      </button>
    </div>
    <p data-medical-participation-status role="status"></p>
  </div>`;
}

export async function shareMedicalParticipation(control, win = globalThis) {
  const group = control.closest("[data-medical-participation-share]");
  const status = group?.querySelector("[data-medical-participation-status]");
  if (!status || control.disabled || !canShareMedicalParticipation(win)) return;
  const buttons = Array.from(group.querySelectorAll("[data-medical-participation-action]"));
  const { medicalParticipationAction: operation, recordId, recordUpdatedAt, percent } = control.dataset;
  const { playerId, date } = group.dataset;
  buttons.forEach((button) => { button.disabled = true; });
  status.textContent = operation === "publish" ? "Sharing participation…" : "Withdrawing participation…";
  try {
    const result = await win.footballScienceMedicalDatabase?.record?.({
      action: "playerParticipationShare", operation, playerId, date,
      ...(operation === "publish" ? { recordId, recordUpdatedAt, percent: Number(percent) } : {}),
    });
    if (!result?.ok || result.localDev) {
      status.textContent = result?.reason || "Participation could not be updated. Try again.";
    } else {
      status.textContent = operation === "publish"
        ? "Today's participation is shared with the player."
        : "Today's participation is no longer shared.";
    }
  } catch {
    status.textContent = "Participation could not be updated. Try again.";
  } finally {
    buttons.forEach((button) => { button.disabled = false; });
  }
}
