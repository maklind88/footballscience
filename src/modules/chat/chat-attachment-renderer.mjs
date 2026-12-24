import { getAttachmentStorageRef } from "./chat-attachment-storage.mjs";

function getAttachmentName(attachment = {}, fallback = "") {
  return String(
    attachment.metadata?.fileName ||
      attachment.metadata?.filename ||
      attachment.fileName ||
      attachment.file_name ||
      attachment.name ||
      fallback
  ).trim();
}

export function getDashboardChatMessageDisplayText(message = {}) {
  const text = String(message.text || "");
  const attachments = Array.isArray(message.attachments) ? message.attachments : [];
  const isAttachmentPlaceholder = attachments.some((attachment) => {
    const name = getAttachmentName(attachment);
    return name && text === `Attachment: ${name}`;
  });
  return isAttachmentPlaceholder ? "" : text;
}

function getAttachmentMimeType(attachment = {}) {
  return String(attachment.mimeType || attachment.mime_type || attachment.metadata?.mimeType || "").toLowerCase();
}

function getAttachmentKind(attachment = {}) {
  const mimeType = getAttachmentMimeType(attachment);
  const name = getAttachmentName(attachment).toLowerCase();
  if (mimeType.startsWith("audio/")) return { key: "audio", label: "Voice message" };
  if (mimeType.startsWith("video/") || /\.(mp4|mov|m4v|webm)$/.test(name)) return { key: "video", label: "Clip" };
  if (mimeType.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg)$/.test(name)) return { key: "image", label: "Image" };
  if (mimeType.includes("pdf") || /\.pdf$/.test(name)) return { key: "pdf", label: "PDF" };
  if (mimeType.includes("spreadsheet") || /\.(csv|xlsx?)$/.test(name)) return { key: "sheet", label: "Sheet" };
  if (mimeType.includes("document") || /\.(docx?|pptx?)$/.test(name)) return { key: "doc", label: "Doc" };
  return { key: "file", label: "File" };
}

function renderAttachmentPreviewAttributes({ key, url, name, mimeType }, escapeHtml) {
  return `data-dashboard-chat-attachment-preview data-dashboard-chat-attachment-key="${escapeHtml(key)}" data-dashboard-chat-attachment-url="${escapeHtml(url)}" data-dashboard-chat-attachment-name="${escapeHtml(name)}" data-dashboard-chat-attachment-mime="${escapeHtml(mimeType)}" ${url ? "" : "disabled"}`;
}

