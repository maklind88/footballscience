// Fit user-authored text to its own cell. Never rescale a board, change player
// positions, or shorten the saved notes. The print clone inherits these sizes.
export function fitCoachSheet(root) {
  const sheet = root.querySelector(".session-coach-sheet");
  if (!sheet) return;
  const cells = [...sheet.querySelectorAll("[data-sheet-fit]")];
  for (const cell of cells) cell.style.removeProperty("font-size");
  let pending = cells.map(cell => ({ cell, size: parseFloat(getComputedStyle(cell).fontSize) }));
  // Batch reads before writes to avoid forcing layout per exercise.
  for (let step = 0; step < 10 && pending.length; step++) {
    pending = pending.filter(({cell}) => cell.scrollHeight > cell.clientHeight + 1 || cell.scrollWidth > cell.clientWidth + 1);
    for (const entry of pending) {
      entry.size *= .88;
      entry.cell.style.fontSize = entry.size + "px";
    }
  }
}

export function mountCoachSheet(root) {
  fitCoachSheet(root);
  const button = root.querySelector("[data-sheet-enlarge]");
  if (!button) return;
  const preview = root.querySelector(".session-print-preview-scroll");
  button.addEventListener("click", () => {
    const enlarged = preview.classList.toggle("is-board-preview");
    button.setAttribute("aria-pressed", String(enlarged));
    button.querySelector("span").textContent = enlarged ? "Full sheet" : "Enlarge boards";
  });
}
