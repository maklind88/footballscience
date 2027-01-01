import { assetByType, hasVectorShape, renderAssetSvg } from "./presentation-asset-catalog.mjs";
import { renderLineupBoard } from "./presentation-lineup-board.mjs";
import { normalizeHexColor, normalizeOpacity } from "./presentation-style-values.mjs";

export function createPresentationObjectsRenderer({
  escapeHtml, getTextFieldStyle, renderEditableTextArea, renderResizeHandles,
}) {
  function renderSlideTextBoxes(model = {}, slide = {}) {
    const boxes = Array.isArray(slide.textBoxes) ? slide.textBoxes.filter(box => !box.hiddenByArchive) : [];
    if (!boxes.length) {
      return "";
    }
    return `
      <div class="presentation-text-box-layer" aria-label="Slide text boxes">
        ${boxes
          .map((box) => {
            const field = `textbox.${box.id}.text`;
            const kind = ["symbol", "image", "video", "lineup"].includes(box.kind) ? box.kind : "text";
            const mediaSrc = String(box.mediaSrc || "").trim();
            const mediaName = String(box.mediaName || box.text || (kind === "video" ? "Local video" : "Local image")).trim();
            const mediaStatus = String(box.mediaStatus || "").trim();
            const hasMediaReference = Boolean(String(box.mediaId || box.playerId || "").trim());
            const shared = box.mediaId?.startsWith("shared-v1-");
            const missingLabel = box.playerId ? "Player photo unavailable" : shared ? "File unavailable" : `${kind === "video" ? "Video" : "Image"} file missing`;
            const isMediaLoading = hasMediaReference && !mediaSrc && mediaStatus === "loading";
            const isMediaMissing = hasMediaReference && !mediaSrc && !isMediaLoading;
            const isActive =
              model.activeTextTarget?.slideId === slide.id && model.activeTextTarget?.textBoxId === box.id;
            const fallbackStyle = {
              fontSize: box.fontSize || "36",
              textColor: box.textColor || "#f8fafc",
            };
            const isFixedObject = kind === "symbol" || kind === "image" || kind === "video";
            const objectDragAttributes =
              isFixedObject
                ? `data-presentation-drag-text-box="${escapeHtml(box.id)}" data-presentation-slide-id="${escapeHtml(slide.id)}"`
                : "";
            const textBox = kind === "lineup" ? renderLineupBoard(box, slide, model) :
              (kind === "image" || kind === "video") && mediaSrc
                ? `
                  <figure
                    class="presentation-local-media-box is-${escapeHtml(kind)}"
                    data-presentation-drag-text-box="${escapeHtml(box.id)}"
                    data-presentation-slide-id="${escapeHtml(slide.id)}"
                    aria-label="${escapeHtml(mediaName)}"
                  >
                    ${
                      kind === "video"
                        ? `<video class="presentation-local-media-object" src="${escapeHtml(mediaSrc)}" controls preload="metadata" playsinline title="${escapeHtml(mediaName)}"></video>`
                        : `<img draggable="false" class="presentation-local-media-object" src="${escapeHtml(mediaSrc)}" alt="${escapeHtml(mediaName)}" />`
                    }
                    ${kind === "video" ? `<figcaption>${escapeHtml(mediaName)}</figcaption>` : ""}
                  </figure>
                `
                : (kind === "image" || kind === "video") && hasMediaReference
                  ? `
                    <figure
                      class="presentation-local-media-box is-${escapeHtml(kind)} ${isMediaMissing ? "is-missing" : "is-loading"}"
                      data-presentation-drag-text-box="${escapeHtml(box.id)}"
                      data-presentation-slide-id="${escapeHtml(slide.id)}"
                      aria-label="${escapeHtml(isMediaMissing ? missingLabel : `Loading ${kind}`)}"
                    >
                      <span class="presentation-local-media-missing">
                        <strong>${escapeHtml(isMediaMissing ? missingLabel : `Loading ${kind}`)}</strong>
                        ${isMediaMissing && !model.presenting ? `<small>${box.playerId ? "Update the photo in the player profile." : shared ? "Reopen the meeting to retry." : "Choose the file again to reconnect it."}</small>` : ""}
                      </span>
                      ${
                        isMediaMissing && !model.presenting && !box.playerId
                          ? `<button
                              type="button"
                              class="presentation-local-media-relink"
                              data-presentation-relink-media
                              data-presentation-media-kind="${escapeHtml(kind)}"
                              data-presentation-slide-id="${escapeHtml(slide.id)}"
                              data-presentation-text-box-id="${escapeHtml(box.id)}"
                            >Relink</button>`
                          : ""
                      }
                    </figure>
                  `
                : renderEditableTextArea(
                    model,
                    slide,
                    field,
                    box.text ?? "Text box",
                    `class="presentation-free-text-box" data-presentation-text-box-id="${escapeHtml(box.id)}" ${objectDragAttributes}`,
                    {
                      label: "Text box",
                      keepEmpty: !model.presenting,
                      objectFrame: false,
                      style: fallbackStyle,
                      // A deliberate size on a free text box must not be capped by
                      // its automatic container-fit size. Auto retains that fitting.
                      extraStyle: kind === "text" && getTextFieldStyle(slide, field).fontSize
                        ? "--presentation-editable-fit-size: var(--presentation-editable-font-size)" : "",
                    }
                  );
            return `
              <div
                class="presentation-free-text-box-shell is-${escapeHtml(kind)}${box.playerId ? " is-player-portrait" : ""}${kind === "image" && mediaSrc ? " has-image" : ""}${isActive ? " is-selected" : ""}"
                data-presentation-motion-field="${escapeHtml(field)}"
                data-presentation-text-box-shell
                data-presentation-text-box-id="${escapeHtml(box.id)}"
                data-presentation-text-box-kind="${escapeHtml(kind)}"
                data-presentation-slide-id="${escapeHtml(slide.id)}"
                tabindex="${model.presenting ? "-1" : "0"}"
                aria-label="${escapeHtml(kind === "lineup" ? "Lineup object" : kind === "symbol" ? "Symbol object" : kind === "image" ? "Image placeholder object" : kind === "video" ? "Video placeholder object" : "Text box object")}"
                style="left: ${escapeHtml(box.x)}%; top: ${escapeHtml(box.y)}%; width: ${escapeHtml(box.width)}%; height: ${escapeHtml(box.height || (kind === "symbol" ? 14 : kind === "image" || kind === "video" ? 24 : 12))}%;"
              >
                ${textBox}
                <span
                  class="presentation-text-box-edge-handle is-top"
                  data-presentation-drag-text-box="${escapeHtml(box.id)}"
                  data-presentation-slide-id="${escapeHtml(slide.id)}"
                  aria-hidden="true"
                ></span>
                <span
                  class="presentation-text-box-edge-handle is-right"
                  data-presentation-drag-text-box="${escapeHtml(box.id)}"
                  data-presentation-slide-id="${escapeHtml(slide.id)}"
                  aria-hidden="true"
                ></span>
                <span
                  class="presentation-text-box-edge-handle is-bottom"
                  data-presentation-drag-text-box="${escapeHtml(box.id)}"
                  data-presentation-slide-id="${escapeHtml(slide.id)}"
                  aria-hidden="true"
                ></span>
                <span
                  class="presentation-text-box-edge-handle is-left"
                  data-presentation-drag-text-box="${escapeHtml(box.id)}"
                  data-presentation-slide-id="${escapeHtml(slide.id)}"
                  aria-hidden="true"
                ></span>
                ${renderResizeHandles("text-box", box.id, slide.id)}
              </div>
            `;
          })
          .join("")}
      </div>
    `;
  }

  function renderSlideShapes(model = {}, slide = {}) {
    const shapes = Array.isArray(slide.shapes) ? slide.shapes : [];
    if (!shapes.length) {
      return "";
    }
    return `
      <div class="presentation-shape-layer" aria-label="Slide shapes">
        ${shapes
          .map((shape) => {
            const type = String(shape.type || "rect").trim();
            const opacity = Number((normalizeOpacity(shape.opacity, 90) / 100).toFixed(2));
            const border = type === "rect" && Number.isFinite(shape.strokeWidth)
              ? `border-width: calc(100cqw * ${Math.max(0, Math.min(12, shape.strokeWidth))} / 1280);` : "";
            const isActive =
              model.activeShapeTarget?.slideId === slide.id && model.activeShapeTarget?.shapeId === shape.id;
            return `
              <button
                type="button"
                class="presentation-slide-shape is-${escapeHtml(type)}${hasVectorShape(type) ? " is-vector" : ""}${isActive ? " is-selected" : ""}"
                data-presentation-shape
                data-presentation-motion-field="shape.${escapeHtml(shape.id)}"
                data-presentation-shape-id="${escapeHtml(shape.id)}"
                data-presentation-slide-id="${escapeHtml(slide.id)}"
                style="left: ${escapeHtml(shape.x)}%; top: ${escapeHtml(shape.y)}%; width: ${escapeHtml(shape.width)}%; height: ${escapeHtml(shape.height)}%; --presentation-shape-fill: ${escapeHtml(normalizeHexColor(shape.fillColor, "#38bdf8"))}; --presentation-shape-stroke: ${escapeHtml(normalizeHexColor(shape.strokeColor, "#f8fafc"))}; --presentation-shape-opacity: ${escapeHtml(opacity)}; ${border}"
                aria-label="${escapeHtml(`Move and resize ${hasVectorShape(type) ? assetByType.get(type)?.label : type} shape`)}"
                title="Move or resize shape"
              >
                ${hasVectorShape(type) ? renderAssetSvg(type) : ""}
                ${renderResizeHandles("shape", shape.id, slide.id)}
              </button>
            `;
          })
          .join("")}
      </div>
    `;
  }

  return { renderSlideShapes, renderSlideTextBoxes };
}
