export function canvasJpeg(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Unable to encode photo")), "image/jpeg", .88);
  });
}

export function jpegFrom(source, width, height) {
  if (!width || !height) throw new Error("Could not read the photo.");
  const scale = Math.min(1, 1600 / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d", { alpha: false }).drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvasJpeg(canvas);
}

// Both the regular camera and Blink edit the photo locally, separate from the chat draft.
export function bindPhotoCaption(session) {
  const { edit, caption } = session;
  edit.addEventListener("click", () => {
    caption.hidden = !caption.hidden;
    session.dialog.classList.toggle("is-captioning", !caption.hidden || !!caption.value.trim());
    edit.setAttribute("aria-expanded", String(!caption.hidden));
    if (!caption.hidden) caption.focus({ preventScroll: true });
  });
  caption.addEventListener("input", () => {
    session.captionFile = null;
    paintPhotoCaption(session);
  });
  caption.addEventListener("keydown", event => {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    edit.click();
    edit.focus({ preventScroll: true });
  });
}

export function clearPhotoCaption(session) {
  session.dialog.classList.remove("is-captioning");
  session.captionFile = null;
  session.captionBox = null;
  session.caption.value = "";
  session.caption.hidden = true;
  session.edit.setAttribute("aria-expanded", "false");
  session.preview.querySelector("canvas")?.remove();
}

// Layout and movement use source pixels so resizing the dialog never moves the text in the JPEG.
function measureCaption(layer, text, previous) {
  const { width, height } = layer;
  const ctx = layer.getContext("2d");
  const size = Math.min(width / 21, height / 12);
  ctx.font = "600 " + size + "px system-ui, sans-serif";
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const i = lines.length - 1;
    const next = (lines[i] + " " + word).trim();
    if (lines[i] && ctx.measureText(next).width > width * .9) lines.push(word);
    else lines[i] = next;
  }
  const lineHeight = size * 1.22;
  const textWidth = Math.min(width * .9, Math.max(...lines.map(line => ctx.measureText(line).width)));
  return {
    lines, size, lineHeight,
    width: textWidth + size, height: lines.length * lineHeight + size * .48,
    x: previous?.x ?? width / 2, y: previous?.y ?? height * .61,
  };
}

function drawCaption(session, layer, x, y) {
  const box = session.captionBox;
  const { size, lineHeight, lines, width, height } = box;
  const inset = size * .24;
  const clamp = (value, length, half) => Math.min(length - half - inset, Math.max(half + inset, value));
  box.x = clamp(x, layer.width, width / 2);
  box.y = clamp(y, layer.height, height / 2);
  session.captionFile = null;
  const ctx = layer.getContext("2d");
  ctx.drawImage(session.preview.querySelector("img"), 0, 0);
  ctx.fillStyle = "rgba(0,0,0,.62)";
  ctx.beginPath();
  ctx.roundRect(box.x - width / 2, box.y - height / 2, width, height, size * .35);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => ctx.fillText(line, box.x, box.y + (i - (lines.length - 1) / 2) * lineHeight, layer.width * .9));
}

function photoPoint(layer, event) {
  // object-fit: contain can leave empty space on either axis, particularly for portrait Blinks.
  const rect = layer.getBoundingClientRect();
  const scale = Math.min(rect.width / layer.width, rect.height / layer.height);
  return {
    x: layer.width / 2 + (event.clientX - rect.left - rect.width / 2) / scale,
    y: layer.height / 2 + (event.clientY - rect.top - rect.height / 2) / scale,
  };
}

function bindCaptionMove(session, layer) {
  let drag;
  const editable = () => layer.isConnected && !session.caption.disabled && session.captionBox;
  const hit = ({ x, y }, box) => Math.abs(x - box.x) <= box.width / 2 && Math.abs(y - box.y) <= box.height / 2;
  layer.tabIndex = 0;
  layer.setAttribute("aria-description", "Drag the text or use the arrow keys to move it.");
  layer.addEventListener("pointerdown", event => {
    const box = editable();
    if (!box || drag || !event.isPrimary || event.button !== 0) return;
    const point = photoPoint(layer, event);
    if (!hit(point, box)) return;
    if (!session.caption.hidden) event.preventDefault();
    layer.setPointerCapture(event.pointerId);
    drag = { id: event.pointerId, dx: point.x - box.x, dy: point.y - box.y };
    layer.style.cursor = "grabbing";
  });
  layer.addEventListener("pointermove", event => {
    const box = editable();
    if (!box) return;
    const point = photoPoint(layer, event);
    if (!drag) layer.style.cursor = hit(point, box) ? "grab" : "";
    else if (drag.id === event.pointerId) drawCaption(session, layer, point.x - drag.dx, point.y - drag.dy);
  });
  function endDrag(event) {
    if (drag?.id !== event.pointerId) return;
    drag = null;
    layer.style.cursor = "";
  }
  layer.addEventListener("pointerup", endDrag);
  layer.addEventListener("pointercancel", endDrag);
  layer.addEventListener("lostpointercapture", endDrag);
  layer.addEventListener("keydown", event => {
    const box = editable();
    const step = event.shiftKey ? 10 : 1;
    const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
    const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
    if (!box || drag || !(dx || dy)) return;
    event.preventDefault();
    event.stopPropagation();
    drawCaption(session, layer, box.x + dx, box.y + dy);
  });
}

export function paintPhotoCaption(session) {
  const { preview, caption } = session;
  const image = preview.querySelector("img");
  if (!image?.naturalWidth) return;
  const text = caption.value.trim();
  let layer = preview.querySelector("canvas");
  if (!text) {
    layer?.remove();
    image.hidden = false;
    return;
  }
  if (!layer) {
    layer = document.createElement("canvas");
    layer.width = image.naturalWidth;
    layer.height = image.naturalHeight;
    bindCaptionMove(session, layer);
    preview.append(layer);
  }
  const box = session.captionBox = measureCaption(layer, text, session.captionBox);
  drawCaption(session, layer, box.x, box.y);
  layer.setAttribute("aria-label", (image.getAttribute("aria-label") || image.alt) + ", " + text);
  image.hidden = true;
}

export async function prepareBlinkFile(session) {
  const canvas = session.preview.querySelector("canvas");
  if (!canvas) return session.file;
  // Preserve the file identity used for retry deduplication.
  if (!session.captionFile) {
    const jpeg = await canvasJpeg(canvas);
    session.captionFile = new File([jpeg], "Blink.jpg", { type: "image/jpeg" });
  }
  return session.captionFile;
}
