import { createGameSimulatorAutopilotNextAction } from "./autopilot-next-action.mjs";
import { createGameSimulatorOffensiveAutopilotTargetBuilder } from "./autopilot-offensive-target-builder.mjs";
import { createGameSimulatorDefensiveAutopilotTargetBuilder } from "./autopilot-defensive-target-builder.mjs";

export function createGameSimulatorAutopilotTargets(deps = {}) {
  const { chooseAutoPilotNextAction } = createGameSimulatorAutopilotNextAction(deps);
  const { buildOffensiveAutopilotTargets } = createGameSimulatorOffensiveAutopilotTargetBuilder(deps);
  const { buildDefensiveAutopilotTargets } = createGameSimulatorDefensiveAutopilotTargetBuilder(deps);

  return {
    buildOffensiveAutopilotTargets,
    buildDefensiveAutopilotTargets,
    chooseAutoPilotNextAction,
  };
}
