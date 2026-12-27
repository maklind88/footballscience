import { escapeHtml, normalizeText } from "./idp-view-helpers.mjs";
import { playerHeaderIcon } from "../video-analysis/components/playerHeaderIcons.js";
import { activeFocusStatuses } from "./domain/idp-focus-selection.mjs";
import { idpClipClassification } from "./domain/idp-clip-classification.mjs";
import { idpClipBankPrincipleSelection } from "./domain/idp.models.mjs";
import { canEditIdpClipPrinciples, idpClipPrincipleTitles } from "./idp-clip-principles.mjs";
import { renderPlayerShareIcon } from "./idp-player-sharing.mjs";
import { idpClipBankPageSize } from "./constants/idp-options.mjs";

function timeValue(value = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
}

function sortStamp(item = {}) {
  return normalizeText(item.matchDate || item.createdAt);
}

export function sortClipBankItems(items = []) {
  return [...items].sort((first, second) => {
    const firstStamp = sortStamp(first);
    const secondStamp = sortStamp(second);
    if (firstStamp !== secondStamp) return secondStamp.localeCompare(firstStamp);
    const firstVideo = normalizeText(first.videoId || first.matchId);
    const secondVideo = normalizeText(second.videoId || second.matchId);
    if (firstVideo && firstVideo === secondVideo) return timeValue(first.startMs) - timeValue(second.startMs);
    return normalizeText(second.createdAt).localeCompare(normalizeText(first.createdAt));
  });
}

