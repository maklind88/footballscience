import { playerHeaderIcon } from "../components/playerHeaderIcons.js";
import { clipDrawingColors, drawingColor, drawingWeights, drawingWeight, drawingPauseOptions, DEFAULT_DRAWING_PAUSE } from "./timeline.clip-drawing.model.js";
import { handles, zoneVertices } from "./clipDrawingGeometry.js";

const icons = { select:"mousePointer2", arrow:"arrowUpRight", curve:"redo", line:"minus", circle:"circle", area:"square", spotlight:"focus" };
const titles = {select:"Select and edit",curve:"Curved arrow"};
const toolButton = (key, label, icon, attrs = "") =>
  `<button type="button" data-clip-drawing-${key} aria-label="${label}" title="${label}" ${attrs}>${playerHeaderIcon(icon)}</button>`;

export function renderClipDrawToggle() {
  return toolButton("toggle", "Draw", "paintbrush", 'aria-expanded="false" aria-controls="clip-drawing-tools" disabled');
}

export function renderClipDrawingOverlay(canEdit) {
  return `<svg xmlns="http://www.w3.org/2000/svg" class="video-analysis-clip-drawing" data-clip-drawing-overlay aria-hidden="true"></svg>
    ${canEdit ? `<div id="clip-drawing-tools" class="video-analysis-clip-drawing__tools" tabindex="-1" data-clip-drawing-tools role="group" aria-label="Drawing tools" hidden>
      <div class="video-analysis-clip-drawing__group" role="group" aria-label="Shapes">
        ${toolButton("grip", "Move drawing toolbar", "gripVertical")}
        ${Object.entries(icons).map(([tool,icon]) => toolButton(`tool="${tool}"`, titles[tool] || tool[0].toUpperCase()+tool.slice(1), icon, 'aria-pressed="false"')).join("")}
        <button type="button" data-clip-drawing-tool="track" title="Click a player or drag around them to follow" aria-pressed="false">Track</button>
      </div>
      <div class="video-analysis-clip-drawing__group" role="group" aria-label="Selected drawing" data-shape-actions hidden>
        ${toolButton("copy", "Duplicate selected drawing", "copy")}
        ${toolButton("delete", "Delete selected drawing", "trash2")}
      </div>
      <div class="video-analysis-clip-drawing__group" role="group" aria-label="Drawing color">
        ${Object.entries(clipDrawingColors).map(([key, hex]) => {
          const label = key[0].toUpperCase() + key.slice(1);
          return `<button type="button" data-clip-drawing-color="${key}" aria-label="${label}" title="${label}"
            aria-pressed="false"><span style="background:${hex}"></span></button>`;
        }).join("")}
      </div>
      <div class="video-analysis-clip-drawing__group" role="group" aria-label="Stroke width" data-drawing-weights>
        ${Object.entries(drawingWeights).map(([weight,width])=>{
          const name=weight[0].toUpperCase()+weight.slice(1)+" stroke";
          return `<button type="button" data-drawing-weight="${weight}" title="${name}" aria-label="${name}" aria-pressed="false"><i style="height:${width}px"></i></button>`;
        }).join("")}
      </div>
      <label class="video-analysis-clip-drawing__group video-analysis-clip-drawing__pause" data-drawing-static>
        Pause
        <select data-clip-drawing-pause aria-label="Drawing pause" title="Pause on this frame">
          ${drawingPauseOptions.map(seconds => `<option value="${seconds}" ${seconds === DEFAULT_DRAWING_PAUSE ? "selected" : ""}>${seconds} s</option>`).join("")}
        </select>
      </label>
      <label class="video-analysis-clip-drawing__group video-analysis-clip-drawing__pause" data-drawing-motion hidden>
        Follow
        <select data-clip-follow-duration aria-label="Follow player for">
          <option value="3">3 s</option><option value="5" selected>5 s</option><option value="7">7 s</option>
        </select>
      </label>
      <div class="video-analysis-clip-drawing__group fs-track-options" data-track-options hidden>
        <button type="button" data-track-adjust aria-pressed="false" title="Drag a tracked ring to correct its position">Adjust</button>
        <button type="button" data-track-ball aria-pressed="false" title="Track the ball in this preview">Ball</button>
        <button type="button" data-clear-ball aria-label="Clear ball track" title="Clear ball track" hidden>${playerHeaderIcon("x")}</button>
        <button type="button" data-track-map aria-pressed="false" title="Show tracked players on the pitch">2D</button>
        <button type="button" data-track-distance aria-pressed="false" title="Estimate distance between two tracked players">Distance</button>
      </div>
      <div class="video-analysis-clip-drawing__group" role="group" aria-label="Annotations">
        ${toolButton("undo", "Undo drawing", "undo2")}
        ${toolButton("redo", "Redo drawing", "redo2")}
        ${toolButton("clear", "Clear drawings on this frame", "eraser")}
      </div>
      <div class="video-analysis-clip-drawing__group" role="group" aria-label="Drawing moments">
        ${toolButton('jump="previous"', "Previous drawing", "chevronLeft")}
        <span class="video-analysis-clip-drawing__time" data-clip-drawing-time aria-label="Position in clip"></span>
        ${toolButton('jump="next"', "Next drawing", "chevronRight")}
      </div>
      ${toolButton("done", "Done drawing", "check")}
      <div class="fs-follow-status" hidden><span role="status"></span><button type="button" data-follow-cancel>Cancel</button></div>
    </div>` : ""}`;
}

