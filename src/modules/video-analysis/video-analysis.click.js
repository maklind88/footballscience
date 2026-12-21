import { handleWorkspaceClick, handlePlaybackClick } from "./video-analysis.click-workspace.js";
import {
  handlePresentationClick, handlePresentationQueueClick, handleDrawingClick,
} from "./video-analysis.click-presentation.js";
import { handleTemplateClick, handleTagClick } from "./video-analysis.click-tags.js";
import { handleTimelineClick } from "./video-analysis.click-timeline.js";
import {
  handleLibraryPreviewClick, handleLibraryClick, handleSearchClick,
} from "./video-analysis.click-library.js";
import { ensureRuntime } from "./video-analysis.runtime.js";
import { eventElement, UNHANDLED_CLICK } from "./video-analysis.dom-events.js";

// A matched command can itself return false or undefined. Only an unmatched
// target should continue to the next handler, in the original priority order.
const clickHandlers = [
  handleWorkspaceClick,
  handlePresentationClick,
  handlePlaybackClick,
  handleTemplateClick,
  handleTagClick,
  handleTimelineClick,
  handlePresentationQueueClick,
  handleLibraryPreviewClick,
  handleDrawingClick,
  handleLibraryClick,
  handleSearchClick,
];

export function handleClick(event, context = {}) {
  const run = ensureRuntime(context);
  const target = eventElement(event);
  if (!target?.closest) return false;
  const action = { event, target, context, run };
  for (const handler of clickHandlers) {
    const result = handler(action);
    if (result !== UNHANDLED_CLICK) return result;
  }
  return false;
}
