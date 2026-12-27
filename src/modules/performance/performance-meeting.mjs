import { actionMessage, editActions, readActions, showBriefing } from "./performance-coach-actions.mjs";

const leads = new Map([["performance", "Performance lead"], ["head-coach", "Head coach"], ["assistant-coach", "Assistant coach"]]);

// Mount independently of the load-plan form. A delayed receipt must never
// repaint edits, cross a team change or move to another activity.
export function createMeeting(getToken, escape, isActive) {
  let selection;
  const drafts = new Map();

  function reset() {
    selection?.controller.abort();
    selection = null;
    drafts.clear();
  }

  function draw(state) {
    if (state !== selection || !state.host?.isConnected || !isActive()) return;
    const {host, brief, coach, error, busy, key} = state;
    const btn = (name, text, cls = "pr-link") => `<button type="button" class="${cls}" data-meeting="${name}"${busy ? " disabled" : ""}>${text}</button>`;
    const draft = drafts.get(key);
    const editor = !coach && draft && brief?.canPublish;
    const message = brief?.revision ? `<div class="pr-message">
      ${showBriefing(brief.message,escape)}
      <small>${escape(leads.get(brief.owner) || "Staff")} · Version ${brief.revision} · ${brief.receipts} ${brief.receipts === 1 ? "coach receipt" : "coach receipts"}</small>
      ${brief.readByMe ? '<span>Read by you</span>' : coach && brief.canAck ? btn("ack","Confirm read","pr-primary") : ""}
      </div>` : "";
    host.innerHTML = `<div class="pr-meeting-head">
      <strong>${coach ? "Staff briefing" : "Coach briefing"}</strong>
      ${!coach && brief?.canPublish && !editor ? btn("edit",brief.revision ? "Update briefing" : "Prepare coach meeting","pr-primary") : ""}
      ${brief && !editor && !error ? btn("reload","Refresh briefing") : ""}</div>
      ${message}
      ${!message && !error ? `<small>${busy ? "Loading…" : "No briefing published for this session."}</small>` : ""}
      ${editor ? `<div class="pr-meeting-editor">
        <label>Follow-up lead<select data-lead>${[...leads].map(([key,name]) => `<option value="${key}" ${draft.owner === key ? "selected" : ""}>${name}</option>`).join("")}</select></label>
        <label>Action for the next session<textarea data-pr-focus="briefing-note" maxlength="400" rows="3" placeholder="Who needs a follow-up, when and by whom?">${escape(draft.message)}</textarea></label>
        ${editActions(draft,leads,escape)}
        <small>Visible to this team’s coaches, Performance staff and admins. Keep medical and personal check-in details out.</small>
        <div>${btn("publish","Publish to Coach view","pr-primary")} ${btn("cancel","Cancel")}</div>
      </div>` : ""}
      ${error ? `<p role="status">${escape(error)} ${btn("reload","Refresh briefing")}</p>` : ""}`;
    host.oninput = event => {
      if (!editor) return;
      if (event.target.matches("textarea")) draft.message = event.target.value;
      if (event.target.matches("[data-lead]")) draft.owner = event.target.value;
      const field = event.target.dataset.field;
      if (field) draft.tasks[event.target.closest("fieldset").dataset.index][field] = event.target.value;
      host.querySelector("[data-count]").textContent = actionMessage(draft).length+" / 400";
    };
    host.onclick = event => {
      const action = event.target.closest("[data-meeting]")?.dataset.meeting;
      if (state !== selection || busy || !isActive() || !action) return;
      if (action === "edit") {
        drafts.set(key, {owner:brief.owner || "performance", ...readActions(brief.message || ""), revision:brief.revision});
        draw(state);
        host.querySelector("textarea")?.focus();
      } else if (editor && action==="add" && draft.tasks.length<5) {
        draft.tasks.push({title:"",status:"Open",owner:leads.get(draft.owner),due:state.date});
        draw(state);
        [...host.querySelectorAll("[data-field=title]")].at(-1)?.focus();
      } else if (editor && action==="remove") {
        draft.tasks.splice(Number(event.target.closest("fieldset").dataset.index),1);
        draw(state);
      } else if (action === "cancel") {
        drafts.delete(key);
        draw(state);
      } else if (action === "reload") void request(state);
      else if (action === "ack" && coach && brief?.canAck) void request(state, "ack");
      else if (action === "publish" && editor) {
        if (draft.tasks.some(t=>!t.title.trim() || !/^\d{4}-\d\d-\d\d$/.test(t.due)) || actionMessage(draft).length>400) {
          host.querySelector("[data-count]").textContent="Add an action and date for each follow-up. Keep the briefing within 400 characters.";
          return;
        }
        if (!actionMessage(draft)) { host.querySelector("textarea").focus(); return; }
        if (draft.revision !== brief.revision) {
          state.error = "Your draft is older than the published briefing. Copy your changes and reopen the latest version.";
          draw(state);
          return;
        }
        void request(state, "publish");
      }
    };
    if (busy) for (const input of host.querySelectorAll("textarea,select,input,fieldset button,[data-meeting=add]")) input.disabled = true;
  }

  async function request(state, operation = "read") {
    const {key, date, activityId, week, controller} = state;
    state.busy = true;
    state.error = "";
    draw(state);
    try {
      const token = await getToken();
      if (state !== selection || !isActive()) return;
      if (!token) throw new Error("Sign in to view the briefing.");
      const write = operation !== "read";
      const params = new URLSearchParams({view: operation === "ack" ? "coach-receipt" : "coach-brief"});
      const address = {week, date, activityId};
      if (!write) for (const [k,v] of Object.entries(address)) params.set(k,v);
      const response = await fetch("/api/performance-load-plan?" + params, {
        cache:"no-store", method:write ? "POST" : "GET",
        signal:AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        headers:{Authorization:"Bearer " + token,...(write ? {"Content-Type":"application/json"} : {})},
        body:write ? JSON.stringify({...address,revision:state.brief.revision,...(operation === "publish" ? {owner:drafts.get(key).owner,message:actionMessage(drafts.get(key))} : {})}) : undefined,
      });
      if (state !== selection) return;
      if (response.status === 403) {
        drafts.delete(key);
        state.brief = null;
        state.error = "Briefing access unavailable.";
        return;
      }
      if (response.status === 409) {state.error = "Session or briefing changed. Refresh before continuing.";return;}
      const data = await response.json();
      if (state !== selection) return;
      if (!response.ok || !data.ok || data.date !== date || data.activityId !== activityId || !Number.isInteger(data.brief?.revision)) throw new Error();
      state.brief = data.brief;
      if (operation === "publish") drafts.delete(key);
    } catch {
      state.error = "Could not confirm the briefing. Refresh to check its status.";
    } finally {
      state.busy = false;
      draw(state);
    }
  }

  function mount(host, planning, coach) {
    const activity = planning?.review?.activity;
    if (!host || !activity || planning.phase !== "ready") {
      selection?.controller.abort();
      selection = null;
      return;
    }
    const key = JSON.stringify([activity.date,activity.id]);
    if (selection?.key === key && selection.coach === coach) {
      selection.host = host;
      draw(selection);
      return;
    }
    selection?.controller.abort();
    selection = { key, host, coach, week:planning.week, date:activity.date, activityId:activity.id, controller:new AbortController() };
    void request(selection);
  }
  return { mount, reset };
}
