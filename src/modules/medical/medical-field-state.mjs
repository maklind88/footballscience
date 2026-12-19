import { createBoardStateFromBlock, normalizeIdpPlayerBoardPitchMode } from "../idp/idp-player-board-helpers.mjs";
import { createSessionPlannerVisualUploadHelpers } from "../session-planner/session-planner-visual-upload.mjs";

const inlineImage = value => typeof value === "string" &&
  /^data:image\/(?:png|jpeg|gif|webp|avif|svg\+xml);base64,[a-z\d+/]+=*$/i.test(value) ? value : "";

// Medical sync caps the whole payload at 180 KiB, including the rest of the plan.
// Leave room for the event envelope and subsequent exercise edits.
export function medicalBoardFits(plan, medicalBoard) {
  const payload = JSON.stringify({ ...plan, medicalBoard });
  return new TextEncoder().encode(payload).byteLength <= 160 * 1024;
}

export async function normalizeFieldImage(file) {
  for (const maxSide of [1280, 960, 640, 480]) {
    const upload = createSessionPlannerVisualUploadHelpers({
      maxSide, quality: .78, maxPassthroughBytes: 68000, passthroughTypes: [],
    });
    const image = inlineImage(await upload.normalizeVisualUpload(file));
    if (image && image.length <= 96 * 1024) return image;
  }
  throw new Error("The board image could not fit in the plan.");
}

// Map only a working copy. Legacy zones were outlined, not filled.
function legacyFrame(elements) {
  return {
    id: "medical-frame-1",
    label: "Frame 1",
    elements: (elements || []).filter(Boolean).map(item => ({
      ...item,
      type: item.type === "zone" ? "dashed-zone" : item.type,
      lineStyle: item.type === "zone" ? "solid" : "dashed",
      lineWidth: 1.35,
    })),
  };
}

export function medicalFieldDetail(plan, playerName) {
  const board = plan.medicalBoard || {};
  const saved = board.fieldDrawing?.version === 1 ? board.fieldDrawing : null;
  const frames = saved?.tacticalFrames;
  const tacticalFrames = Array.isArray(frames) && frames.length ? frames.map(frame => ({
    id: frame?.id,
    label: frame?.label,
    elements: (Array.isArray(frame?.elements) ? frame.elements : [])
      .filter(item => typeof item?.type === "string")
      .map(item => ({ ...item, id: String(item.id || ""), label: String(item.label || ""), playerIdentity: null })),
  })) : [legacyFrame(board.elements)];
  const boardState = {
    tacticalFrames,
    tacticalActiveFrameId: saved?.tacticalActiveFrameId,
    tacticalPitchMode: normalizeIdpPlayerBoardPitchMode(saved?.tacticalPitchMode || board.pitchMode || "full-wide"),
    visualImage: inlineImage(saved?.visualImage),
  };
  return {
    profile: { playerId: plan.playerId, playerName },
    interventions: [{ id: plan.id, title: playerName, boardState }],
  };
}

// Keep the active frame only once. No IDP record, player profile or plan metadata is serialized.
export function medicalDrawingFromBlock(block) {
  const { tacticalPitchMode, tacticalFrames, tacticalActiveFrameId, visualImage } = createBoardStateFromBlock(block);
  return { version: 1, tacticalPitchMode, tacticalFrames, tacticalActiveFrameId, visualImage: inlineImage(visualImage) };
}
