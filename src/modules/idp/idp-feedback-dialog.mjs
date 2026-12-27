import { escapeHtml, renderOverviewPlayerAvatar } from "./idp-view-helpers.mjs";
import { developmentView, reflectionView } from "./idp-focus-mode.mjs";
import { appendFeedbackComposer, bindFeedbackVideo, clipTime, contextLabel } from "./idp-feedback-thread.mjs";
import { renderPoster } from "./idp-reflections.mjs";
import { clipTitle, formatClipTime } from "./idp-clip-bank-renderer.mjs";
import { formatPlayerReceiptTime } from "./idp-player-share-status.mjs";

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "America/New_York" });
const time = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "America/New_York" });

export function createFeedbackDialog(doc, profile) {
  const dialog = doc.createElement("dialog");
  dialog.className = "idp-staff-feedback-dialog";
  dialog.setAttribute("aria-labelledby", "idp-staff-feedback-title");
  dialog.innerHTML = `
    <header>
      ${renderOverviewPlayerAvatar(profile)}
      <div class="idp-feedback-heading">
        <h2 id="idp-staff-feedback-title">Player feedback</h2>
        <div><span>${escapeHtml(profile.playerName || "Selected player")}</span><span data-feedback-count></span></div>
      </div>
      <label class="idp-feedback-search" hidden>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/></svg>
        <input type="search" aria-label="Search feedback" placeholder="Search feedback">
      </label>
      <button type="button" class="idp-dialog-close" aria-label="Close" autofocus>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
      </button>
    </header>
    <div class="idp-feedback-notice">
      <p role="status"></p>
      <button type="button" data-player-feedback-retry hidden>Try again</button>
    </div>
    <ul class="idp-staff-feedback-list" aria-label="Submitted feedback" hidden></ul>`;
  return dialog;
}

function feedbackLabels(detail) {
  // The bell covers the whole player, even when the overview is filtered.
  const { options } = reflectionView(developmentView(detail, {}), {});
  const clips = new Map((detail.clipBank || []).filter(clip => clip?.clipInstanceId
    && (clip.playerId || clip.player_id || detail.profile.playerId) === detail.profile.playerId
    && !clip.deletedAt && !clip.deleted_at && !/^(archived|deleted|hidden)$/i.test(clip.status))
    .map(clip => [clip.clipInstanceId, clip]));
  return entry => {
    const { context } = entry;
    const focus = options.focusLabel(entry);
    if (context?.kind !== "video" || !context.available) {
      return { focus, title: contextLabel(context) || "Reflection" };
    }
    const clip = clips.get(context.clipInstanceId);
    const title = clip ? `${clipTitle(clip)} · ${formatClipTime(clip.startMs)}` : context.title || "Video";
    return { focus, title };
  };
}

function videoControl(entry, title, single) {
  if (!single) return renderPoster(entry, title, { inDialog: true });
  const offset = clipTime(entry.context.offsetMs);
  return `<button type="button" class="idp-feedback-moment" aria-expanded="false"
    aria-label="${escapeHtml(title)} · ${offset}"><span aria-hidden="true">▶</span> ${offset}</button>`;
}

function feedbackRow(doc, entry, labels, session, single) {
  const row = doc.createElement("li");
  const { title, focus } = labels(entry);
  const created = new Date(entry.createdAt);
  const video = entry.context?.kind === "video" && entry.context.available === true;
  row.innerHTML = `
    <div class="idp-feedback-day">${day.format(created)}</div>
    <article class="idp-feedback-item">
      ${video ? videoControl(entry, title, single) : ""}
      <div class="idp-feedback-copy">
        <div class="idp-feedback-meta">
          <strong>${escapeHtml(title)}</strong>
          ${focus ? `<span>${escapeHtml(focus)}</span>` : ""}
          <time datetime="${escapeHtml(entry.createdAt)}" title="${formatPlayerReceiptTime(entry.createdAt)}">${time.format(created)}</time>
        </div>
        <p>${escapeHtml(entry.message)}</p>
      </div>
      ${video ? '<div class="idp-thread-video"><span aria-live="polite"></span></div>' : ""}
    </article>`;
  const card = row.querySelector("article");
  if (video) bindFeedbackVideo(card, entry, session);
  appendFeedbackComposer(card, entry, session, { autoFocus: !single });
  return row;
}

export function populateFeedbackDialog(dialog, detail, entries, session, single) {
  const labels = feedbackLabels(detail);
  const list = dialog.querySelector("ul");
  const cards = new Map();
  const rows = entries.map(entry => {
    const row = feedbackRow(dialog.ownerDocument, entry, labels, session, single);
    cards.set(row.querySelector("article"), entry.id);
    return row;
  });
  list.replaceChildren(...rows);
  const search = dialog.querySelector("input[type=search]");
  const count = dialog.querySelector("[data-feedback-count]");
  const status = dialog.querySelector("[role=status]");
  search.parentElement.hidden = single || rows.length < 4;
  function filter() {
    const query = search.value.trim().toLowerCase();
    let previousDay = "";
    let visible = 0;
    for (const row of rows) {
      const date = row.querySelector(".idp-feedback-day");
      const matches = !query || [date, ...row.querySelectorAll(".idp-feedback-copy, .idp-thread-reply")]
        .some(node => node.textContent.toLowerCase().includes(query));
      if (!matches && row.querySelector('[aria-expanded="true"]')) session.stopPlayback();
      row.hidden = !matches;
      if (!matches) continue;
      date.hidden = previousDay === date.textContent;
      previousDay = date.textContent;
      visible++;
    }
    count.textContent = single ? "" : query ? `${visible} of ${rows.length}` : `${visible} ${visible === 1 ? "reflection" : "reflections"}`;
    list.scrollTop = 0;
    list.hidden = !visible;
    status.textContent = visible ? "" : query ? "No matching feedback." : single
      ? "This reflection is unavailable." : "The player hasn’t submitted feedback yet.";
  }
  search.addEventListener("input", filter);
  filter();
  return cards;
}
