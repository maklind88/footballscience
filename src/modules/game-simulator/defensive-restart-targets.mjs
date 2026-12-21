import { createGameSimulatorAutopilotDefensiveGoalkeeperTargets } from "./autopilot-defensive-goalkeeper-targets.mjs";
import { createGameSimulatorAutopilotDefensivePressTargets } from "./autopilot-defensive-press-targets.mjs";
import { createGameSimulatorAutopilotDefensiveCornerTargets } from "./autopilot-defensive-corner-targets.mjs";
import { createGameSimulatorAutopilotDefensiveFreeKickTargets } from "./autopilot-defensive-free-kick-targets.mjs";
import { createGameSimulatorAutopilotDefensivePenaltyTargets } from "./autopilot-defensive-penalty-targets.mjs";
import { createGameSimulatorAutopilotDefensiveThrowInTargets } from "./autopilot-defensive-throw-in-targets.mjs";
import { createGameSimulatorAutopilotDefensivePrioritySpaceProtectionTargets } from "./autopilot-defensive-priority-space-protection-targets.mjs";

export function createDefensiveRestartTargets({
  clamp, clampToPitch, cloneRestartPhase, cloneVector, computeTimeToCoverDistance, distance,
  getAttackDirectionSign, getAttackingDepth, getCornerKickSpot, getDefendingDirectionSign,
  getDefensiveAutopilotLineKey, getDefensiveAutopilotProfile, getDefensiveLineDistanceFromOwnGoal,
  getDistanceFromOwnGoal, getOffensiveRoleKey, getOpponentGoalCenter, getOpponentPenaltySpot,
  getOtherTeamId, getOwnGoalCenter, getPitchThreatProfile, getPlayerById, getPlayerDecisionContext,
  getPlayerMagnetLabel, getShotAngleQuality, getWideSideSign, isAerialFlightStyle, isGoalkeeper, lerp,
  moveTowards, normalize, pitch, teams, uniquePrincipleLabels, vec, state,
}) {
  const defensiveGoalkeeperTargets = createGameSimulatorAutopilotDefensiveGoalkeeperTargets({
    clamp,
    clampToPitch,
    cloneVector,
    computeTimeToCoverDistance,
    distance,
    getAttackDirectionSign,
    getDefendingDirectionSign,
    getDefensiveAutopilotProfile,
    getDefensiveLineDistanceFromOwnGoal,
    getDistanceFromOwnGoal,
    getOtherTeamId,
    getOwnGoalCenter,
    getPitchThreatProfile,
    getWideSideSign,
    isAerialFlightStyle,
    lerp,
    pitch,
    state,
    uniquePrincipleLabels,
  });
  const {
    getDefensiveLineActionLabels,
    getDefensiveGoalkeeperTarget,
    getDefensiveGoalkeeperSweeperContext,
    applyDefensiveGoalkeeperSweeperTarget,
    getDefensiveGoalkeeperShotSetContext,
    getDefensiveGoalkeeperShotSetTarget,
    applyDefensiveGoalkeeperShotSetTarget,
  } = defensiveGoalkeeperTargets;
  const defensivePressTargets = createGameSimulatorAutopilotDefensivePressTargets({
    clamp,
    clampToPitch,
    cloneVector,
    distance,
    getDefendingDirectionSign,
    getDefensiveAutopilotLineKey,
    getDistanceFromOwnGoal,
    getOffensiveRoleKey,
    getOtherTeamId,
    getPitchThreatProfile,
    getPlayerById,
    getPlayerDecisionContext,
    getPlayerMagnetLabel,
    getWideSideSign,
    isGoalkeeper,
    lerp,
    pitch,
    state,
    teams,
  });
  const {
    chooseDefensiveAutopilotPresser,
    getDefensivePressTarget,
    getDefensiveAngledPressTarget,
    applyDefensivePresserAngleTarget,
    getGoalkeeperBuildOutPressContext,
    pickDefensiveAutopilotPlayer,
    getGoalkeeperBuildOutPressTarget,
    applyGoalkeeperBuildOutPressTargets,
  } = defensivePressTargets;
  const defensivePrioritySpaceProtectionTargets = createGameSimulatorAutopilotDefensivePrioritySpaceProtectionTargets({
    clamp,
    clampToPitch,
    distance,
    getDefendingDirectionSign,
    getDistanceFromOwnGoal,
    getOtherTeamId,
    getOpponentPenaltySpot,
    getPitchThreatProfile,
    getPlayerMagnetLabel,
    getWideSideSign,
    isGoalkeeper,
    lerp,
    pitch,
    state,
    vec,
  });
  const {
    getDefensiveThreatResponse,
    getDefensivePrioritySpacePoint,
    pickDefensiveProtectionPlayer,
    applyDefensivePrioritySpaceProtectionTargets,
  } = defensivePrioritySpaceProtectionTargets;
  const defensiveCornerTargets = createGameSimulatorAutopilotDefensiveCornerTargets({
    clamp,
    clampToPitch,
    cloneRestartPhase,
    cloneVector,
    distance,
    getCornerKickSpot,
    getDefendingDirectionSign,
    getOtherTeamId,
    lerp,
    pickDefensiveAutopilotPlayer,
    pitch,
    state,
    uniquePrincipleLabels,
  });
  const {
    getDefensiveCornerContext,
    getDefensiveCornerTarget,
    applyDefensiveCornerSetPieceTargets,
  } = defensiveCornerTargets;
  function getRestartActionMeta() {
    return state.draftStep ?? {
      actionType: state.ball.actionType,
      target: state.ball.target,
      beforeSnapshot: {
        restartPhase: cloneRestartPhase(state.restartPhase),
        ball: {
          position: cloneVector(state.ball.position),
          ownerPlayerId: state.ball.initiatorPlayerId ?? state.ball.ownerPlayerId,
        },
      },
    };
  }
  const defensiveFreeKickTargets = createGameSimulatorAutopilotDefensiveFreeKickTargets({
    clamp,
    clampToPitch,
    cloneVector,
    distance,
    getAttackingDepth,
    getDefendingDirectionSign,
    getOtherTeamId,
    getOpponentGoalCenter,
    getOwnGoalCenter,
    getRestartActionMeta,
    getShotAngleQuality,
    getWideSideSign,
    lerp,
    moveTowards,
    normalize,
    pickDefensiveAutopilotPlayer,
    pitch,
    state,
    uniquePrincipleLabels,
  });
  const {
    getDefensiveFreeKickContext,
    getFreeKickWallTarget,
    getDefensiveFreeKickTarget,
    applyDefensiveFreeKickSetPieceTargets,
  } = defensiveFreeKickTargets;
  const defensivePenaltyTargets = createGameSimulatorAutopilotDefensivePenaltyTargets({
    clampToPitch,
    cloneVector,
    getDefendingDirectionSign,
    getOtherTeamId,
    getOpponentPenaltySpot,
    getRestartActionMeta,
    getWideSideSign,
    pickDefensiveAutopilotPlayer,
    pitch,
    state,
    uniquePrincipleLabels,
  });
  const {
    getDefensivePenaltyContext,
    getDefensivePenaltyTarget,
    applyDefensivePenaltySetPieceTargets,
  } = defensivePenaltyTargets;
  const defensiveThrowInTargets = createGameSimulatorAutopilotDefensiveThrowInTargets({
    clamp,
    clampToPitch,
    cloneVector,
    distance,
    getDefendingDirectionSign,
    getOtherTeamId,
    getRestartActionMeta,
    getWideSideSign,
    lerp,
    moveTowards,
    pickDefensiveAutopilotPlayer,
    pitch,
    state,
    uniquePrincipleLabels,
  });
  const {
    getDefensiveThrowInContext,
    getDefensiveThrowInTarget,
    applyDefensiveThrowInSetPieceTargets,
  } = defensiveThrowInTargets;

  return {
    getDefensiveLineActionLabels, getDefensiveGoalkeeperTarget, getDefensiveGoalkeeperSweeperContext,
    applyDefensiveGoalkeeperSweeperTarget, getDefensiveGoalkeeperShotSetContext,
    getDefensiveGoalkeeperShotSetTarget, applyDefensiveGoalkeeperShotSetTarget,
    chooseDefensiveAutopilotPresser, getDefensivePressTarget, getDefensiveAngledPressTarget,
    applyDefensivePresserAngleTarget, getGoalkeeperBuildOutPressContext, pickDefensiveAutopilotPlayer,
    getGoalkeeperBuildOutPressTarget, applyGoalkeeperBuildOutPressTargets, getDefensiveThreatResponse,
    getDefensivePrioritySpacePoint, pickDefensiveProtectionPlayer,
    applyDefensivePrioritySpaceProtectionTargets, getDefensiveCornerContext, getDefensiveCornerTarget,
    applyDefensiveCornerSetPieceTargets, getRestartActionMeta, getDefensiveFreeKickContext,
    getFreeKickWallTarget, getDefensiveFreeKickTarget, applyDefensiveFreeKickSetPieceTargets,
    getDefensivePenaltyContext, getDefensivePenaltyTarget, applyDefensivePenaltySetPieceTargets,
    getDefensiveThrowInContext, getDefensiveThrowInTarget, applyDefensiveThrowInSetPieceTargets,
  };
}
