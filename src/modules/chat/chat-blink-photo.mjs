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

const captionColors = [
  ["White", "#ffffff"], ["Black", "#000000"], ["Coral", "#ff7167"], ["Yellow", "#ffdf46"],
  ["Mint", "#64efb0"], ["Blue", "#65caff"], ["Violet", "#bb9aff"], ["Pink", "#ff89c7"],
];

// Bright text needs a dark backing. For dark custom colors use a light backing instead.
function darkText(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(value => {
    const c = parseInt(value, 16) / 255;
    return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4;
  });
  return .2126 * r + .7152 * g + .0722 * b < .18;
}

function updateCaptionTools(session) {
  const { captionTools, textSize, textColor } = session;
  const value = textSize.value + "%";
  textSize.setAttribute("aria-valuetext", value);
  captionTools.querySelector(".chat-photo-percent").textContent = value;
  for (const button of captionTools.querySelectorAll(".chat-photo-colors button")) {
    button.setAttribute("aria-pressed", String(button.value === textColor.value));
  }
  captionTools.style.setProperty("--custom-color", textColor.value);
}

function addCaptionTools(session) {
  const tools = document.createElement("fieldset");
  tools.className = "chat-photo-tools";
  tools.hidden = true;
  tools.setAttribute("aria-label", "Text style");
  tools.innerHTML = `
    <div class="chat-photo-caption-line">
      <button type="button" class="chat-photo-background" aria-label="Text background" aria-pressed="true">
        Background<span aria-hidden="true"></span>
      </button>
    </div>
    <label class="chat-photo-size">
      <span aria-hidden="true">A</span>
      <input aria-label="Text size" type="range" min="50" max="200" step="5" value="100">
      <strong aria-hidden="true">A</strong>
      <span class="chat-photo-percent" aria-hidden="true"></span>
    </label>
    <div class="chat-photo-colors" role="group" aria-label="Text color">
      ${captionColors.map(([name, hex]) => `<button type="button" value="${hex}" aria-label="${name}" title="${name}"
        style="--swatch:${hex};--check:${darkText(hex) ? "#fff" : "#0b1519"}"></button>`).join("")}
      <label class="chat-photo-custom" title="Custom color">
        <input type="color" aria-label="Custom color" value="#ffffff">
      </label>
    </div>`;
  session.caption.after(tools);
  tools.querySelector(".chat-photo-caption-line").prepend(session.caption);
  session.captionTools = tools;
  session.textBackground = tools.querySelector(".chat-photo-background");
  session.textSize = tools.querySelector("input[type=range]");
  session.textColor = tools.querySelector("input[type=color]");
  const refresh = () => {
    updateCaptionTools(session);
    paintPhotoCaption(session);
  };
  tools.addEventListener("input", event => {
    if (event.target !== session.caption) refresh();
  });
  tools.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || tools.disabled) return;
    if (event.detail) session.caption.focus({ preventScroll: true });
    if (button === session.textBackground) {
      button.setAttribute("aria-pressed", String(button.getAttribute("aria-pressed") !== "true"));
    } else {
      if (session.textColor.value === button.value) return;
      session.textColor.value = button.value;
    }
    refresh();
  });
}

// Both the regular camera and Blink edit the photo locally, separate from the chat draft.
export function bindPhotoCaption(session) {
  const { edit, caption } = session;
  addCaptionTools(session);
  edit.addEventListener("click", () => {
    session.captionTools.hidden = caption.hidden = !caption.hidden;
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
  session.captionTools.hidden = true;
  session.textBackground.setAttribute("aria-pressed", "true");
  session.textSize.value = session.textSize.defaultValue;
  session.textColor.value = session.textColor.defaultValue;
  updateCaptionTools(session);
  session.edit.setAttribute("aria-expanded", "false");
  session.preview.querySelector("canvas")?.remove();
}

// Layout and movement use source pixels so resizing the dialog never moves the text in the JPEG.
function measureCaption(layer, text, previous, scale, color) {
  const { width, height } = layer;
  const ctx = layer.getContext("2d");
  let size = Math.min(width / 21, height / 12) * scale;
  // Leave room for the rounded background and the drag inset on both sides.
  const maxWidth = Math.min(width * .9, width - 1.5 * size);
  ctx.font = "600 " + size + "px system-ui, sans-serif";
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const i = lines.length - 1;
    const next = (lines[i] + " " + word).trim();
    if (lines[i] && ctx.measureText(next).width > maxWidth) lines.push(word);
    else lines[i] = next;
  }
  size = Math.min(size, height / (lines.length * 1.22 + 1));
  ctx.font = "600 " + size + "px system-ui, sans-serif";
  const lineHeight = size * 1.22;
  const textWidth = Math.min(maxWidth, Math.max(...lines.map(line => ctx.measureText(line).width)));
  return {
    lines, size, lineHeight, maxWidth, color,
    backing: darkText(color) ? "rgba(255,255,255,.9)" : "rgba(0,0,0,.72)",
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
  // Only toggle the paint. Preserve the position, wrapping and drag target in both modes.
  if (session.textBackground.getAttribute("aria-pressed") === "true") {
    ctx.fillStyle = box.backing;
    ctx.beginPath();
    ctx.roundRect(box.x - width / 2, box.y - height / 2, width, height, size * .35);
    ctx.fill();
  }
  ctx.fillStyle = box.color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => ctx.fillText(line, box.x, box.y + (i - (lines.length - 1) / 2) * lineHeight, box.maxWidth));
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
  const box = session.captionBox = measureCaption(layer, text, session.captionBox,
    session.textSize.valueAsNumber / 100, session.textColor.value);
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
