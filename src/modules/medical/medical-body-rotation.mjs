import { athletePainter } from "../wellness/athlete-model.mjs";
import { renderWidth } from "../wellness/athlete-surface.mjs";
import { bodyMapVariant } from "../wellness/body-map-preference.mjs";

const turn = Math.PI / 2;
const views = ["front", "right", "back", "left"];

export function adjacentBodyView(view, step) {
  const index = (views.indexOf(view) + step) % views.length;
  return views[(index + views.length) % views.length];
}

export function createBodyRotation(figure, className, selectView) {
  const canvas = figure.ownerDocument.createElement("canvas");
  canvas.className = className;
  canvas.width = renderWidth * 2;
  canvas.height = 1280;
  canvas.setAttribute("aria-hidden", "true");
  figure.append(canvas);
  figure.classList.toggle("medical-rotatable", true);
  const context = canvas.getContext?.("2d");
  const win = figure.ownerDocument.defaultView;
  const variant = bodyMapVariant(win);
  canvas.dataset.variant = variant;
  let draw;
  let angle = 0, frame, gesture, dragged;
  function paint() {
    draw?.(context, angle);
  }
  if (context) {
    athletePainter(variant).then(render => {
      draw = render;
      if (canvas.isConnected) paint();
    }).catch(() => {
      // Keep the four calibrated reference views usable if the mesh fails to load.
      const image = new win.Image();
      image.onload = () => {
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, renderWidth - 344, 0, 688, canvas.height);
        canvas.dataset.renderer = "reference";
      };
      draw = () => {
        const path = "/assets/wellness/athlete-" + canvas.dataset.view + ".png";
        if (image.getAttribute("src") !== path) image.src = path;
      };
      paint();
    });
  }

  function orient(view) {
    gesture = null;
    if (frame) win.cancelAnimationFrame(frame);
    frame = null;
    figure.classList.toggle("is-turning", false);
    canvas.dataset.view = view;
    angle = views.indexOf(view) * turn;
    paint();
  }

  figure.addEventListener("pointerdown", event => {
    if (!event.isPrimary || event.button !== 0 || gesture) return;
    dragged = false;
    gesture = { id: event.pointerId, start: event.clientX, angle, distance: figure.clientWidth / 2 };
    event.target.setPointerCapture(event.pointerId);
  });
  figure.addEventListener("pointermove", event => {
    if (gesture?.id !== event.pointerId) return;
    const dx = event.clientX - gesture.start;
    if (!gesture.moving && Math.abs(dx) < 6) return;
    gesture.moving = true;
    dragged = true;
    // Only show clinical markers at one of the four calibrated projections.
    figure.classList.toggle("is-turning", true);
    angle = gesture.angle + turn * dx / gesture.distance;
    frame ??= win.requestAnimationFrame(() => {
      frame = null;
      if (canvas.isConnected) paint();
    });
  });
  function finish(event) {
    if (gesture?.id !== event.pointerId) return;
    const { moving, angle: start } = gesture;
    gesture = null;
    if (!moving) return;
    if (event.type !== "pointerup") return orient(canvas.dataset.view);
    const delta = (angle - start) / turn;
    const step = Math.round(delta) || (Math.abs(delta) > .18 ? Math.sign(delta) : 0);
    const next = adjacentBodyView(canvas.dataset.view, step);
    if (next === canvas.dataset.view) orient(next);
    else selectView(next);
  }
  for (const event of ["pointerup", "pointercancel", "lostpointercapture"]) {
    figure.addEventListener(event, finish);
  }
  figure.addEventListener("click", event => {
    if (dragged && event.detail) event.stopPropagation();
  }, true);
  return orient;
}
