import { weekDates } from "./performance-overview.mjs";
import { liftRequest } from "./performance-lift-data.mjs";

const types = ["image/jpeg", "image/png", "image/webp", "video/mp4", "video/quicktime", "video/webm"];
const limit = "JPG, PNG or WebP up to 8 MB · MP4, MOV or WebM up to 50 MB";
const videoId = /^[A-Za-z0-9_-]{11}$/;
const clip = '<path d="m20 11-8.8 8.8a6 6 0 0 1-8.5-8.5L12 2a4 4 0 0 1 5.7 5.7l-9.3 9.2a2 2 0 0 1-2.8-2.8l8.1-8.1"/>';
const play = '<rect x="2" y="5" width="20" height="14" rx="4"/><path d="m10 9 5 3-5 3z"/>';
const icon = path => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"
  stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${path}</svg>`;
const btn = (action, label, attrs = "") => `<button type="button" data-lift-action="${action}" ${attrs}>${label}</button>`;

export function youtubeId(text) {
  try {
    const url = new URL(text.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.port) return "";
    const host = url.hostname.replace(/^www\./, "");
    const parts = url.pathname.split("/").slice(1);
    let id;
    if (host === "youtu.be" && parts.length === 1) id = parts[0];
    if (["youtube.com", "m.youtube.com", "music.youtube.com"].includes(host)) {
      if (url.pathname === "/watch") id = url.searchParams.get("v");
      else if (parts.length === 2 && ["shorts", "embed", "live"].includes(parts[0])) id = parts[1];
    }
    return id && videoId.test(id) ? id : "";
  } catch { return ""; }
}

export function mediaControls(row, index, escape, editing = false) {
  const kind = row.file?.type.split("/")[0] || row.media?.kind;
  const attached = kind === "youtube" && videoId.test(row.media.id)
    ? `<a target="_blank" rel="noopener noreferrer" href="https://www.youtube.com/watch?v=${row.media.id}">${icon(play)}Watch on YouTube ↗</a>`
    : ["image", "video"].includes(kind)
      ? btn("preview", icon(kind === "video" ? play : clip) + "View " + kind, `data-media-index="${index}"`) : "";
  if (!editing && !attached) return "";
  let controls;
  if (attached) {
    controls = attached + (row.file ? `<small>${escape(row.file.name)}</small>` : "")
      + (editing ? btn("detach", "Remove", 'aria-label="Remove media"') : "");
  } else if (row.link !== undefined) {
    controls = `<input data-youtube aria-label="YouTube link" placeholder="Paste a YouTube link" inputmode="url"
      maxlength="2048" value="${escape(row.link)}">${btn("attach", "Add link")}${btn("cancel-link", "Cancel")}`;
  } else {
    controls = `<input type="file" hidden data-lift-file accept="${types.join(",")}" aria-label="Exercise file">
      ${btn("file", icon(clip) + "Photo or video", `title="${limit}"`)}${btn("youtube", icon(play) + "YouTube")}`;
  }
  return `<div class="pr-lift-media">${controls}${row.mediaError ? `<small role="alert">${escape(row.mediaError)}</small>` : ""}</div>`;
}

export function editMedia(row, action, file) {
  delete row.mediaError;
  if (action === "youtube") row.link = "";
  if (action === "cancel-link") delete row.link;
  if (action === "detach") {
    delete row.media;
    delete row.file;
    delete row.origin;
    return true;
  }
  if (action === "attach") {
    const id = youtubeId(row.link);
    if (!id) row.mediaError = "Paste a YouTube video link starting with https://";
    else {
      row.media = { kind: "youtube", id };
      delete row.link;
      return true;
    }
  }
  if (file) {
    if (!types.includes(file.type) || file.size < 12 || file.size > (file.type.startsWith("image") ? 8 : 50) * 1024 ** 2) {
      row.mediaError = limit;
    } else {
      row.file = file;
      return true;
    }
  }
  return false;
}

// Files stay in memory until Save or Publish. Retries reuse completed uploads.
export async function uploadFiles(s, token) {
  const { day, playerId } = s;
  for (const row of s.editor.exercises) {
    const file = row.file;
    if (!file || row.media) continue;
    const signal = s.controller.signal;
    try {
      const { media, url } = await liftRequest(weekDates(day)[0], token, signal, {
        ...(s.screen === "builder" ? { action: "program-upload" } : { action: "upload", playerId, day }),
        size: file.size, mime: file.type,
      });
      if (media?.kind !== file.type.split("/")[0] || !media.id || !url.startsWith("https://")) throw Error();
      const result = await fetch(url, { method: "PUT", body: file, headers: { "Content-Type": file.type },
        credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
        signal: AbortSignal.any([signal, AbortSignal.timeout(120000)]) });
      if (!result.ok) throw Error();
      row.media = media;
    } catch (error) {
      throw Object.assign(error, { reason: error.reason || "Upload failed for " + row.name + ". Try again or remove the file." });
    }
  }
}

// Keep the storage URL out of the DOM. Revoke the local preview on close or navigation.
export async function previewMedia(s, row, getToken) {
  const dialog = document.createElement("dialog");
  dialog.className = "pr-lift-preview";
  dialog.setAttribute("aria-label", row.name || "Exercise demonstration");
  const close = document.createElement("button");
  const message = document.createElement("p");
  close.type = "button";
  close.textContent = "Close";
  close.onclick = () => dialog.close();
  message.textContent = "Loading…";
  dialog.append(close, message);
  s.host.append(dialog);
  const controller = new AbortController();
  let blob;
  dialog.onclose = () => {
    controller.abort();
    if (blob) URL.revokeObjectURL(blob);
    dialog.remove();
  };
  dialog.showModal();
  try {
    let file = row.file;
    if (!file) {
      const signal = AbortSignal.any([controller.signal, s.controller.signal, AbortSignal.timeout(60000)]);
      const data = await liftRequest(weekDates(row.origin.day || s.day)[0], await getToken(), signal,
        { action: row.origin.programId ? "program-media" : "media", ...row.origin });
      if (data.kind !== row.media.kind || !data.url.startsWith("https://")) throw Error();
      const response = await fetch(data.url, { signal, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" });
      if (!response.ok) throw Error();
      file = await response.blob();
    }
    if (!dialog.isConnected || !dialog.open) return;
    const image = file.type.startsWith("image/");
    const el = document.createElement(image ? "img" : "video");
    if (image) el.alt = row.name;
    else el.controls = el.playsInline = true;
    el.onerror = () => { message.textContent = "This file cannot be displayed in this browser."; };
    blob = URL.createObjectURL(file);
    el.src = blob;
    message.textContent = "";
    dialog.append(el);
  } catch {
    message.textContent = "Could not open this exercise. Close the preview and try again.";
  }
}
