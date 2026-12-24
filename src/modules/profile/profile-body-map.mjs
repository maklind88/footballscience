import { bodyMapVariant, setBodyMapVariant } from "../wellness/body-map-preference.mjs";

export function mountProfileBodyMap(panel, userId, previous) {
  if (!panel || !userId) return;
  const doc = panel.ownerDocument;
  const win = doc.defaultView;
  const buttons = panel.querySelectorAll("[data-body-model]");
  const choice = panel.querySelector("[data-body-map-choice]");
  const status = panel.querySelector('[role="status"]');

  function update() {
    const selected = bodyMapVariant(win);
    for (const button of buttons) {
      const active = button.dataset.bodyModel === selected;
      button.setAttribute("aria-pressed", String(active));
      if (active) choice.textContent = button.textContent;
    }
  }

  for (const button of buttons) {
    button.addEventListener("click", () => {
      const saved = setBodyMapVariant(win, userId, button.dataset.bodyModel);
      update();
      status.textContent = saved ? "Saved on this device." : "Could not save on this device.";
    });
  }

  // Opening Profile alone must not fetch either mesh or start WebGL.
  let previewPending = false;
  panel.addEventListener("toggle", async () => {
    if (!panel.open || previewPending) return;
    previewPending = true;
    try {
      const { athletePainter } = await import("../wellness/athlete-model.mjs");
      await Promise.all(Array.from(buttons, async button => {
        if (button.querySelector("canvas")) return;
        const paint = await athletePainter(button.dataset.bodyModel);
        if (!panel.isConnected) return;
        const canvas = doc.createElement("canvas");
        canvas.width = 196;
        canvas.height = 320;
        canvas.setAttribute("aria-hidden", "true");
        paint(canvas.getContext("2d"), .35);
        button.prepend(canvas);
      }));
    } catch {
      status.textContent = "Preview unavailable.";
    } finally {
      previewPending = false;
    }
  });
  update();
  panel.hidden = false;
  panel.dataset.viewer = userId;
  panel.open = previous?.open && previous.dataset.viewer === userId;
}
