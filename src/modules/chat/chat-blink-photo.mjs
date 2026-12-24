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
  session.captionFile = null;
  session.caption.value = "";
  session.caption.hidden = true;
  session.edit.setAttribute("aria-expanded", "false");
  session.preview.querySelector("canvas")?.remove();
}

export function paintPhotoCaption({ preview, caption }) {
  const image = preview.querySelector("img");
  if (!image?.naturalWidth) return;
  const text = caption.value.trim();
  const layer = preview.querySelector("canvas") || document.createElement("canvas");
  if (!text) {
    layer.remove();
    image.hidden = false;
    return;
  }
  const width = layer.width = image.naturalWidth;
  const height = layer.height = image.naturalHeight;
  const ctx = layer.getContext("2d");
  ctx.drawImage(image, 0, 0);
  const size = Math.min(width / 19, height / 11);
  const y = height * .61;
  ctx.font = "600 " + size + "px system-ui, sans-serif";
  const lines = [""];
  for (const word of text.split(/\s+/)) {
    const i = lines.length - 1;
    const next = (lines[i] + " " + word).trim();
    if (lines[i] && ctx.measureText(next).width > width * .9) lines.push(word);
    else lines[i] = next;
  }
  const lineHeight = size * 1.22;
  ctx.fillStyle = "rgba(0,0,0,.58)";
  ctx.fillRect(0, y - (lines.length * lineHeight + size * .65) / 2, width, lines.length * lineHeight + size * .65);
  ctx.fillStyle = "#fff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => ctx.fillText(line, width / 2, y + (i - (lines.length - 1) / 2) * lineHeight, width * .92));
  layer.setAttribute("aria-label", (image.getAttribute("aria-label") || image.alt) + ", " + text);
  image.hidden = true;
  if (!layer.isConnected) preview.append(layer);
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
