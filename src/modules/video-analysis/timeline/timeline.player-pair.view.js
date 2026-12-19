import { playerHeaderIcon } from "../components/playerHeaderIcons.js";
import { containedVideoRect } from "./timeline.player-pair.geometry.js";

export function renderPlayerPairTool() {
  return `<button type="button" data-player-pair-toggle aria-label="Follow two players" title="Follow two players" aria-pressed="false">${playerHeaderIcon("ruler")}</button>
    <button type="button" data-body-motion-toggle aria-label="Body Motion" title="Body Motion" aria-pressed="false">${playerHeaderIcon("personStanding")}</button>
    <button type="button" data-fs-replay title="3D replay" aria-label="3D replay" aria-haspopup="dialog">3D</button>`;
}

export function renderPlayerPairOverlay() {
  return `<div class="video-analysis-player-pair" data-player-pair hidden>
    <canvas data-player-pair-canvas aria-label="Player tracking overlay"></canvas>
    <div class="video-analysis-player-pair__status">
      <output data-player-pair-status role="status"></output>
      <button type="button" hidden data-pair-calibrate>Calibrate pitch</button>
      <div data-fs-body-options hidden>
        <select aria-label="Visible joints"><option value="full">Full body</option><option value="upper">Upper body</option><option value="lower">Lower body</option></select>
        <label><input type="checkbox" data-body-trail> Movement trail</label>
        <label><input type="checkbox" data-body-spotlight> Spotlight</label>
        <span>Left</span><span>Right</span>
      </div>
      <button type="button" data-player-pair-retry aria-label="Select two players again" title="Select two players again">${playerHeaderIcon("pencil")}</button>
      <button type="button" data-player-pair-hide aria-label="Hide tracking" title="Hide tracking">${playerHeaderIcon("x")}</button>
    </div>
  </div>`;
}

const bodyLinks = [[11,12], [11,13], [13,15], [12,14], [14,16], [11,23], [12,24], [23,24], [23,25], [25,27], [24,26], [26,28]];

export function drawBodyMotion(ctx, joints, x, y) {
  const points = new Map(joints.map(([id, nx, ny]) => [id, [x(nx), y(ny)]]));
  const ys = [...points.values()].map(([, py]) => py);
  const stroke = Math.max(.6, Math.min(2, (Math.max(...ys) - Math.min(...ys)) / 28));
  ctx.beginPath();
  for (const [a, b] of bodyLinks) {
    if (!points.has(a) || !points.has(b)) continue;
    ctx.moveTo(...points.get(a)); ctx.lineTo(...points.get(b));
  }
  ctx.strokeStyle = "#091510"; ctx.lineWidth = stroke * 2; ctx.stroke();
  ctx.strokeStyle = "#51e6ef"; ctx.lineWidth = stroke; ctx.stroke();
  for (const [id, [px, py]] of points) {
    ctx.fillStyle = id % 2 ? "#51e6ef" : "#ffe36b";
    ctx.beginPath(); ctx.arc(px, py, stroke*1.55, 0, Math.PI * 2); ctx.fill();
  }
}

export function drawPlayerPair(canvas, video, { points, joints, boxes = [], distanceLabel = "", trail = [], spotlight } = {}) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const ratio = Math.min(2, canvas.ownerDocument.defaultView.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * ratio) || canvas.height !== Math.round(height * ratio)) {
    canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const rect = containedVideoRect(width, height, video.videoWidth, video.videoHeight);
  if (!rect) return;
  const x = value => rect.x + value * rect.width;
  const y = value => rect.y + value * rect.height;
  ctx.lineWidth = 2;
  const colours = ["#51e6ef", "#ffe36b"];
  if (spotlight) {
    const radius = Math.max(9, spotlight.width * rect.width * .78);
    const foot = spotlight.groundPoint;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x,rect.y,rect.width,rect.height);
    ctx.clip();
    ctx.beginPath();
    ctx.ellipse(x(foot.x),y(foot.y),radius,radius * .32,0,0,Math.PI*2);
    ctx.fillStyle = "rgba(255,226,82,.24)";
    ctx.fill();
    ctx.strokeStyle = "#18210fde"; ctx.lineWidth = 4; ctx.stroke();
    ctx.strokeStyle = "#ffe35b"; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
  }
  if (trail.length) {
    ctx.strokeStyle = "#ffe36b";
    ctx.beginPath();
    for (const [nx,ny] of trail) ctx.lineTo(x(nx),y(ny));
    ctx.stroke();
  }
  if (joints?.length) drawBodyMotion(ctx, joints, x, y);
  else if (points) {
    const [a, b] = points.map(point => ({ x: x(point.groundPoint.x), y: y(point.groundPoint.y) }));
    ctx.strokeStyle = "#091510"; ctx.lineWidth = 5;
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2;
    ctx.stroke();
    if (distanceLabel) {
      const text = distanceLabel;
      ctx.font = "700 14px system-ui";
      const labelWidth = ctx.measureText(text).width + 16;
      const labelX = Math.max(0, Math.min(width - labelWidth, (a.x + b.x - labelWidth) / 2));
      const labelY = Math.max(0, Math.min(height - 26, (a.y + b.y) / 2 - 30));
      ctx.fillStyle = "#091510"; ctx.fillRect(labelX, labelY, labelWidth, 26);
      ctx.fillStyle = "#fff"; ctx.fillText(text, labelX + 8, labelY + 18);
    }
    points.forEach((point, index) => {
      ctx.strokeStyle = colours[index];
      ctx.strokeRect(x(point.x - point.width / 2), y(point.y - point.height / 2), point.width * rect.width, point.height * rect.height);
      ctx.fillStyle = colours[index];
      ctx.beginPath(); ctx.arc(x(point.groundPoint.x), y(point.groundPoint.y), 4, 0, Math.PI * 2); ctx.fill();
    });
  } else boxes.forEach((box, index) => {
    ctx.strokeStyle = colours[index];
    ctx.strokeRect(x(box.left), y(box.top), box.width * rect.width, box.height * rect.height);
  });
}
