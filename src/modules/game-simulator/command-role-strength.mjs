export function createCommandRoleStrength({
  clamp, connectBallToPlayerForNextAction, getBallOwner, getOffensiveRoleKey,
  getPlayerDecisionContext, getPlayerRoleModel, getPlayerTendency, resolveLooseBallClaim, teams,
  state,
}) {
  function getAutoPilotRoleStrength(player, strength) {
    if (!player) {
      return 0;
    }
    const context = getPlayerDecisionContext(player);
    const roleKey = getOffensiveRoleKey(player, teams[player.team]?.formation);
    const roleModel = getPlayerRoleModel(player, teams[player.team]?.formation);
    const paceScore = clamp((context.maxSpeed - 6.5) / 2.8, 0, 1);
    const roleBonuses = {
      creator: {
        gk: -0.08,
        rest: 0.02,
        wideBack: 0.08,
        pivot: 0.14,
        connector: 0.18,
        wideForward: 0.1,
        striker: 0.02,
        secondStriker: 0.12,
      },
      receiver: {
        gk: -0.18,
        rest: -0.02,
        wideBack: 0.06,
        pivot: 0.08,
        connector: 0.16,
        wideForward: 0.14,
        striker: 0.18,
        secondStriker: 0.18,
      },
      runner: {
        gk: -0.28,
        rest: -0.12,
        wideBack: 0.16,
        pivot: -0.04,
        connector: 0.08,
        wideForward: 0.22,
        striker: 0.2,
        secondStriker: 0.14,
      },
      dribbler: {
        gk: -0.24,
        rest: -0.1,
        wideBack: 0.1,
        pivot: 0.02,
        connector: 0.12,
        wideForward: 0.24,
        striker: 0.08,
        secondStriker: 0.13,
      },
      finisher: {
        gk: -0.42,
        rest: -0.18,
        wideBack: -0.08,
        pivot: -0.06,
        connector: 0.08,
        wideForward: 0.16,
        striker: 0.28,
        secondStriker: 0.22,
      },
      crosser: {
        gk: -0.3,
        rest: -0.12,
        wideBack: 0.24,
        pivot: -0.02,
        connector: 0.04,
        wideForward: 0.18,
        striker: -0.1,
        secondStriker: -0.04,
      },
      switcher: {
        gk: 0.02,
        rest: 0.08,
        wideBack: 0.1,
        pivot: 0.2,
        connector: 0.16,
        wideForward: 0.02,
        striker: -0.08,
        secondStriker: 0.02,
      },
    };
    const roleBonus = roleBonuses[strength]?.[roleKey] ?? 0;
    const roleModelBoost = roleModel.strengths?.[strength] ?? 0;
    const profile = context.profile;
    const base =
  strength === "runner"
    ? paceScore * 0.42 + profile.perception * 0.2 + profile.decisionSpeed * 0.18 + profile.tacticalDiscipline * 0.2
    : strength === "dribbler"
      ? profile.technicalSecurity * 0.3 + profile.pressResistance * 0.26 + profile.composure * 0.18 + paceScore * 0.26
      : strength === "finisher"
        ? profile.technicalSecurity * 0.28 + profile.composure * 0.22 + profile.decisionQuality * 0.26 + paceScore * 0.12 + profile.perception * 0.12
        : strength === "crosser" || strength === "switcher"
          ? profile.technicalSecurity * 0.34 + profile.decisionQuality * 0.26 + profile.perception * 0.22 + profile.composure * 0.18
          : strength === "receiver"
            ? profile.perception * 0.24 + profile.technicalSecurity * 0.26 + profile.decisionSpeed * 0.18 + profile.composure * 0.16 + paceScore * 0.16
            : profile.perception * 0.28 + profile.decisionQuality * 0.3 + profile.technicalSecurity * 0.2 + profile.composure * 0.12 + profile.decisionSpeed * 0.1;
    const tendencyBoost =
  strength === "runner"
    ? Math.max(getPlayerTendency(player, "boxRun"), getPlayerTendency(player, "overlap")) - 0.5
    : strength === "dribbler"
      ? getPlayerTendency(player, "dribble") - 0.5
      : strength === "crosser"
        ? getPlayerTendency(player, "earlyCross") - 0.5
        : strength === "switcher"
          ? getPlayerTendency(player, "switchPlay") - 0.5
          : strength === "receiver"
            ? getPlayerTendency(player, "passAndMove") - 0.5
            : strength === "creator"
              ? Math.max(getPlayerTendency(player, "lineBreakPass"), getPlayerTendency(player, "retain")) - 0.5
              : 0;
    return clamp(base + roleBonus + roleModelBoost + tendencyBoost * 0.18, 0, 1.18);
  }
  function getAutoPilotPossessionPlayer() {
    const owner = getBallOwner();
    if (owner) {
      return owner;
    }
    const claim = resolveLooseBallClaim(
      state.ball.position,
      state.ball.claimRadius + 1.1,
      null,
      0,
      {}
    );
    if (claim.player && claim.gap <= state.ball.claimRadius + 1.4) {
      connectBallToPlayerForNextAction(claim.player, state.ball.position, 0.48);
      return claim.player;
    }
    return null;
  }

  return { getAutoPilotRoleStrength, getAutoPilotPossessionPlayer };
}
