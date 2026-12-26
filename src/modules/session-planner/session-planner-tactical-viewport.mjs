function editorViewport(workspace) {
  const wrap = workspace.querySelector("[data-session-tacticalboard-overlay] [data-session-tactical-canvas-wrap]");
  const layout = wrap?.closest(".session-tacticalboard-layout");
  const board = wrap?.querySelector(".session-visual-board-editor");
  if (!board || !layout) return null;
  return { wrap, layout, board, mode: layout.querySelector("[data-session-tactical-pitch-mode]")?.value };
}

// Measure the rendered markers and SVG paths, including rotated goals and curves.
function drawingBounds(board) {
  if (board.classList.contains("session-training-view")) return board.getBoundingClientRect();
  let items = board.querySelectorAll('[data-session-tactical-element-id][role="button"]');
  // Older templates and uploaded diagrams have no editable objects.
  if (!items.length) items = board.querySelectorAll(".session-player-marker, .session-mini-goal, .session-visual-image");
  if (!items.length) return null;
  let top = Infinity;
  let bottom = -Infinity;
  for (const item of items) {
    const rect = item.getBoundingClientRect();
    top = Math.min(top, rect.top);
    bottom = Math.max(bottom, rect.bottom);
  }
  return { top, bottom, height: bottom - top };
}

export function focusTacticalDrawing(workspace) {
  const editor = editorViewport(workspace);
  if (!editor) return;
  const { wrap, layout, board } = editor;
  wrap.style.removeProperty("--drawing-width");
  // On narrow screens the entire layout scrolls, including the tools above the pitch.
  const port = getComputedStyle(layout).overflowY === "auto" ? layout : wrap;
  let bounds = drawingBounds(board);
  if (!bounds || !port.clientHeight) return;
  const available = port.clientHeight - 32;
  if (bounds.height > available && available > 0 && !board.classList.contains("session-training-view")) {
    const width = board.clientWidth * available / bounds.height;
    wrap.style.setProperty("--drawing-width", `${width}px`);
    bounds = drawingBounds(board);
  }
  const view = port.getBoundingClientRect();
  port.scrollTop += (bounds.top + bounds.bottom - view.top - view.bottom) / 2;
}

// Frame and workspace refreshes must keep a manually scrolled pitch under the pointer.
export function prepareTacticalViewport(workspace) {
  const previous = editorViewport(workspace);
  const scroll = previous && [previous.wrap, previous.layout].map(node => [node.scrollLeft, node.scrollTop]);
  return () => {
    const next = editorViewport(workspace);
    if (!next) return;
    if (!previous || previous.wrap.dataset.sessionPitchBlock !== next.wrap.dataset.sessionPitchBlock ||
        previous.mode !== next.mode) {
      focusTacticalDrawing(workspace);
      return;
    }
    next.wrap.style.setProperty("--drawing-width", previous.wrap.style.getPropertyValue("--drawing-width"));
    [next.wrap, next.layout].forEach((node, i) => {
      [node.scrollLeft, node.scrollTop] = scroll[i];
    });
  };
}
