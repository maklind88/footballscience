export function preserveTimelineViewport(root) {
  const ancestors = [];
  for (let node = root; node; node = node.parentElement) {
    ancestors.push({ node, top: node.scrollTop, left: node.scrollLeft });
  }
  const selectors = [".video-analysis-fs-player-timeline", ".video-analysis-timeline-scroll"];
  const panes = selectors.map(selector => {
    const node = root?.querySelector(selector);
    return { selector, top: node?.scrollTop || 0, left: node?.scrollLeft || 0 };
  });
  return () => {
    // Repainting detaches the timeline and can reset scroll before the second click.
    for (const { selector, top, left } of panes) {
      const node = root?.querySelector(selector);
      if (node) { node.scrollTop = top; node.scrollLeft = left; }
    }
    for (const { node, top, left } of ancestors) { node.scrollTop = top; node.scrollLeft = left; }
  };
}
