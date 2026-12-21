export function createOffensiveTargetSetup({
  applyGenerativePrincipleSupportTargets,
  chooseOffensiveAutopilotRunner,
  enforceOffensiveOccupationZones,
  enforceOffensiveTargetSpacing,
  getFormationPositions,
  getOffensiveActionPrinciple,
  getOffensiveAutopilotProfile,
  getOffensiveAutopilotTarget,
  getOffensivePhaseKey,
  getState,
  pitch,
  shouldSkipOffensiveAutopilotPlayer,
  teamRosterOrder,
  teams,
}) {
  return function prepareOffensiveTargets(teamId, ballPoint) {
    const state = getState();
    const formation = teams[teamId]?.formation ?? "4-3-3";
    const phaseKey = getOffensivePhaseKey(teamId, ballPoint);
    const profile = getOffensiveAutopilotProfile(teamId, ballPoint, phaseKey);
    const roster = teamRosterOrder[teamId] ?? [];
    const basePositions = getFormationPositions(formation, teamId);
    const baseYById = new Map(
      roster.map((playerId, index) => [playerId, basePositions[index]?.y ?? pitch.width / 2])
    );
    const actionMeta = state.draftStep ?? {
      actionType: state.ball.actionType,
      carrierPlayerId: state.ball.carrierPlayerId,
      receiverPlayerId: state.ball.receiverPlayerId,
      beforeSnapshot: {
        ball: {
          ownerPlayerId: state.ball.initiatorPlayerId ?? state.ball.ownerPlayerId,
        },
      },
    };
    const targets = new Map();
    state.players
      .filter((player) => player.team === teamId && !shouldSkipOffensiveAutopilotPlayer(player, actionMeta))
      .forEach((player) => {
        targets.set(
          player.id,
          getOffensiveAutopilotTarget(
            player,
            ballPoint,
            actionMeta,
            profile,
            baseYById.get(player.id) ?? player.position.y
          )
        );
      });
    let runner = chooseOffensiveAutopilotRunner(teamId, targets, actionMeta, ballPoint, profile);
    if (runner) {
      targets.set(
        runner.id,
        getOffensiveAutopilotTarget(
          runner,
          ballPoint,
          actionMeta,
          profile,
          baseYById.get(runner.id) ?? runner.position.y,
          true
        )
      );
    }
    enforceOffensiveOccupationZones(teamId, targets, ballPoint, profile);
    enforceOffensiveTargetSpacing(teamId, targets, ballPoint, profile);
    const principle = getOffensiveActionPrinciple(teamId, ballPoint, actionMeta, profile);
    if (principle?.runner) {
      runner = principle.runner;
      targets.set(principle.runner.id, principle.runnerTarget);
    }
    const supportPrinciple = applyGenerativePrincipleSupportTargets(teamId, targets, ballPoint, actionMeta, profile);
    const coreProtectedIds = new Set([
      actionMeta?.carrierPlayerId,
      actionMeta?.receiverPlayerId,
      actionMeta?.beforeSnapshot?.ball?.ownerPlayerId,
      state.ball.initiatorPlayerId,
      state.ball.receiverPlayerId,
      principle?.runner?.id,
      ...(supportPrinciple.protectedIds ?? []),
    ].filter(Boolean));
    return { state, profile, actionMeta, targets, runner, principle, supportPrinciple, coreProtectedIds };
  };
}
