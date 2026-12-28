import { readIdentity, resolveMedicalWellnessTeam } from "./medical-wellness-modal-mount.mjs";
import { createMedicalWellnessInbox } from "./medical-wellness-inbox.mjs";
import { createMedicalWellnessHeatmap } from "./medical-wellness-heatmap.mjs";
import { renderMedicalWellnessPolicy } from "./medical-wellness-policy-view.mjs";
import { mountInboxReader } from "./medical-wellness-reader.mjs";
import { mountCheckins } from "./medical-checkins.mjs";

function summary(doc, label) {
  const element = doc.createElement("summary");
  element.textContent = label;
  return element;
}

export function createMedicalWellnessTeamMount({ getCurrentUser, getWorkspaceTeamId, getAccessToken, getPlayer, getRoster,
  fetchImpl = fetch, projectInbox = data => data }) {
  let dispose, reader, checkins;

  async function request(path, { method = "GET", body, signal } = {}) {
    const token = await getAccessToken();
    signal.throwIfAborted();
    if (typeof token !== "string" || !/^[A-Za-z0-9._~-]{1,8192}$/.test(token)) throw new Error("Unavailable");
    const response = await fetchImpl(path, { method, signal, cache: "no-store", credentials: "same-origin",
      redirect: "error", referrerPolicy: "no-referrer",
      headers: { Accept: "application/json", Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}) });
    if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") || "")) {
      throw Object.assign(new Error("Unavailable"), { status: response.status });
    }
    return projectInbox(await response.json());
  }

  return async (host, { sameScope, inboxFocus } = {}) => {
    const showCheckins = host?.dataset.medicalWellnessTeam === "checkins";
    const compact = host?.dataset.medicalWellnessTeam === "compact";
    const resumed = sameScope && (showCheckins || compact) && checkins?.resume(host, inboxFocus);
    if (resumed && showCheckins) return;
    if (!resumed) {
      checkins?.close();
      checkins = undefined;
    }
    if (sameScope && host?.dataset.medicalWellnessTeam === "inbox" && reader?.resume(host, inboxFocus)) return reader.list;
    reader?.close();
    dispose?.();
    if (!host) return;
    const currentUser = getCurrentUser();
    const workspaceTeamId = getWorkspaceTeamId();
    const workspace = host.closest('[data-workspace-view="medical-team"]');
    const win = host.ownerDocument.defaultView;
    if (!resumed && (showCheckins || compact)) {
      checkins = mountCheckins(host, { workspace, win, getCurrentUser, getWorkspaceTeamId, getRoster, request });
    }
    if (showCheckins) return;
    if (currentUser?.role === "admin" && host.dataset.medicalWellnessTeam === "inbox") {
      reader = mountInboxReader(host, { workspace, win, getCurrentUser, getWorkspaceTeamId, getPlayer, request,
        onClose: () => { reader = undefined; },
      });
      return reader?.ready;
    }
    if (currentUser?.role !== "medical" || !host.isConnected || workspace?.hidden
      || !workspace?.classList.contains("is-active") || !win?.MutationObserver) return;
    const controller = new AbortController();
    const { signal } = controller;
    const doc = host.ownerDocument;
    const isCurrent = () => !signal.aborted && host.isConnected && workspace.classList.contains("is-active") &&
      !workspace.hidden && getWorkspaceTeamId() === workspaceTeamId &&
      getCurrentUser()?.id === currentUser.id && getCurrentUser()?.role === "medical";
    const heatmap = createMedicalWellnessHeatmap({
      document: doc,
      load: (teamId, options) => request(`/api/performance-load-plan?view=wellness-body-heatmap&teamId=${teamId}`, options),
    });
    const inbox = createMedicalWellnessInbox({
      document: doc, workspace, compact, getPlayer,
      load: (teamId, offset, signal) =>
        request(`/api/medical?view=wellness-body-inbox&teamId=${teamId}&offset=${offset}${offset ? "" : "&queue=1"}`, { signal }),
    });
    const observer = new win.MutationObserver(() => { if (!isCurrent()) clear(); });
    function clear() {
      controller.abort();
      observer.disconnect();
      heatmap.close();
      inbox.close();
      host.hidden = true;
      host.replaceChildren();
      win.removeEventListener("platform:user-change", clear);
      win.removeEventListener("pagehide", clear);
      if (dispose === clear) dispose = undefined;
    }
    dispose = clear;
    win.addEventListener("platform:user-change", clear);
    win.addEventListener("pagehide", clear);
    observer.observe(workspace, { attributes: true, attributeFilter: ["class", "hidden"], childList: true });
    if (!compact) host.setAttribute("aria-busy", "true");
    try {
      if (compact) {
        await new Promise(resolve => win.setTimeout(resolve, 320));
        if (!isCurrent()) return;
      }
      const identity = await readIdentity(getAccessToken, fetchImpl, signal);
      const teamId = resolveMedicalWellnessTeam(identity, currentUser.id, workspaceTeamId);
      if (!isCurrent() || !teamId) return clear();

      const reload = () => { if (isCurrent()) void inbox.open(teamId); };
      workspace.addEventListener("medical:review-saved", reload, { signal });
      reload();
      if (compact) return;
      const panel = doc.createElement("section");
      panel.className = "medical-wellness-team";
      const openMap = doc.createElement("button");
      openMap.type = "button";
      openMap.textContent = "Open squad map";
      openMap.addEventListener("click", () => { if (isCurrent()) void heatmap.open(teamId); });
      panel.append(inbox.element, openMap, heatmap.element);

      const settings = doc.createElement("details");
      settings.className = "medical-wellness-policy";
      settings.append(summary(doc, "Review settings"));
      const config = doc.createElement("div");
      settings.append(config);
      panel.append(settings);
      let policyRead;
      settings.addEventListener("toggle", () => {
        policyRead?.abort();
        if (!settings.open || !isCurrent()) {
          config.replaceChildren();
          return;
        }
        policyRead = new AbortController();
        const policySignal = AbortSignal.any([signal, policyRead.signal]);
        const endpoint = "/api/medical?view=wellness-body-policy";
        const status = doc.createElement("p");
        status.setAttribute("role", "status");
        config.replaceChildren(status);
        status.textContent = "Loading settings…";
        function render(policy, message = "") {
          if (!isCurrent() || policySignal.aborted) return;
          status.textContent = message;
          const form = renderMedicalWellnessPolicy(doc, policy, async next => {
            const result = await request(endpoint, { method: "PUT", signal: policySignal, body: { teamId, ...next } });
            if (result.ok !== true || !result.policy) throw new Error("Unavailable");
            render(result.policy, "Settings saved.");
            reload();
          }, status);
          config.replaceChildren(form);
        }
        void request(`${endpoint}&teamId=${teamId}`, { signal: policySignal }).then(result => {
          if (result.ok !== true || !result.policy) throw new Error("Unavailable");
          render(result.policy);
        }).catch(() => { if (!policySignal.aborted) status.textContent = "Wellness settings are unavailable for this team."; });
      });
      host.replaceChildren(panel);
      host.hidden = false;
      return inbox.list;
    } catch { clear(); }
    finally { if (!compact) host.removeAttribute("aria-busy"); }
  };
}
