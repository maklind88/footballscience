import { formatGpsValue } from "./performance-week-gps.mjs";
import { loadMetrics } from "./performance-load-plan.mjs";

const reasons = new Map([
  ["periodization","Periodization"],
  ["match","Match reference"],
  ["role","Playing role"],
  ["minutes","Expected minutes"],
  ["individual","Individual goals"],
]);

export function reasonField(compact = false) {
  return `<label class="pr-plan-select"><span>Reason for changes</span>
    <select data-pr-reason data-pr-focus="target-reason" aria-label="Reason for changes">
      <option value="">${compact ? "Reason (optional)" : "Optional · this save"}</option>
      ${[...reasons].map(([id,text]) => `<option value="${id}">${text}</option>`).join("")}
    </select></label>`;
}

export function mountTargetHistory(root, getToken, isActive) {
  const host = root.querySelector("[data-pr-target-history]");
  if (!host || !getToken) return;
  const out = host.querySelector("ol");
  const {player,activity,week} = host.dataset;
  let pending = false;
  host.ontoggle = async () => {
    if (!host.open || pending || !isActive()) return;
    pending = true;
    out.textContent = "Loading…";
    try {
      const token = await getToken();
      if (!token || !host.isConnected || !isActive()) throw new Error();
      const query = new URLSearchParams({view:"target-history",player,activity,week});
      const response = await fetch("/api/performance-load-plan?"+query,{
        headers:{Authorization:"Bearer "+token}, cache:"no-store",signal:AbortSignal.timeout(10000),
      });
      const data = await response.json();
      if (!isActive() || !host.isConnected) return;
      if (!response.ok || !data.ok || data.player !== player || data.activity !== activity ||
        data.week !== week || !Array.isArray(data.revisions)) throw new Error();
      out.replaceChildren(...data.revisions.map(item => {
        const li = document.createElement("li");
        const when = new Date(item.savedAt).toLocaleString("en-GB",{dateStyle:"medium",timeStyle:"short"});
        li.textContent = "v"+item.revision+" · "+when+" · "+(reasons.get(item.reason) || "No reason recorded");
        const values = document.createElement("small");
        values.textContent = loadMetrics.map(m => m.short+" "+formatGpsValue(item[m.key],m)).join(" · ");
        li.append(values);
        return li;
      }));
      if (!data.revisions.length) out.textContent = "No saved targets for this session.";
    } catch {
      out.textContent = "History unavailable. Close and reopen to retry.";
    } finally {
      pending = false;
    }
  };
}
