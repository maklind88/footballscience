import { dateLabel } from "./medical-rtp-program-resources-renderer.mjs";

const monthFormat = new Intl.DateTimeFormat("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });

export function renderPlayerHistory(player, records, archivedCount, {
  escapeHtml, canArchive, getMedicalRecordStatus, getMedicalRtpPhaseOption, medicalActualParticipationFallback,
}) {
  const months = [...new Set(records.map(record => record.date.slice(0, 7)))]
    .filter(month => Number.isFinite(Date.parse(month + "-01")));
  const rows = records.map(record => {
    const status = getMedicalRecordStatus(record);
    const phase = record.rtpPhase && getMedicalRtpPhaseOption(record.rtpPhase)?.label;
    const logged = record.actualParticipation !== medicalActualParticipationFallback && record.actualParticipation != null;
    const actual = logged ? escapeHtml(record.actualParticipation) + "%" : "Not logged";
    const note = escapeHtml(record.comment || "");
    return `<details class="medical-log-item" data-entry="${escapeHtml(record.id)}">
      <summary>
        <time datetime="${escapeHtml(record.date)}">${dateLabel(record.date)}</time>
        <span data-profile-tone="${escapeHtml(status.tone)}">${escapeHtml(status.label)}</span>
        <span class="history-amount"><small>Recommended</small>${escapeHtml(record.participation)}%</span>
        <span class="history-amount${logged ? "" : " is-missing"}"><small>Actual</small>${actual}</span>
        <span class="history-preview" aria-hidden="true">${note || "&ndash;"}</span>
      </summary>
      <div class="history-detail">
        <div>
          ${phase ? `<p><b>RTP phase</b> ${escapeHtml(phase)}</p>` : ""}
          <p><b>Medical note</b> ${note || "No note recorded"}</p>
          ${record.shareWithCoach && record.coachNote ? `<p><b>Coach note</b> ${escapeHtml(record.coachNote)}</p>` : ""}
        </div>
        ${canArchive ? `<button type="button" class="medical-log-delete" data-medical-delete-record="${escapeHtml(record.id)}"
          aria-label="Archive log entry for ${dateLabel(record.date)}">Archive</button>` : ""}
      </div>
    </details>`;
  }).join("");

  return `<article class="medical-side-card medical-log-card player-history" aria-label="Medical Log"
    data-history-player="${escapeHtml(player.id)}">
    <div class="history-tools">
      <div class="history-counts">
        <strong>Restricted recommendations</strong>
        <output aria-label="Matching recommendations">${records.length}</output>
        ${archivedCount ? `<small>${archivedCount} archived</small>` : ""}
      </div>
      ${records.length ? `<label>
        <input type="search" placeholder="Search" aria-label="Search status or note">
      </label>
      <select aria-label="Recommendation month">
        <option value="">All months</option>
        ${months.map(month => `<option value="${escapeHtml(month)}">${monthFormat.format(new Date(month + "-01"))}</option>`).join("")}
      </select>` : ""}
    </div>
    ${records.length ? `<div class="history-columns" aria-hidden="true">
      <span>Date</span><span>Status</span><span>Recommended</span><span>Actual</span><span>Medical note</span>
    </div>
    <div class="medical-log-list">${rows}</div>
    <div class="history-empty" hidden>No matching recommendations
      <button type="button" class="secondary medical-secondary-button" data-reset-history>Clear filters</button>
    </div>` : '<div class="history-empty">No restricted recommendations yet.</div>'}
  </article>`;
}

export function mountPlayerHistory(history, previous) {
  const search = history?.querySelector?.('input[type="search"]');
  if (!search) return;
  const month = history.querySelector("select");
  const count = history.querySelector("output");
  const list = history.querySelector(".medical-log-list");
  const entries = [...list.querySelectorAll("details")].map(row => ({
    row, monthKey: row.querySelector("time").dateTime.slice(0, 7),
    text: [row.querySelector("[data-profile-tone]"), ...row.querySelectorAll(".history-detail p")]
      .map(node => node.textContent.toLowerCase()).join(" "),
  }));
  function filter() {
    const query = search.value.trim().toLowerCase();
    let matches = 0;
    entries.forEach(({ row, monthKey, text }) => {
      row.hidden = Boolean(month.value && monthKey !== month.value) || !text.includes(query);
      if (!row.hidden) matches++;
    });
    count.value = matches === entries.length ? String(matches) : matches + " of " + entries.length;
    history.querySelector(".history-empty").hidden = matches !== 0;
    history.querySelector(".history-columns").hidden = matches === 0;
    list.hidden = matches === 0;
    list.scrollTop = 0;
  }

  // Central refreshes replace the modal. Keep filters and expanded notes only for this player.
  if (previous?.dataset.historyPlayer === history.dataset.historyPlayer) {
    search.value = previous.querySelector("input")?.value || "";
    month.value = previous.querySelector("select")?.value || "";
    if (month.selectedIndex < 0) month.selectedIndex = 0;
    const open = new Set([...previous.querySelectorAll("details[open]")].map(row => row.dataset.entry));
    entries.forEach(({ row }) => { row.open = open.has(row.dataset.entry); });
    filter();
    list.scrollTop = previous.querySelector(".medical-log-list")?.scrollTop || 0;
  }
  search.addEventListener("input", filter);
  month.addEventListener("change", filter);
  history.querySelector("[data-reset-history]").addEventListener("click", () => {
    search.value = month.value = "";
    filter();
    search.focus();
  });
}
