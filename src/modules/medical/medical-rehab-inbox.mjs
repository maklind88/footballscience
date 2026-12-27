import { createInboxList, inboxRow } from "./medical-inbox-list.mjs";
import { reportDate } from "./medical-wellness-body-report-model.mjs";
import { shift } from "./rehab-calendar.mjs";

function button(doc, label) {
  const control = doc.createElement("button");
  control.type = "button";
  control.textContent = label;
  return control;
}

// Access to the rehab schedule is independent of access to body reports.
function rehabOnly(host) {
  const doc = host.ownerDocument;
  const list = createInboxList(doc);
  const panel = doc.createElement("section");
  panel.className = "medical-wellness-team";
  const inbox = doc.createElement("section");
  inbox.className = "medical-wellness-inbox";
  inbox.append(list.header, list.results);
  panel.append(inbox);
  host.append(panel);
  return { setRehab(rows, refresh, error) {
    panel.hidden = !rows.length && !error;
    list.setRehab(rows, refresh, error);
  } };
}

export async function mountRehabInbox(host, inbox, { today, request, getPlayer, current, plans }) {
  const doc = host.ownerDocument;
  const saving = new Set();
  let generation = 0;
  let list;

  function issue(row, x, canReview) {
    const { playerId, planId, day, revision } = row;
    const player = getPlayer(playerId);
    const key = JSON.stringify([playerId, planId, day, x.id]);
    const reviewed = Boolean(x.response.reviewedAt);
    const entry = {
      rehab: true, key, exercise: x.name, playerName: player?.name?.trim() || "Player",
      date: day, state: reviewed ? "reviewed" : "new", render,
    };
    function render(expanded) {
      const article = doc.createElement("article");
      article.className = "medical-inbox-rehab";
      const toggle = inboxRow(doc, entry, player);
      toggle.setAttribute("aria-label", [entry.playerName, "Rehab", x.name, day, reviewed ? "Reviewed" : "New report"].join(", "));
      const details = doc.createElement("div");
      details.className = "medical-inbox-issue";
      const message = doc.createElement("div");
      const reason = doc.createElement("strong");
      reason.textContent = x.response.reason || "Problem reported";
      message.append(reason);
      if (x.response.note) {
        const note = doc.createElement("p");
        note.textContent = x.response.note;
        message.append(note);
      }
      details.append(message);
      if (plans.some(item => item.plan.id === planId && item.player.id === playerId)) {
        const open = button(doc, "Open rehab");
        open.dataset.medicalOpenProgramDetail = planId;
        open.dataset.rxOpen = day;
        details.append(open);
      }
      if (canReview && !reviewed) {
        const review = button(doc, "Mark reviewed");
        review.disabled = saving.has(key);
        review.addEventListener("click", async () => {
          if (!current() || saving.has(key) || !review.isConnected) return;
          saving.add(key);
          review.disabled = true;
          try {
            await request({ playerId, planId, day, revision, action: "review", exerciseId: x.id }, true);
          } catch {
            if (current()) {
              review.textContent = "Review not confirmed. Reload";
              review.disabled = false;
              review.onclick = refresh;
            }
            return;
          } finally {
            saving.delete(key);
          }
          if (current()) await refresh();
        }, { once: true });
        details.append(review);
      }
      function update() {
        details.hidden = !expanded.has(key);
        toggle.setAttribute("aria-expanded", String(!details.hidden));
      }
      toggle.addEventListener("click", () => {
        if (details.hidden) expanded.add(key);
        else expanded.delete(key);
        update();
      });
      update();
      article.append(toggle, details);
      return article;
    }
    return entry;
  }

  async function refresh() {
    if (!current()) return;
    const seq = ++generation;
    try {
      const data = await request({ first: shift(today, -29), last: today });
      if (!current() || seq !== generation) return;
      const rows = data.days.flatMap(row => row.exercises
        .filter(x => x.response?.state === "issue" && reportDate(row.day))
        .map(x => issue(row, x, data.canReview === true || row.canReview === true))).reverse();
      list.setRehab(rows, refresh);
    } catch (error) {
      if (!current() || seq !== generation) return;
      const denied = error.status === 401 || error.status === 403;
      list.setRehab([], refresh, denied ? "" : "Could not load rehab reports. Refresh to try again.");
    }
  }

  const shared = await inbox;
  if (!current()) return;
  list = shared || rehabOnly(host);
  await refresh();
}
