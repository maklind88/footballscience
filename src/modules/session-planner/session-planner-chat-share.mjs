// Sessions owns the rendered frame. Chat owns the recipient, draft and explicit send.
const activeConversation = ".dashboard-chat-widget.is-open.is-chat-compact.is-mobile-conversation [data-dashboard-chat-list]";
const controls = [
  ".session-tacticalboard-status-strip", ".session-tactical-measurement:not(.is-distance)", ".session-tactical-hit-target",
  ".session-tactical-pending", ".session-tactical-selection-box", ".session-tactical-number-picker",
  ".session-tactical-freehand-preview", ".is-preview", "[hidden]",
].join(",");
const layout = `display position top left width height box-sizing margin padding border-top border-right
  border-bottom border-left border-radius background-color background-image background-size background-position
  overflow object-fit object-position align-items justify-content justify-items text-align white-space
  color font-family font-size font-style font-weight line-height letter-spacing
  opacity z-index transform transform-origin rotate translate scale clip-path`.split(/\s+/);
const svgPaint = "fill fill-opacity stroke stroke-opacity stroke-width stroke-dasharray stroke-linecap stroke-linejoin vector-effect".split(" ");
const geometry = "id viewBox preserveAspectRatio markerWidth markerHeight markerUnits refX refY orient d x y x1 x2 y1 y2 r cx cy rx ry width height".split(" ");

function copyPaint(style, target, properties) {
  for (const key of properties) {
    const value = style.getPropertyValue(key);
    if (value && !/url\(/i.test(value)) target.style.setProperty(key, value);
  }
}

// Encode only pixels already available to the page. No remote resources or image URLs leave Sessions.
function inlineImage(source) {
  const canvas = source.ownerDocument.createElement("canvas");
  const width = source.naturalWidth ?? 240;
  const height = source.naturalHeight ?? 144;
  if (!width || !height) throw new Error("Board image unavailable");
  const scale = Math.min(1, (source.classList.contains("session-tactical-player-photo") ? 180 : 1440) / Math.max(width, height));
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext("2d").drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/png");
}

function copyPitchDecoration(source, target, pseudo) {
  const style = source.ownerDocument.defaultView.getComputedStyle(source, pseudo);
  if (style.content !== '""' || style.display === "none") return;
  const decoration = target.ownerDocument.createElement("span");
  copyPaint(style, decoration, layout);
  target.append(decoration);
}

function copyFrameLayer(source, targetDocument) {
  if (source.nodeType === 3) return targetDocument.createTextNode(source.data);
  if (source.nodeType !== 1 || source.matches(controls)) return null;
  const name = source.localName;
  if (!/^(div|span|img|svg|g|defs|marker|image|path|line|circle|ellipse|rect)$/.test(name)) return null;
  const style = source.ownerDocument.defaultView.getComputedStyle(source);
  if (style.display === "none" || style.visibility === "hidden") return null;
  const target = targetDocument.createElementNS(source.namespaceURI, name);
  const svg = source.namespaceURI === "http://www.w3.org/2000/svg";
  if (svg) {
    for (const key of geometry) {
      if (source.hasAttribute(key)) target.setAttribute(key, source.getAttribute(key));
    }
    const marker = source.getAttribute("marker-end");
    if (/^url\(#[\w-]+\)$/.test(marker)) target.setAttribute("marker-end", marker);
    copyPaint(style, target, svgPaint);
  }
  if (!svg || name === "svg" || name === "image") copyPaint(style, target, layout);
  // Keep goal shading, omit editor shadows that WebKit offsets in a scaled foreignObject.
  if (name === "image" && !/url\(/i.test(style.filter)) target.style.filter = style.filter.split("drop-shadow(")[0].trim();
  if (name === "img" || name === "image") target.setAttribute(svg ? "href" : "src", inlineImage(source));
  if (!svg) copyPitchDecoration(source, target, "::before");
  for (const child of source.childNodes) {
    const layer = copyFrameLayer(child, targetDocument);
    if (layer) target.append(layer);
  }
  if (!svg) copyPitchDecoration(source, target, "::after");
  return target;
}

// WebKit may paint context-stroke black when an SVG is decoded as an image.
// Resolve the board's shared arrowhead once per stroke colour in the detached copy.
function colourArrowheads(frame) {
  const template = frame.querySelector("marker[id]");
  if (!template) return;
  const markers = new Map();
  for (const arrow of frame.querySelectorAll("[marker-end]")) {
    const colour = arrow.style.stroke;
    if (!colour || arrow.getAttribute("marker-end") !== `url(#${template.id})`) continue;
    if (!markers.has(colour)) {
      const marker = template.cloneNode(true);
      marker.id = `arrow-${markers.size}`;
      for (const path of marker.querySelectorAll("path")) {
        path.style.fill = path.style.stroke = colour;
      }
      template.after(marker);
      markers.set(colour, marker.id);
    }
    arrow.setAttribute("marker-end", `url(#${markers.get(colour)})`);
  }
}

async function captureFrame(board) {
  const doc = board.ownerDocument;
  const { width, height } = board.getBoundingClientRect();
  if (!width || !height) throw new Error("Board hidden");
  const frame = copyFrameLayer(board, doc.implementation.createHTMLDocument(""));
  colourArrowheads(frame);
  // The editor centers the board with margins. The image starts at the pitch itself.
  frame.style.margin = "0";
  const markup = new XMLSerializer().serializeToString(frame);
  const canvas = doc.createElement("canvas");
  const scale = 1440 / Math.max(width, height);
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width)}" height="${Math.ceil(height)}"><foreignObject width="100%" height="100%">${markup}</foreignObject></svg>`;
  const image = new Image();
  image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await image.decode();
  const context = canvas.getContext("2d");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  if (!context.getImageData(canvas.width >> 1, canvas.height >> 1, 1, 1).data[3]) throw new Error("Blank frame");
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
  if (!blob?.size) throw new Error("Empty snapshot");
  return new File([blob], "Tactical-board.png", { type: blob.type });
}

export async function shareTacticalBoardFrame(button, getUserId) {
  const modal = button.closest("#sessionPlannerWorkspace [data-session-tacticalboard-overlay] .session-tacticalboard-modal");
  const doc = button.ownerDocument;
  const board = modal?.querySelector(".session-visual-board-editor:has([data-session-tactical-canvas])");
  const status = button.parentElement.querySelector('[role="status"]');
  const currentThread = () => doc.querySelector(activeConversation)?.dataset.dashboardChatActiveThread;
  const threadId = currentThread();
  const userId = getUserId();
  if (!board || !userId || button.disabled || !button.getClientRects().length) return;
  if (button.hasAttribute("data-session-open-board-chat")) {
    doc.dispatchEvent(new CustomEvent("footballscience:open-board-chat", {
      detail: { source: "session-tactical-board", userId },
    }));
    return;
  }
  if (!threadId) return;
  const title = modal.querySelector(".session-library-modal-head h2")?.textContent.trim() || "Tactical board";
  button.disabled = true;
  status.textContent = "";
  try {
    const file = await captureFrame(board);
    if (!board.isConnected || !button.getClientRects().length || threadId !== currentThread() || userId !== getUserId()) return;
    const unhandled = doc.dispatchEvent(new CustomEvent("footballscience:share-in-chat", {
      cancelable: true,
      detail: { source: "session-tactical-board", title, file, userId, threadId },
    }));
    if (unhandled) status.textContent = "Open a conversation and try again.";
  } catch {
    status.textContent = "Couldn’t capture the board. Check that all images have loaded.";
  } finally {
    button.disabled = false;
  }
}
