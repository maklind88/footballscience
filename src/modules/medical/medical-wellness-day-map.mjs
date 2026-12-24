import { bodyMarkerPoint, bodyViews, preferredBodyView, regionNames } from "../wellness/body-map-regions.mjs";
import { adjacentBodyView, createBodyRotation } from "./medical-body-rotation.mjs";

// Each mark represents one symptom on this date, even when two share a region.
export function createMedicalDayMap(doc, sensations, onSelect) {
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
  const rotate = createBodyRotation(figure, "medical-day-athlete", view => show(view, selected));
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
  stage.append(turnButton(-1, "Rotate left"), figure, turnButton(1, "Rotate right"));
  panel.append(views, stage, caption);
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
      caption.textContent = `${index + 1}. ${regionNames[symptom.region]} · ${exact ? "Player mark" : "Region location"}`;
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
      sensations.forEach((symptom, i) => {
        const point = position(symptom, view);
        if (!point) return;
        const pin = doc.createElement("button");
        pin.textContent = String(i + 1);
        pin.type = "button";
        pin.className = "medical-wellness-heatmap-marker";
        pin.setAttribute("aria-label", `${i + 1}. ${regionNames[symptom.region]}, ${symptom.intensity} out of 10`);
        pin.style.left = `${point.x * 100}%`;
        pin.style.top = `${point.y * 100}%`;
        pin.addEventListener("click", () => activate(i, true));
        visible.set(i, pin);
      });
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
