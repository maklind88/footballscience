export function createSessionPlannerPlayerBoardProfiles({
  escapeHtml, formatDateLabel, getBridgeContract, getBridgeRoleLabel, getCoachComment,
  getPlayerProfileRoleOptions, getRosterLabel, getRtpPhaseOption, getState, isTemporaryPlayer,
  medicalActualParticipationFallback, normalizeActualParticipation, renderPlayerAvatar,
  renderSessionPlannerPlayerBoardSquadProfile,
}) {
  function renderSessionPlannerPlayerBoardProfile(item, block, rule, totalPlayers) {
    if (!item) {
      return `
      <aside class="session-player-board-profile">
        <div class="session-player-board-profile-empty">
          <strong>No players for this block</strong>
          <span>Add medical availability for this date to place players on the board.</span>
        </div>
      </aside>
    `;
    }
    const { player, record, status, participation } = item;
    const actualParticipation = normalizeActualParticipation(record?.actualParticipation ?? medicalActualParticipationFallback);
    const actualLabel = actualParticipation === medicalActualParticipationFallback ? "Not logged" : `${actualParticipation}%`;
    const rtpPhase = record?.rtpPhase ? getRtpPhaseOption(record.rtpPhase).label : "Not set";
    const coachNote = getCoachComment(record);
    const sourceLabel = player.playerBoardCustom
      ? "Manual board person"
      : item.planningOnly
        ? "Planning guest"
        : record?.source === "injury-plan"
          ? "Availability plan"
          : "Daily medical log";
    const dateLabel = formatDateLabel(getState().selectedDate, "long");
    const squadContract = getBridgeContract(player);
    const squadPrimaryRole = squadContract?.primaryRole || getBridgeRoleLabel(player) || (squadContract ? "Not set" : "Not linked");
    const squadBestMatch = squadContract
      ? Object.entries(squadContract.roleFit || {})
        .filter(([role, score]) => getPlayerProfileRoleOptions().includes(role) && Number.isFinite(Number(score)))
        .sort((first, second) => Number(second[1]) - Number(first[1]))[0]
      : null;
    return `
    <aside class="session-player-board-profile">
      <header class="session-player-board-profile-head">
        ${renderPlayerAvatar(player, "session-player-board-profile-avatar")}
        <div>
          <span>${escapeHtml(sourceLabel)}</span>
          <strong>${escapeHtml(player.name)}</strong>
          <small>${player.number ? `#${escapeHtml(player.number)} / ` : ""}${escapeHtml(player.position || "Position")}</small>
        </div>
      </header>
      <div class="session-player-board-profile-kpis">
        <span>
          <strong>${escapeHtml(item.planningLabel || participation + "%")}</strong>
          <small>Planned today</small>
        </span>
        <span>
          <strong>${escapeHtml(actualLabel)}</strong>
          <small>Actual</small>
        </span>
        <span>
          <strong>${escapeHtml(squadPrimaryRole)}</strong>
          <small>Squad role</small>
        </span>
        <span>
          <strong>${squadBestMatch ? `${Math.round(Number(squadBestMatch[1]))}%` : "Fallback"}</strong>
          <small>Role DNA</small>
        </span>
      </div>
      <dl class="session-player-board-profile-list">
        <div>
          <dt>Status</dt>
          <dd>${escapeHtml(status?.label ?? "Not set")}</dd>
        </div>
        <div>
          <dt>RTP phase</dt>
          <dd>${escapeHtml(rtpPhase)}</dd>
        </div>
        <div>
          <dt>Training date</dt>
          <dd>${escapeHtml(dateLabel)}</dd>
        </div>
        <div>
          <dt>Roster type</dt>
          <dd>${escapeHtml(isTemporaryPlayer(player) ? getRosterLabel(player) : "Squad player")}</dd>
        </div>
        <div>
          <dt>Board rule</dt>
          <dd>${escapeHtml(rule.label)} shows ${escapeHtml(rule.valueLabel)}</dd>
        </div>
        <div>
          <dt>Squad roles</dt>
          <dd>${escapeHtml(
              squadContract
                ? [
                    squadContract.primaryRole,
                    ...(Array.isArray(squadContract.secondaryRoles) ? squadContract.secondaryRoles : []),
                  ].filter(Boolean).join(" / ") || "No roles set"
                : "No Squad profile linked"
            )}</dd>
        </div>
        <div>
          <dt>Preferred side</dt>
          <dd>${escapeHtml(squadContract?.preferredSide || "Not set")}</dd>
        </div>
      </dl>
      ${renderSessionPlannerPlayerBoardSquadProfile(squadContract)}
      <div class="session-player-board-profile-note">
        <span>Coach note</span>
        <p>${escapeHtml(coachNote || "No coach note shared.")}</p>
      </div>
      <p class="session-player-board-profile-foot">
        ${escapeHtml(player.name)} is one of ${totalPlayers} player${totalPlayers === 1 ? "" : "s"} visible for this block.
      </p>
    </aside>
  `;
  }
  function renderSessionPlannerPlayerBoardProfileOverlay(selectedItem, block, rule, totalPlayers) {
    if (!selectedItem) {
      return "";
    }
    return `
    <div class="session-player-board-profile-overlay" data-session-player-board-profile-overlay>
      <section class="session-player-board-profile-dialog" role="dialog" aria-modal="true" aria-label="Player availability profile">
        <header class="session-player-board-profile-dialog-head">
          <div>
            <span>Player profile</span>
            <strong>${escapeHtml(selectedItem.player.name)}</strong>
          </div>
          <button type="button" class="session-library-close-button" data-session-close-player-board-profile aria-label="Close player profile">Close</button>
        </header>
        ${renderSessionPlannerPlayerBoardProfile(selectedItem, block, rule, totalPlayers)}
      </section>
    </div>
  `;
  }

  return { renderSessionPlannerPlayerBoardProfile, renderSessionPlannerPlayerBoardProfileOverlay };
}
