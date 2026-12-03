import { reportDate } from "./medical-wellness-body-report-model.mjs";

const reasons = {
  new: "New sensation",
  increasing: "Increasing intensity",
  persistent: "Persistent discomfort",
  recurrent: "Recurring discomfort",
  "functional-limitation": "Functional limitation",
  "linked-injury": "Linked to an injury",
};

function node(doc, tag, text) {
  const el = doc.createElement(tag);
  if (text) el.textContent = text;
  return el;
}

export function createMedicalWellnessInbox({ document: doc, load }) {
  const element = node(doc, "section");
  element.className = "medical-wellness-inbox";
  const status = node(doc, "p");
  status.setAttribute("role", "status");
  const list = node(doc, "ul");
  const more = node(doc, "button", "More reports");
  more.type = "button";
  more.hidden = true;
  let controller;
  let nextOffset;
  let teamId;
  element.append(node(doc, "h3", "Review alerts"), status, list, more);

  function close() {
    controller?.abort();
    controller = undefined;
    teamId = undefined;
    nextOffset = undefined;
    list.replaceChildren();
    more.hidden = true;
    status.textContent = "";
  }

  async function read(offset) {
    const request = controller;
    if (!request || !teamId || more.disabled) return;
    more.disabled = true;
    status.textContent = "Loading review alerts…";
    try {
      const result = await load(teamId, offset, request.signal);
      if (request.signal.aborted || request !== controller) return;
      if (result?.ok !== true || !Array.isArray(result.entries) || result.entries.length > 84) throw new Error("Unavailable");
      for (const entry of result.entries) {
        const { date, playerId, playerName } = entry || {};
        if (!reportDate(date) || typeof playerId !== "string" || !playerId || playerId.length > 193 || /[\x00-\x1f\x7f]/.test(playerId) ||
            typeof playerName !== "string" || !playerName.trim() || !Array.isArray(entry.reasons)) continue;
        const tags = [...new Set(entry.reasons.filter(reason => Object.hasOwn(reasons, reason)))];
        if (!tags.length) continue;
        const row = node(doc, "li");
        const player = node(doc, "button", playerName);
        player.type = "button";
        player.dataset.medicalSelectPlayer = playerId;
        const day = node(doc, "time", new Intl.DateTimeFormat("en-GB", {
          day: "numeric", month: "short", timeZone: "UTC",
        }).format(new Date(`${date}T00:00:00Z`)));
        day.dateTime = date;
        row.append(player, day, node(doc, "span", tags.map(tag => reasons[tag]).join(" · ")));
        list.append(row);
      }
      nextOffset = Number.isInteger(result.nextOffset) && result.nextOffset > offset ? result.nextOffset : undefined;
      more.textContent = "More reports";
      more.hidden = nextOffset === undefined;
      status.textContent = list.childElementCount ? "" : more.hidden ? "No reports to review." : "No alerts on this page.";
    } catch {
      if (!request.signal.aborted && controller === request) {
        status.textContent = "Could not load review alerts.";
        nextOffset = offset;
        more.textContent = "Try again";
        more.hidden = false;
      }
    } finally {
      if (controller === request) more.disabled = false;
    }
  }

  more.addEventListener("click", () => { if (nextOffset !== undefined) void read(nextOffset); });
  return {
    element,
    open(id) {
      close();
      teamId = id;
      controller = new AbortController();
      more.disabled = false;
      return read(0);
    },
    close,
  };
}
