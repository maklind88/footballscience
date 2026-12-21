export function createCanvasPitchOverlays({
  canvas, clamp, computeReachDistance, ctx, getActionOrigin, getActiveExampleOverlay,
  getMetersToPixels, getProjectedActionDuration, hasBallAction, isPlayerRenderedSelected, lerp,
  normalize, pitch, toCanvas, state,
}) {
  function drawOverlayArrow(arrow) {
    const start = toCanvas(arrow.from);
    const end = toCanvas(arrow.to);
    const direction = normalize(arrow.from, arrow.to);
    const arrowSize = 11;
    const left = {
      x: end.x - direction.x * arrowSize - direction.y * arrowSize * 0.55,
      y: end.y - direction.y * arrowSize + direction.x * arrowSize * 0.55,
    };
    const right = {
      x: end.x - direction.x * arrowSize + direction.y * arrowSize * 0.55,
      y: end.y - direction.y * arrowSize - direction.x * arrowSize * 0.55,
    };
    ctx.save();
    ctx.strokeStyle = arrow.color;
    ctx.fillStyle = arrow.color;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(start.x, start.y);
    ctx.lineTo(end.x, end.y);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(end.x, end.y);
    ctx.lineTo(left.x, left.y);
    ctx.lineTo(right.x, right.y);
    ctx.closePath();
    ctx.fill();
    if (arrow.label) {
      const labelX = (start.x + end.x) / 2;
      const labelY = (start.y + end.y) / 2 - 14;
      ctx.font = "600 12px Georgia";
      const textWidth = ctx.measureText(arrow.label).width;
      ctx.fillStyle = "rgba(17, 24, 29, 0.72)";
      ctx.fillRect(labelX - textWidth / 2 - 8, labelY - 12, textWidth + 16, 22);
      ctx.fillStyle = "rgba(255,255,255,0.96)";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(arrow.label, labelX, labelY - 1);
    }
    ctx.restore();
  }
  function drawExampleOverlay() {
    const overlay = getActiveExampleOverlay();
    if (!overlay) {
      return;
    }
    overlay.arrows.forEach(drawOverlayArrow);
    ctx.save();
    ctx.font = "700 14px Georgia";
    ctx.fillStyle = "rgba(255,255,255,0.94)";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(overlay.title, 18, 18);
    ctx.restore();
  }
  function drawPitch() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#1f7a45";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const fieldInset = 10;
    const fieldLeft = fieldInset;
    const fieldTop = fieldInset;
    const fieldWidth = canvas.width - fieldInset * 2;
    const fieldHeight = canvas.height - fieldInset * 2;
    const scaleX = fieldWidth / pitch.length;
    const scaleY = fieldHeight / pitch.width;
    const meterScale = Math.min(scaleX, scaleY);
    const centerX = fieldLeft + fieldWidth / 2;
    const centerY = fieldTop + fieldHeight / 2;
    const penaltyAreaDepth = 16.5 * scaleX;
    const penaltyAreaHeight = 40.32 * scaleY;
    const sixYardDepth = 5.5 * scaleX;
    const sixYardHeight = 18.32 * scaleY;
    const goalWidth = 7.32 * scaleY;
    const goalDepth = Math.max(12, 2.5 * scaleX);
    const penaltySpotDistance = 11 * scaleX;
    const penaltyArcRadius = 9.15 * meterScale;
    const penaltyArcAngle = Math.acos(clamp((16.5 - 11) / 9.15, -1, 1));
    const goalTop = centerY - goalWidth / 2;
    const goalBottom = centerY + goalWidth / 2;
    const leftPenaltyTop = centerY - penaltyAreaHeight / 2;
    const sixYardTop = centerY - sixYardHeight / 2;
    const rightFieldX = fieldLeft + fieldWidth;
    ctx.strokeStyle = "rgba(255,255,255,0.92)";
    ctx.lineWidth = 3;
    ctx.strokeRect(fieldLeft, fieldTop, fieldWidth, fieldHeight);
    ctx.beginPath();
    ctx.moveTo(centerX, fieldTop);
    ctx.lineTo(centerX, fieldTop + fieldHeight);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(centerX, centerY, 9.15 * meterScale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeRect(fieldLeft, leftPenaltyTop, penaltyAreaDepth, penaltyAreaHeight);
    ctx.strokeRect(rightFieldX - penaltyAreaDepth, leftPenaltyTop, penaltyAreaDepth, penaltyAreaHeight);
    ctx.strokeRect(fieldLeft, sixYardTop, sixYardDepth, sixYardHeight);
    ctx.strokeRect(rightFieldX - sixYardDepth, sixYardTop, sixYardDepth, sixYardHeight);
    const leftPenaltySpotX = fieldLeft + penaltySpotDistance;
    const rightPenaltySpotX = rightFieldX - penaltySpotDistance;
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.arc(leftPenaltySpotX, centerY, penaltyArcRadius, -penaltyArcAngle, penaltyArcAngle);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(
      rightPenaltySpotX,
      centerY,
      penaltyArcRadius,
      Math.PI - penaltyArcAngle,
      Math.PI + penaltyArcAngle
    );
    ctx.stroke();
    ctx.restore();
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.beginPath();
    ctx.arc(leftPenaltySpotX, centerY, 3.6, 0, Math.PI * 2);
    ctx.arc(rightPenaltySpotX, centerY, 3.6, 0, Math.PI * 2);
    ctx.fill();
    function drawGoal(side) {
      const direction = side === "left" ? -1 : 1;
      const frontX = side === "left" ? fieldLeft : rightFieldX;
      const backX = frontX + direction * goalDepth;
      const backTop = goalTop + goalDepth * 0.24;
      const backBottom = goalBottom - goalDepth * 0.24;
      ctx.save();
      ctx.fillStyle = "rgba(255,255,255,0.06)";
      ctx.strokeStyle = "rgba(255,255,255,0.98)";
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(frontX, goalTop);
      ctx.lineTo(backX, backTop);
      ctx.lineTo(backX, backBottom);
      ctx.lineTo(frontX, goalBottom);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(frontX, goalTop);
      ctx.lineTo(frontX, goalBottom);
      ctx.moveTo(backX, backTop);
      ctx.lineTo(backX, backBottom);
      ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.38)";
      ctx.lineWidth = 0.9;
      for (let row = 1; row <= 4; row += 1) {
        const ratio = row / 5;
        const yFront = lerp(goalTop, goalBottom, ratio);
        const yBack = lerp(backTop, backBottom, ratio);
        ctx.beginPath();
        ctx.moveTo(frontX, yFront);
        ctx.lineTo(backX, yBack);
        ctx.stroke();
      }
      for (let column = 1; column <= 4; column += 1) {
        const ratio = column / 5;
        const x = lerp(frontX, backX, ratio);
        const topY = lerp(goalTop, backTop, ratio);
        const bottomY = lerp(goalBottom, backBottom, ratio);
        ctx.beginPath();
        ctx.moveTo(x, topY);
        ctx.lineTo(x, bottomY);
        ctx.stroke();
      }
      ctx.restore();
    }
    drawGoal("left");
    drawGoal("right");
  }
  function getPlaybackStep() {
    if (!state.sequence.isPlaying || state.sequence.playbackIndex < 0) {
      return null;
    }
    return state.sequence.steps[state.sequence.playbackIndex] ?? null;
  }
  function shouldShowActionPlanningOverlay() {
    const playbackStep = getPlaybackStep();
    return !(
      state.autoPilotPlay?.active ||
  state.draftStep?.autoGenerated ||
  playbackStep?.autoGenerated
    );
  }
  function drawBallTarget() {
    if (!hasBallAction() || !shouldShowActionPlanningOverlay()) {
      return;
    }
    const target = toCanvas(state.ball.target);
    const current = toCanvas(state.ball.position);
    const isDribble = state.ball.actionType === "dribble";
    const isShot = state.ball.actionType === "shot";
    ctx.save();
    ctx.strokeStyle = isDribble
      ? "rgba(129, 184, 255, 0.7)"
      : isShot
        ? "rgba(255, 128, 128, 0.72)"
        : "rgba(255, 245, 214, 0.6)";
    ctx.lineWidth = 2;
    ctx.setLineDash(isDribble ? [12, 8] : isShot ? [4, 6] : [8, 8]);
    ctx.beginPath();
    ctx.moveTo(current.x, current.y);
    ctx.lineTo(target.x, target.y);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = "rgba(255, 191, 105, 0.9)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(target.x - 10, target.y);
    ctx.lineTo(target.x + 10, target.y);
    ctx.moveTo(target.x, target.y - 10);
    ctx.lineTo(target.x, target.y + 10);
    ctx.stroke();
    ctx.restore();
  }
  function drawReachZones() {
    if (!hasBallAction() || !shouldShowActionPlanningOverlay()) {
      return;
    }
    const currentDuration = state.ball.elapsedTravelTime;
    const projectedDuration = getProjectedActionDuration();
    const metersToPixels = getMetersToPixels();
    state.players.forEach((player) => {
      const currentReach = computeReachDistance(player, currentDuration);
      const projectedReach = computeReachDistance(player, projectedDuration);
      if (projectedReach <= 0.02) {
        return;
      }
      const point = toCanvas(getActionOrigin(player));
      const selected = isPlayerRenderedSelected(player.id);
      ctx.save();
      if (currentReach > 0.02) {
        ctx.beginPath();
        ctx.fillStyle =
  player.team === "home"
    ? selected
      ? "rgba(129, 184, 255, 0.16)"
      : "rgba(129, 184, 255, 0.08)"
    : selected
      ? "rgba(255, 155, 155, 0.16)"
      : "rgba(255, 155, 155, 0.08)";
        ctx.arc(point.x, point.y, currentReach * metersToPixels, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.strokeStyle = selected ? player.accent : "rgba(255,255,255,0.22)";
      ctx.lineWidth = selected ? 2.4 : 1.3;
      ctx.setLineDash(selected ? [8, 6] : [5, 9]);
      ctx.arc(point.x, point.y, projectedReach * metersToPixels, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    });
  }

  return {
    drawExampleOverlay, drawPitch, drawBallTarget, drawReachZones,
  };
}
