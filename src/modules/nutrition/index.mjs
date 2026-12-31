import { renderWorkspaceTopCardIdentity } from "../platform/workspace-top-card.mjs";
import { createNutritionClient } from "./api.mjs";
import { nutritionSchedule } from "./integration.mjs";
import { mountNutritionWorkspace } from "./workspace.mjs";

export async function mountNutrition({ root, getSources, isCurrent, ...options }) {
  const client = createNutritionClient(options);
  const data = await client.reload();
  if (!isCurrent()) return;
  const getSchedule = () => nutritionSchedule(getSources());
  // Keep the platform's chat and notifications mounted when the planner redraws.
  root.innerHTML = `<header class="workspace-top-card">${renderWorkspaceTopCardIdentity({ title: "Nutrition" })}</header>
    <div class="nutrition-content"></div>`;
  return mountNutritionWorkspace(root.querySelector(".nutrition-content"), {
    data, schedule: getSchedule(), today: client.today(), roster: client.roster(), role: "nutritionist",
    getSchedule, getRoster: client.roster, getToday: client.today,
    save: client.save, reload: client.reload, isCurrent, subscribeUpdates: options.subscribeUpdates,
    getVersion: client.version, refresh: client.refresh,
  });
}
