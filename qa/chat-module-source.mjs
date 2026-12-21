import { readFileSync } from "node:fs";

function readChatSources(...files) {
  return files.map(file => readFileSync(new URL(`../src/modules/chat/${file}`, import.meta.url), "utf8")).join("\n");
}

export const chatWidgetRuntimeSource = readChatSources(
  "dashboard-chat-widget-runtime.mjs",
  "chat-widget-drafts.mjs",
  "chat-widget-toast.mjs",
  "chat-widget-scroll.mjs",
  "chat-widget-regions.mjs",
  "chat-widget-view.mjs",
);

export const chatWidgetRendererSource = readChatSources(
  "chat-widget-renderer.mjs",
  "chat-thread-renderer.mjs",
  "chat-conversation-view.mjs",
  "chat-message-renderer.mjs",
  "chat-dialog-renderer.mjs",
  "chat-message-format.mjs",
);

export const chatApiRuntimeSource = readChatSources(
  "dashboard-chat-api-runtime.mjs",
  "chat-api-history.mjs",
  "chat-api-view-state.mjs",
  "chat-api-payload.mjs",
  "chat-api-realtime.mjs",
);
