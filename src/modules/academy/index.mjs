import { mountAcademyUI } from "./academy-actions.mjs";
import { createAcademyAdapter } from "./academy-adapter.mjs";

export function createAcademyWorkspace(deps) {
  let controller;
  let scope;
  return function renderAcademyWorkspace() {
    const root = deps.getRoot();
    if (!root) return;
    const current = deps.getScope();
    if (!current || current !== scope || !root.querySelector(".academy-workspace")) {
      controller?.destroy();
      controller = null;
      scope = current;
      root.replaceChildren();
    }
    if (!current) return;
    if (controller) return controller.render();

    const adapter = createAcademyAdapter({
      ...deps,
      canEdit: () => deps.getScope() === current && deps.canEdit() && !deps.getState().academyRestricted,
      canOpenSession: () => deps.getScope() === current && deps.canOpenSession(),
    });
    controller = mountAcademyUI({ root, ...adapter });
  };
}