export function createDashboardChatAttachmentRenderer({ escapeHtml, getSupabaseClient }) {
  const signedUrlCache = new Map();
  const cacheKey = (attachment = {}) => {
    const storageRef = getAttachmentStorageRef(attachment);
    return storageRef ? `${storageRef.bucket}:${storageRef.path}` : "";
  };
  const selectorValue = (value) => (globalThis.CSS?.escape ? globalThis.CSS.escape(value) : String(value).replace(/["\\]/g, "\\$&"));
  const getSignedUrl = (attachment = {}) => {
    const cached = signedUrlCache.get(cacheKey(attachment));
    return cached?.url && Date.now() <= Number(cached.expiresAt || 0) ? cached.url : "";
  };
  const getAttachmentPreviewTarget = (attachment) => ({ key: cacheKey(attachment), url: getSignedUrl(attachment) });
  const updateAttachmentTargets = (attachment = {}) => {
    if (typeof document === "undefined") return;
    const key = cacheKey(attachment);
    const signedUrl = getSignedUrl(attachment);
    if (!key || !signedUrl) return;
    document.querySelectorAll(`[data-dashboard-chat-attachment-key="${selectorValue(key)}"]`).forEach((node) => {
      node.disabled = false;
      node.classList.remove("is-loading");
      node.dataset.dashboardChatAttachmentUrl = signedUrl;
      const size = Number(attachment.byte_size || attachment.byteSize || 0);
      const statusNode = node.querySelector("[data-dashboard-chat-attachment-status]");
      if (statusNode) statusNode.textContent = size ? `${Math.ceil(size / 1024)} KB` : "Ready";
      const actionNode = node.querySelector(".dashboard-chat-evidence-action");
      if (actionNode) actionNode.textContent = "Open";
    });
  };
  const queueAttachmentTargetUpdate = (attachment = {}) => {
    const run = () => updateAttachmentTargets(attachment);
    if (typeof queueMicrotask === "function") {
      queueMicrotask(run);
      return;
    }
    setTimeout(run, 0);
  };
  const queueSignedUrls = (messages = []) => {
    const supabase = getSupabaseClient?.();
    if (!supabase?.storage?.from) return;
    messages
      .flatMap((message) => (Array.isArray(message.attachments) ? message.attachments : []))
      .filter((attachment) => String(attachment.status || "ready").toLowerCase() === "ready")
      .forEach((attachment) => {
        const storageRef = getAttachmentStorageRef(attachment);
        const key = cacheKey(attachment);
        const cached = key ? signedUrlCache.get(key) : null;
        if (!storageRef || !key || cached?.pending || (cached?.url && Date.now() < Number(cached.expiresAt || 0))) return;
        signedUrlCache.set(key, { pending: true, expiresAt: Date.now() + 30000 });
        supabase.storage.from(storageRef.bucket).createSignedUrl(storageRef.path, 600).then(({ data, error }) => {
          signedUrlCache.set(key, error
            ? { pending: false, error: error.message, expiresAt: Date.now() + 30000 }
            : { pending: false, url: data?.signedUrl || data?.signedURL || "", expiresAt: Date.now() + 9 * 60 * 1000 });
          if (!error) updateAttachmentTargets(attachment);
        }).catch((error) => signedUrlCache.set(key, { pending: false, error: error?.message || "Signing failed.", expiresAt: Date.now() + 30000 }));
      });
  };
  const renderMessageAttachments = (message = {}) => {
    const attachments = Array.isArray(message.attachments) ? message.attachments : [];
    if (!attachments.length) return "";
    return `<div class="dashboard-chat-attachments" aria-label="Message attachments">${attachments.map((attachment) => {
      const name = getAttachmentName(attachment) || "Attachment";
      const mimeType = getAttachmentMimeType(attachment);
      const kind = getAttachmentKind(attachment);
      const { key, url: signedUrl } = getAttachmentPreviewTarget(attachment);
      if (signedUrl) queueAttachmentTargetUpdate(attachment);
      const previewAttributes = renderAttachmentPreviewAttributes({ key, url: signedUrl, name, mimeType }, escapeHtml);
      const loadingClass = signedUrl ? "" : " is-loading";
      if (kind.key === "audio") {
        return `<button type="button" class="dashboard-chat-voice-attachment${loadingClass}" aria-label="Play voice message" title="${escapeHtml(name)}" ${previewAttributes}>
          <svg width="16" height="16" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
            <path d="M7 4.6a.8.8 0 0 0-1.2.7v9.4a.8.8 0 0 0 1.2.7l7.3-4.7a.8.8 0 0 0 0-1.4z" />
          </svg>
          <span>${kind.label}</span>
        </button>`;
      }
      if (kind.key !== "image" && kind.key !== "video") {
        return `<button type="button" class="dashboard-chat-document-button is-${escapeHtml(kind.key)}${loadingClass}" aria-label="${escapeHtml(`Preview ${name}`)}" ${previewAttributes}>
          <span class="dashboard-chat-document-icon" aria-hidden="true">${escapeHtml(kind.label)}</span>
          <span class="dashboard-chat-attachment-filename" aria-hidden="true">${escapeHtml(name)}</span>
        </button>`;
      }

      const size = Number(attachment.byte_size || attachment.byteSize || 0);
      const sizeLabel = size ? `${Math.ceil(size / 1024)} KB` : "Pending";
      const statusLabel = signedUrl ? sizeLabel : `${sizeLabel} · preparing`;
      const content = `
        <span class="dashboard-chat-evidence-icon is-${escapeHtml(kind.key)}" aria-hidden="true">${escapeHtml(kind.label)}</span>
        <span class="dashboard-chat-evidence-copy">
          <strong>${escapeHtml(name)}</strong>
          <small><span>${escapeHtml(kind.label)} evidence</span><span data-dashboard-chat-attachment-status>${escapeHtml(statusLabel)}</span></small>
        </span>
        <span class="dashboard-chat-evidence-action">${signedUrl ? "Open" : "Preparing"}</span>
      `;
      return `<button type="button" class="dashboard-chat-attachment-pill dashboard-chat-evidence-card is-${escapeHtml(kind.key)}${loadingClass}" ${previewAttributes}>${content}</button>`;
    }).join("")}</div>`;
  };
  return { getAttachmentPreviewTarget, queueSignedUrls, renderMessageAttachments };
}

const attachmentMenuIconPaths = {
  document: '<path d="M13.5 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8.5L13.5 3Z"/><path d="M13.5 3v5.5H19M8.5 13h7M8.5 16.5h7"/>',
  image: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.5" cy="9" r="1.5"/><path d="m3.5 16.5 4.2-3.8a1 1 0 0 1 1.4.1l2.2 2.2 4.1-4a1 1 0 0 1 1.4 0l4.2 4.2"/>',
  camera: '<path d="M4.5 7H7l1.2-2a1 1 0 0 1 .9-.5h5.8a1 1 0 0 1 .9.5L17 7h2.5A1.5 1.5 0 0 1 21 8.5V18a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V8.5A1.5 1.5 0 0 1 4.5 7Z"/><circle cx="12" cy="13.25" r="3.2"/>',
  voice: '<rect x="9" y="2.5" width="6" height="12" rx="3"/><path d="M5.5 11.5v.5a6.5 6.5 0 0 0 13 0v-.5M12 18.5v3"/>',
  blink: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3.25"/>',
};

function renderAttachmentMenuIcon(kind) {
  return `<svg class="dashboard-chat-attachment-menu-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${attachmentMenuIconPaths[kind]}</svg>`;
}

const attachmentMenuMarkup = `<details class="dashboard-chat-attachment-menu dashboard-chat-more-menu dashboard-chat-compose-more">
              <summary class="dashboard-chat-attachment-button" aria-label="Add attachment" title="Add attachment">
                <span aria-hidden="true">+</span>
              </summary>
              <div class="dashboard-chat-more-menu-panel dashboard-chat-compose-more-panel" role="group" aria-label="Add attachment">
                <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-attachment-trigger="image">
                  ${renderAttachmentMenuIcon("image")}<span>Upload image</span>
                </button>
                <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-take-photo>
                  ${renderAttachmentMenuIcon("camera")}<span>Take photo</span>
                </button>
                <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-attachment-trigger="document">
                  ${renderAttachmentMenuIcon("document")}<span>Attach document</span>
                </button>
                <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-voice-option>
                  ${renderAttachmentMenuIcon("voice")}<span>Voice message</span>
                </button>
                <button type="button" class="dashboard-chat-more-action" data-dashboard-chat-blink aria-label="Blink" aria-describedby="dashboardChatBlinkDescription">
                  ${renderAttachmentMenuIcon("blink")}<span>Blink<small id="dashboardChatBlinkDescription">View once</small></span>
                </button>
              </div>
            </details>
            <input type="file" data-dashboard-chat-attachment-input hidden />`;

function getAttachmentDraftMimeType(attachment = {}) {
  return String(attachment.metadata?.mimeType || attachment.mimeType || attachment.mime_type || "").toLowerCase();
}

function formatFileSize(value) {
  const bytes = Number(value || 0);
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${Math.round(bytes / 1024)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function getAttachmentDraftIcon(attachment, mimeType = getAttachmentDraftMimeType(attachment)) {
  const fileName = String(attachment.metadata?.fileName || attachment.file_name || "").toLowerCase();
  if (mimeType.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg)$/.test(fileName)) return "IMG";
  if (mimeType.includes("pdf") || fileName.endsWith(".pdf")) return "PDF";
  if (mimeType.includes("spreadsheet") || /\.(xlsx?|csv)$/.test(fileName)) return "XLS";
  if (mimeType.includes("word") || /\.(docx?|rtf)$/.test(fileName)) return "DOC";
  if (mimeType.startsWith("audio/")) return "AUDIO";
  if (mimeType.startsWith("video/")) return "VID";
  return "FILE";
}

export function createDashboardChatAttachmentViews({ teamThreadId, escapeHtml, getAttachmentPreviewTarget }) {
  function renderAttachmentDraft(draft) {
    if (!draft) return "";
    const failed = draft.status === "failed";
    const uploading = draft.status === "uploading";
    const kind = getAttachmentDraftIcon(draft);
    const name = getAttachmentName(draft, "Attachment");
    const label = kind === "AUDIO" && /^Voice message\.(webm|m4a|ogg)$/i.test(name) ? "Voice message" : name;
    const icon = uploading ? "..." : failed ? "!" :
      kind === "AUDIO" ? renderAttachmentMenuIcon("voice") :
      kind === "IMG" ? renderAttachmentMenuIcon("image") : escapeHtml(kind);
    const detail = failed ? draft.error || "Upload failed" : uploading ? "Uploading" :
      formatFileSize(draft.metadata?.byteSize || draft.byte_size) || "Ready";
    return `
          <div class="dashboard-chat-attachment-draft is-${escapeHtml(draft.status || "pending")}">
            <span class="dashboard-chat-attachment-draft-icon" aria-hidden="true">${icon}</span>
            <span class="dashboard-chat-attachment-draft-copy">
              <strong>${escapeHtml(label)}</strong>
              <small>${escapeHtml(detail)}</small>
            </span>
            <button type="button" data-dashboard-chat-attachment-clear aria-label="Remove attachment">&times;</button>
          </div>
        `;
  }

  function getThreadFiles(messages = [], activeThreadId = teamThreadId) {
    return messages
      .filter((message) => message.threadId === activeThreadId)
      .flatMap((message) => Array.isArray(message.attachments) ? message.attachments : [])
      .slice(-8)
      .reverse();
  }

  function getThreadLinks(messages = [], activeThreadId = teamThreadId) {
    const urlPattern = /\bhttps?:\/\/[^\s<>"']+/gi;
    const seen = new Set();
    return messages
      .filter((message) => message.threadId === activeThreadId)
      .flatMap((message) => Array.from(String(message.text || "").matchAll(urlPattern)).map((match) => String(match[0] || "").replace(/[),.;]+$/, "")))
      .filter((url) => {
        if (!url || seen.has(url)) {
          return false;
        }
        seen.add(url);
        return true;
      })
      .slice(-12)
      .reverse();
  }

  function getLinkLabel(url = "") {
    try {
      const parsed = new URL(url);
      return parsed.hostname.replace(/^www\./, "") || url;
    } catch {
      return url;
    }
  }

  function renderAttachmentLibraryItem(value) {
    const attachment = value || {};
    const name = getAttachmentName(attachment, "Attachment");
    const size = formatFileSize(attachment.metadata?.byteSize || attachment.byte_size || attachment.size);
    const { key, url: cachedUrl } = getAttachmentPreviewTarget(attachment);
    const url = cachedUrl || attachment.signedUrl || attachment.url || "";
    const mimeType = getAttachmentDraftMimeType(attachment);
    const previewAttributes = renderAttachmentPreviewAttributes({ key, url, name, mimeType }, escapeHtml);
    return `
      <button type="button" ${previewAttributes}>
        <span aria-hidden="true">${escapeHtml(getAttachmentDraftIcon(attachment, mimeType))}</span>
        <small>${escapeHtml(name)}${size ? ` · ${escapeHtml(size)}` : ""}</small>
      </button>
    `;
  }

  function renderLinkLibraryItem(url = "") {
    return `
      <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">
        <span aria-hidden="true">&#8599;</span>
        <small>${escapeHtml(getLinkLabel(url))}</small>
      </a>
    `;
  }

  function renderAttachmentLibrary(attachments, links) {
    if (!attachments.length && !links.length) return "";
    return `
      <div class="dashboard-chat-attachment-library">
        ${attachments.length ? `
          <div class="dashboard-chat-details-section">
            <strong>Files</strong>
            <div class="dashboard-chat-details-library-items">${attachments.map(renderAttachmentLibraryItem).join("")}</div>
          </div>
        ` : ""}
        ${links.length ? `
          <div class="dashboard-chat-details-section">
            <strong>Links</strong>
            <div class="dashboard-chat-details-library-items">${links.map(renderLinkLibraryItem).join("")}</div>
          </div>
        ` : ""}
      </div>
    `;
  }

  return { getThreadFiles, getThreadLinks, renderAttachmentLibrary, renderAttachmentDraft, attachmentMenuMarkup };
}
