import { bodyMarkerPoint, bodyViews, preferredBodyView, regionNames } from "../wellness/body-map-regions.mjs";
import { adjacentBodyView, createBodyRotation } from "./medical-body-rotation.mjs";

// Sort labels, not symptoms. Keep the original anchors and keyboard order even
// when several reports share one point. A day contains at most 16 symptoms.
function arrangeLabels(marks) {
  const sorted = [...marks].sort((a, b) => a.point.x - b.point.x);
  const leftCount = sorted.filter(({ point }) => point.x < .5).length;
  const split = Math.max(sorted.length - 8, Math.min(8, leftCount));
  for (const [side, column] of [sorted.slice(0, split), sorted.slice(split)].entries()) {
    column.sort((a, b) => a.point.y - b.point.y);
    const gap = Math.min(.125, .73 / Math.max(1, column.length - 1));
    let next = .15;
    column.forEach(({ pin, line, point }, i) => {
      const bottom = .88 - gap * (column.length - 1 - i);
      const y = Math.min(bottom, Math.max(next, point.y));
      next = y + gap;
      // The map's 344x640 projection scales uniformly with the canvas width.
      const dx = ((side ? 1.05 : -.05) - point.x) * 100;
      const dy = (y - point.y) * 100 * 640 / 344;
      pin.style.translate = `calc(-50% + ${dx}cqw) calc(-50% + ${dy}cqw)`;
      line.style.width = `${Math.hypot(dx, dy)}cqw`;
      line.style.rotate = `${Math.atan2(-dy, -dx)}rad`;
    });
  }
}

// Each mark represents one symptom on this date, even when two share a region.
export function createMedicalDayMap(doc, sensations, onSelect, modelVariant) {
  function element(tag, name, text) {
    const el = doc.createElement(tag);
    el.className = "medical-day-" + name;
    if (text !== undefined) el.textContent = text;
    return el;
  }

  const panel = element("section", "map");
  panel.setAttribute("aria-label", "Body map");
  const views = element("div", "views");
  views.setAttribute("role", "group");
  views.setAttribute("aria-label", "Body view");
  const figure = element("div", "figure");
  const rotate = createBodyRotation(figure, "medical-day-athlete", view => show(view, selected), modelVariant);
  const markers = element("div", "markers");
  const orientation = element("div", "orientation");
  const caption = element("p", "caption");
  caption.setAttribute("role", "status");
  figure.append(markers, orientation);
  const stage = element("div", "stage");
  const turnButton = (step, label) => {
    const button = element("button", "turn");
    button.type = "button";
    button.setAttribute("aria-label", label);
    button.title = label;
    button.addEventListener("click", () => show(adjacentBodyView(currentView, step), selected));
    return button;
  };
  stage.append(figure);
  const footer = element("div", "footer");
  footer.append(turnButton(-1, "Rotate left"), caption, turnButton(1, "Rotate right"));
  panel.append(views, stage, footer);
  const position = (s, view) => (s.view === view && s.point) || bodyMarkerPoint(view, s.region);
  const originalView = s => position(s, s.view) ? s.view : preferredBodyView(s.region);
  const controls = new Map();
  let currentView;
  let selected;

  function activate(index, fromPin = false) {
    selected = index;
    const symptom = sensations[index];
    for (const [i, marker] of visible) marker.setAttribute("aria-pressed", String(index === i));
    if (symptom) {
      const exact = currentView === symptom.view && symptom.point;
      caption.replaceChildren(
        element("strong", "region", `${index + 1}. ${regionNames[symptom.region]}`),
        element("span", "source", `${exact ? "Player mark" : "Approximate area"} · ${symptom.intensity}/10`),
      );
    } else {
      caption.textContent = sensations.length ? "No marks in this view" : "No symptoms reported";
    }
    onSelect(index, fromPin);
  }

  const visible = new Map();
  function show(view, index) {
    if (view !== currentView) {
      currentView = view;
      rotate(view);
      for (const [id, control] of controls) control.setAttribute("aria-pressed", String(id === view));
      const sides = view === "front" ? ["R", "L"] : view === "back" ? ["L", "R"] : [];
      orientation.replaceChildren(...sides.map(side => element("span", "side", side)));
      visible.clear();
      const marks = [];
      sensations.forEach((symptom, i) => {
        const point = position(symptom, view);
        if (!point) return;
        const pin = doc.createElement("button");
        const line = element("span", "leader");
        line.setAttribute("aria-hidden", "true");
        pin.append(line, element("span", "number", String(i + 1)));
        pin.type = "button";
        pin.className = "medical-wellness-heatmap-marker";
        pin.dataset.source = symptom.view === view && symptom.point ? "player" : "area";
        pin.setAttribute("aria-label", `${i + 1}. ${regionNames[symptom.region]}, ${symptom.intensity} out of 10`);
        pin.style.left = `${point.x * 100}%`;
        pin.style.top = `${point.y * 100}%`;
        pin.addEventListener("click", () => activate(i, true));
        marks.push({ pin, line, point });
        visible.set(i, pin);
      });
      arrangeLabels(marks);
      markers.replaceChildren(...visible.values());
    }
    activate(visible.has(index) ? index : visible.keys().next().value);
  }

  for (const [id, label] of Object.entries(bodyViews)) {
    const control = element("button", "view", label);
    control.type = "button";
    control.addEventListener("click", () => show(id, selected));
    controls.set(id, control);
    views.append(control);
  }

  function locate(index) {
    show(originalView(sensations[index]), index);
  }
  if (sensations.length) locate(0);
  else show("front");
  return { panel, locate };
}
