import { createNutritionClient } from "./api.mjs";
import { nutritionSchedule } from "./integration.mjs";
import { mountNutritionWorkspace } from "./workspace.mjs";

export async function mountNutrition({ root, getSources, isCurrent, ...options }) {
  const client = createNutritionClient(options);
  const data = await client.reload();
  if (!isCurrent()) return;
  const getSchedule = () => nutritionSchedule(getSources());
  return mountNutritionWorkspace(root, {
    data, schedule: getSchedule(), today: client.today(), roster: client.roster(), role: "nutritionist",
    getSchedule, getRoster: client.roster, getToday: client.today,
    save: client.save, reload: client.reload,
  });
}