export function formatClipTime(ms = 0) {
  const totalSeconds = Math.max(0, Math.floor(timeValue(ms) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function durationLabel(clip = {}) {
  const start = timeValue(clip.startMs);
  const end = timeValue(clip.endMs);
  const duration = Math.max(0, end - start);
  return duration ? `${Math.round(duration / 1000)}s` : "";
}

function durationMs(clip = {}) {
  return Math.max(0, timeValue(clip.endMs) - timeValue(clip.startMs));
}

function dateLabel(clip = {}) {
  const date = normalizeText(clip.matchDate || clip.createdAt).slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "No date";
}

function sourceTitle(clip = {}) {
  return normalizeText(clip.matchTitle || clip.videoTitle)
    || (eventTypeLabel(clip) === "Match" ? "Match video" : "Training video");
}

function sourceMeta(clip = {}) {
  return [eventTypeLabel(clip), sourceTitle(clip), dateLabel(clip)].filter(Boolean).join(" · ");
}

function eventTypeLabel(clip = {}) {
  return normalizeText(clip.eventType).toLowerCase() === "match" ? "Match" : "Training";
}

export function clipTitle(clip) {
  return eventTypeLabel(clip) === "Match" ? sourceTitle(clip) : "Training";
}

export function isClipFocusOption(focus) {
  return Boolean(focus.id && !focus.id.startsWith("legacy-") && activeFocusStatuses.includes(focus.status));
}

export function formatIdpClipLinkLabel(clip = {}) {
  const { subPhase } = idpClipClassification(clip);
  return [subPhase, clipTitle(clip), dateLabel(clip), formatClipTime(clip.startMs)].filter(Boolean).join(" · ");
}

function tacticalTitle(clip = {}) {
  const tags = Object.hasOwn(clip.idpClassification || {}, "subPhase") ? idpClipClassification(clip) : clip;
  return [...new Set([tags.subPhase, tags.phase].map((item) => normalizeText(item)).filter(Boolean))].join(" / ")
    || "Tagged clip";
}

function principleLabels(clip = {}) {
  if (Array.isArray(clip.idpPrincipleIds)) return idpClipPrincipleTitles(clip.idpPrincipleIds);
  const labels = Array.isArray(clip.miniGamePrinciples) ? clip.miniGamePrinciples : [];
  const visible = labels.map((entry) => normalizeText(entry.label || entry.value)).filter(Boolean);
  const primary = normalizeText(clip.miniGamePrincipleId);
  if (!visible.length && primary) visible.push(idpClipPrincipleTitles([primary])[0] || primary);
  return visible;
}

function clipSearchBlob(clip = {}) {
  return [
    tacticalTitle(clip),
    sourceTitle(clip),
    dateLabel(clip),
    eventTypeLabel(clip),
    idpClipClassification(clip).outcome,
    clip.status,
    ...principleLabels(clip),
  ].map((item) => normalizeText(item).toLowerCase()).join(" ");
}

function clipKey(clip = {}) {
  return normalizeText(clip.id || clip.clipInstanceId);
}

function renderClipShareButton(clip) {
  return `
    <button type="button" class="idp-share-record-button idp-share-icon-button idp-clip-bank-share"
      data-idp-clip-share="${escapeHtml(clipKey(clip))}" data-idp-clip-delivery-id="${escapeHtml(clip.clipInstanceId)}"
      aria-label="Share clip with player" aria-haspopup="dialog">${renderPlayerShareIcon()}<span data-idp-clip-delivery-label hidden></span></button>`;
}

function renderClipCard(clip = {}, selected = false, canEdit = false, canShare = false) {
  const id = clipKey(clip);
  const title = clipTitle(clip);
  const date = dateLabel(clip);
  const { subPhase } = idpClipClassification(clip);
  const startTime = formatClipTime(clip.startMs);
  const clipLabel = escapeHtml(`${title}, ${date}, ${startTime}`);
  const duration = durationLabel(clip);
  const principles = principleLabels(clip);
  const showShare = canShare && clip.clipInstanceId;
  return `
    <article class="idp-clip-bank-row${selected ? " is-selected" : ""}">
      <label class="idp-clip-bank-row__select">
        <input type="checkbox" data-idp-clip-select="${escapeHtml(id)}"
          aria-label="Select clip: ${clipLabel}" ${selected ? "checked" : ""}>
      </label>
      <button type="button" class="idp-clip-bank-row__body" data-idp-clip-play="${escapeHtml(id)}"
        aria-label="Play clip: ${clipLabel}"${subPhase ? ` aria-description="Sub-Phase: ${escapeHtml(subPhase)}"` : ""}>
        <span class="idp-clip-bank-row__details">
          <span class="idp-clip-bank-row__identity">
            <strong title="${escapeHtml(title)}">${escapeHtml(title)}</strong>
            <span class="idp-clip-bank-row__source">${escapeHtml(date)}</span>
          </span>
          <small class="idp-clip-bank-row__timing">${escapeHtml(duration ? `${startTime} (${duration})` : startTime)}</small>
          ${subPhase ? `<span class="idp-clip-bank-row__sub-phase">
            <small>Sub-Phase</small>
            <span title="${escapeHtml(subPhase)}">${escapeHtml(subPhase)}</span>
          </span>` : ""}
          ${principles.length ? `<span class="idp-clip-bank-row__meta">
            ${principles.map((name, index) => `<span title="${escapeHtml(name)}"${index ? " hidden" : ""}>${escapeHtml(name)}</span>`).join("")}
            ${principles.length > 1 ? `<span class="is-principle-count" title="${escapeHtml(principles.slice(1).join(" · "))}">+${principles.length - 1}</span>` : ""}
          </span>` : ""}
        </span>
      </button>
      ${showShare ? `<div class="idp-clip-bank-row__delivery" data-idp-clip-receipt hidden>
        <span data-idp-clip-receipt-label></span>
        <time hidden></time>
      </div>` : ""}
      ${showShare || canEdit ? `<div class="idp-clip-bank-row__actions">
        ${showShare ? renderClipShareButton(clip) : ""}
        ${canEdit ? `
          <button
            type="button"
            class="idp-clip-bank-remove"
            data-idp-clip-remove="${escapeHtml(id)}"
            title="Remove from Clip Bank"
            aria-label="Remove clip from Clip Bank"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              <path d="M9 3h6l1 2h4v2H4V5h4l1-2Z"></path>
              <path d="M7 9h10l-.7 10.2c-.1 1-1 1.8-2 1.8H9.7c-1 0-1.9-.8-2-1.8L7 9Z"></path>
              <path d="M10 11v7M14 11v7"></path>
            </svg>
          </button>
        ` : ""}
      </div>` : ""}
    </article>
  `;
}

export function clipBankPage(clips, ui) {
  const query = normalizeText(ui.clipBankSearchQuery || "");
  const search = query.toLowerCase();
  const filteredClips = search
    ? clips.filter((clip) => clipSearchBlob(clip).includes(search))
    : clips;
  const visibleClips = filteredClips.slice(0, ui.clipBankVisibleCount || idpClipBankPageSize);
  return { query, filteredClips, visibleClips };
}

export function renderClipBankOrganizer(detail = {}, canEdit = false, ui = {}, canShare = false) {
  const clips = sortClipBankItems(detail.clipBank || []);
  const { query, filteredClips, visibleClips } = clipBankPage(clips, ui);
  const selectedIds = new Set(Array.isArray(ui.selectedClipBankIds) ? ui.selectedClipBankIds : []);
  const selected = visibleClips.filter((clip) => selectedIds.has(clipKey(clip)));
  const selectedShareCount = canShare ? selected.filter((clip) => clip.clipInstanceId).length : 0;
  const more = Math.min(idpClipBankPageSize, filteredClips.length - visibleClips.length);
  const totalLabel = `${clips.length} ${clips.length === 1 ? "clip" : "clips"}`;
  const countLabel = query ? `${filteredClips.length} of ${totalLabel}` : totalLabel;
  const removing = ui.removingClipBankFor === detail.profile?.playerId && Boolean(ui.removingClipBankFor);
  return `
    <article class="idp-filmstrip-panel idp-clip-bank-organizer"${removing ? ' aria-busy="true"' : ""}>
      <header class="idp-clip-bank-head">
        <div>
          <h2>Clip Bank</h2>
          <span aria-live="polite">${removing ? "Removing clips..." : escapeHtml(countLabel)}</span>
        </div>
        <div class="idp-clip-bank-actions"${removing ? " inert" : ""}>
          <label class="idp-clip-bank-search">
            <span class="idp-search-icon" aria-hidden="true"></span>
            <input type="search" data-idp-clip-search value="${escapeHtml(query)}" placeholder="Search clips, date or principle" aria-label="Search clips" autocomplete="off" spellcheck="false">
          </label>
          ${selected.length ? `<div class="idp-clip-bank-selection" role="group" aria-label="Selected clips">
            <button type="button" data-idp-clip-play-selected>${playerHeaderIcon("play")}Open selected (${selected.length})</button>
            ${selectedShareCount ? `<button type="button" data-idp-clip-share-selected aria-label="Share selected (${selectedShareCount})" title="Share selected (${selectedShareCount})">${playerHeaderIcon("share2")}</button>` : ""}
            ${canEdit ? `<button type="button" data-idp-clip-remove-selected aria-label="Remove selected (${selected.length})" title="Remove selected from Clip Bank">${playerHeaderIcon("trash2")}</button>` : ""}
            <button type="button" data-idp-clip-clear aria-label="Clear selection" title="Clear selection">${playerHeaderIcon("x")}</button>
          </div>` : ""}
        </div>
      </header>
      <div class="idp-clip-bank-list"${removing ? " inert" : ""}>
        ${visibleClips.length ? `
          <div class="idp-clip-bank-columns">
            <input type="checkbox" data-idp-clip-select-visible aria-label="Select all visible clips" title="Select all visible clips"
              ${selected.length === visibleClips.length ? "checked" : ""}>
            <div class="idp-clip-bank-row__details">
              <span class="idp-clip-bank-row__identity">Clip / Date</span>
              <span class="idp-clip-bank-column-timing">Time / Length</span>
              <span class="idp-clip-bank-row__sub-phase">Sub-Phase</span>
              <span class="idp-clip-bank-column-principles">Principles</span>
            </div>
            ${canShare && visibleClips.some((clip) => clip.clipInstanceId)
              ? '<span class="idp-clip-bank-column-sharing">Sharing</span>' : ""}
          </div>` : ""}
        ${visibleClips.length
          ? visibleClips.map((clip) => renderClipCard(clip, selectedIds.has(clipKey(clip)), canEdit, canShare)).join("")
          : `<div class="idp-clip-bank-empty" role="status">${clips.length ? "No clips match this search." : "No clips yet"}</div>`}
      </div>
      ${more > 0 ? `<div class="idp-clip-bank-more"><button type="button" data-idp-clip-show-more>Show ${more} more</button></div>` : ""}
    </article>
  `;
}

function renderClipPreviewQueue(clips, activeIndex) {
  if (clips.length < 2) return "";
  const seconds = Math.round(clips.reduce((total, clip) => total + durationMs(clip), 0) / 1000);
  return `
    <details class="idp-clip-preview-queue">
      <summary>Clips <span>${activeIndex + 1}/${clips.length}</span></summary>
      <div class="idp-clip-preview-queue-popover">
        <header>${clips.length} clips · ${seconds}s</header>
        <div class="idp-clip-preview-list">
          ${clips.map((clip, index) => {
            const active = index === activeIndex;
            const principles = principleLabels(clip).slice(0, 3);
            const { outcome } = idpClipClassification(clip);
            return `
              <button type="button" class="idp-clip-preview-item${active ? " is-active" : ""}" data-idp-clip-preview-jump="${index}"${active ? ' aria-current="true"' : ""}>
                <span class="idp-clip-preview-item__order">${index + 1}</span>
                <span class="idp-clip-preview-item__body">
                  <strong>${escapeHtml(tacticalTitle(clip))}</strong>
                  <small>${escapeHtml([sourceMeta(clip), formatClipTime(clip.startMs), durationLabel(clip)].filter(Boolean).join(" · "))}</small>
                  ${principles.length || outcome ? `<span class="idp-clip-preview-item__tags">
                    ${principles.map((label) => `<i>${escapeHtml(label)}</i>`).join("")}
                    ${outcome ? `<i>${escapeHtml(outcome)}</i>` : ""}
                  </span>` : ""}
                </span>
              </button>
            `;
          }).join("")}
        </div>
      </div>
    </details>
  `;
}

function renderClipPreviewIdentity(clip) {
  const title = clipTitle(clip);
  const date = dateLabel(clip);
  const { subPhase } = idpClipClassification(clip);
  const principles = principleLabels(clip);
  return `<div class="idp-clip-preview-identity">
    <div class="idp-clip-preview-title">
      <strong title="${escapeHtml(sourceTitle(clip))}">${escapeHtml(title)}</strong>
      ${date !== "No date" ? `<time datetime="${escapeHtml(date)}">(${escapeHtml(date)})</time>` : ""}
    </div>
    ${subPhase || principles.length ? `<div class="idp-clip-preview-tags" role="group" aria-label="Clip tags" tabindex="0">
      ${subPhase ? `<span class="idp-clip-preview-sub-phase">${escapeHtml(subPhase)}</span>` : ""}
      ${principles.length ? `<ul class="idp-clip-preview-principles" aria-label="Tagged principles">
        ${principles.map((label) => `<li>${escapeHtml(label)}</li>`).join("")}
      </ul>` : ""}
    </div>` : ""}
  </div>`;
}

export function renderIdpClipPreviewOverlay(detail = {}, ui = {}, canShare = false, canEdit = false) {
  if (!ui.clipPreviewOpen) return "";
  const clips = sortClipBankItems(detail.clipBank || []);
  const queueIds = Array.isArray(ui.clipPreviewQueueIds) ? ui.clipPreviewQueueIds : [];
  const activeIndex = Math.max(0, Math.min(Number(ui.clipPreviewActiveIndex || 0), Math.max(0, queueIds.length - 1)));
  const queueMap = new Map(clips.map((clip) => [clipKey(clip), clip]));
  const queueClips = queueIds.map((id) => queueMap.get(id)).filter(Boolean);
  const activeClip = queueClips[activeIndex] || queueMap.get(queueIds[activeIndex]) || clips[0] || {};
  const url = normalizeText(ui.clipPreviewObjectUrl);
  const ready = ui.clipPreviewStatus === "ready" && url;
  const canReconnect = new Set(["browser-unplayable", "error", "missing", "missing-file", "missing-handle", "missing-metadata", "permission-needed"]).has(normalizeText(ui.clipPreviewStatus));
  const hasQueue = queueClips.length > 1;
  const principleCount = idpClipBankPrincipleSelection(activeClip).length;
  const canEditTags = canEdit && detail.profile?.status?.toLowerCase() !== "none" && activeClip.rowVersion
    && activeClip.playerId === detail.profile?.playerId && canEditIdpClipPrinciples(activeClip.status);
  return `
    <div class="idp-clip-preview-layer" data-idp-clip-preview-layer>
      <section class="idp-clip-preview-panel" role="dialog" aria-modal="true" tabindex="-1" aria-label="Player Clip Bank review player" aria-keyshortcuts="Space">
        <main class="idp-clip-preview-stage">
          <header class="idp-clip-preview-header">
            ${renderClipPreviewIdentity(activeClip)}
            <div class="idp-clip-preview-header-actions">
              ${renderClipPreviewQueue(queueClips, activeIndex)}
              ${canEditTags && activeClip.status !== "Marked As Evidence" && (activeClip.linkedFocusId || detail.focuses?.some(isClipFocusOption)) ? `<button type="button" data-idp-clip-focus-open aria-haspopup="dialog" title="Link clip to focus">${activeClip.linkedFocusId ? "Focus ✓" : "+ Focus"}</button>` : ""}
              ${canEditTags ? `<button type="button" data-idp-clip-edit-open aria-label="Edit clip" title="Edit clip tags" aria-haspopup="dialog">${playerHeaderIcon("pencil")}</button>` : ""}
              ${clipKey(activeClip) ? `<button type="button" data-idp-clip-principles-open aria-haspopup="dialog"
                aria-description="${principleCount} selected">Principles
                ${principleCount ? `<span aria-hidden="true">${principleCount}</span>` : ""}</button>` : ""}
              ${canShare && activeClip.clipInstanceId ? renderClipShareButton(activeClip) : ""}
              <button type="button" data-idp-clip-preview-close aria-label="Close preview" title="Close preview">${playerHeaderIcon("x")}</button>
            </div>
          </header>
          <div class="idp-clip-preview-video-wrap">
            ${ready
              ? `<video data-idp-clip-preview-video playsinline src="${escapeHtml(url)}" data-start-ms="${escapeHtml(String(timeValue(activeClip.startMs)))}" data-end-ms="${escapeHtml(String(timeValue(activeClip.endMs)))}"></video>`
              : `<div class="idp-clip-preview-status">
                  <strong role="status">${escapeHtml(ui.clipPreviewMessage || "Connecting local video")}</strong>
                  ${canReconnect ? `<button type="button" data-idp-clip-preview-reconnect>Reconnect local file</button>` : ""}
                </div>`}
          </div>
          <footer class="idp-clip-preview-footer">
            <div class="idp-clip-preview-controls">
              <div class="idp-clip-preview-transport">
                ${hasQueue ? `<button type="button" data-idp-clip-preview-prev aria-label="Previous clip" title="Previous clip" ${activeIndex <= 0 ? "disabled" : ""}>${playerHeaderIcon("chevronLeft")}</button>` : ""}
                <button type="button" class="idp-clip-preview-play" data-idp-clip-preview-toggle data-platform-video-toggle ${ready ? "" : "disabled"}>
                  <span data-idp-clip-preview-toggle-label>Play</span>
                </button>
                ${hasQueue ? `<button type="button" data-idp-clip-preview-next aria-label="Next clip" title="Next clip" ${activeIndex >= queueIds.length - 1 ? "disabled" : ""}>${playerHeaderIcon("chevronRight")}</button>` : ""}
              </div>
              <div class="idp-clip-preview-timeline">
                <div class="idp-clip-preview-progress"><span data-idp-clip-preview-progress-bar></span></div>
                <strong data-idp-clip-preview-time>${escapeHtml(`0:00 / ${durationLabel(activeClip) || "0s"}`)}</strong>
              </div>
              <select class="idp-clip-preview-speeds" data-idp-clip-preview-speed aria-label="Playback speed" ${ready ? "" : "disabled"}>
                ${[0.5, 1, 1.5, 2, 3].map((speed) => `<option value="${speed}"${speed === 1 ? " selected" : ""}>${speed}×</option>`).join("")}
              </select>
            </div>
          </footer>
        </main>
      </section>
    </div>
  `;
}
