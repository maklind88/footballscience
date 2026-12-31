import { icon } from "./nutrition-renderer.mjs";
import { labels } from "./nutrition-state.mjs";

// Use the same outline symbols as the planner headers.
export function mealArt(slot) {
  return icon(labels[slot] || "Snack").replace('class="n-icon"', 'class="n-icon n-meal-art"');
}