export function selectionMarkup(item,rect) {
  if (!item || !rect) return "";
  return handles(item).map(({x,y,id}) =>
    `<circle data-handle="${id}" cx="${x*rect.width/100}" cy="${y*rect.height/100}" r="5"/>`).join("");
}

export function clipDrawingMarkup(drawings, rect) {
  const x = value => Number((value * rect.width / 100).toFixed(3));
  const y = value => Number((value * rect.height / 100).toFixed(3));
  const ellipse = (geometry, attrs) => `<ellipse ${attrs} cx="${x(geometry.cx)}" cy="${y(geometry.cy)}" rx="${x(geometry.rx)}" ry="${y(geometry.ry)}"/>`;
  const spotlights = drawings.filter(item => item.tool === "spotlight");
  const fullRect = `width="${rect.width}" height="${rect.height}" stroke="none"`;
  const dim = spotlights.length ? `<defs><mask id="clip-drawing-spotlight-mask" maskUnits="userSpaceOnUse" x="0" y="0" ${fullRect}>
    <rect ${fullRect} fill="white"/>${spotlights.map(item => ellipse(item.geometry, 'fill="black" stroke="none"')).join("")}
    </mask></defs><rect ${fullRect} fill="black" opacity=".46" mask="url(#clip-drawing-spotlight-mask)"/>` : "";
  return dim + drawings.map(({ tool, geometry, color, weight }) => {
    const width = drawingWeights[drawingWeight(weight)];
    const stroke = `stroke="${clipDrawingColors[drawingColor(color)]}" stroke-width="${width}"`;
    if (tool === "spotlight") return ellipse(geometry, `class="is-spotlight" ${stroke}`);
    if (tool === "circle" || tool === "track") return ellipse(geometry, stroke);
    const x1 = x(geometry.x1), y1 = y(geometry.y1), x2 = x(geometry.x2), y2 = y(geometry.y2);
    if (tool === "area" && geometry.x3 != null) {
      const points=zoneVertices(geometry).map(p=>x(p.x)+","+y(p.y)).join(" ");
      return `<polygon points="${points}" ${stroke} fill="${clipDrawingColors[drawingColor(color)]}" fill-opacity=".16"/>`;
    }
    if (tool === "area") return `<rect x="${Math.min(x1,x2)}" y="${Math.min(y1,y2)}" width="${Math.abs(x2-x1)}" height="${Math.abs(y2-y1)}" ${stroke} fill="${clipDrawingColors[drawingColor(color)]}" fill-opacity=".16"/>`;
    const qx = geometry.qx == null ? x1 : x(geometry.qx), qy = geometry.qy == null ? y1 : y(geometry.qy);
    const line = geometry.qx == null ? `<line ${stroke} x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`
      : `<path ${stroke} d="M${x1} ${y1} Q${qx} ${qy} ${x2} ${y2}"/>`;
    if (tool !== "arrow") return line;
    const angle = qx===x2 && qy===y2 ? Math.atan2(y2-y1,x2-x1) : Math.atan2(y2-qy,x2-qx);
    const size = Math.min(Math.max(10+width*1.5, rect.width * .015), Math.hypot(x2 - x1, y2 - y1) * .65);
    const wing = direction => {
      const a = angle + direction * Math.PI / 5;
      return `${x2 - size * Math.cos(a)},${y2 - size * Math.sin(a)}`;
    };
    return `${line}<polyline ${stroke} points="${wing(-1)} ${x2},${y2} ${wing(1)}"/>`;
  }).join("");
}
