import { esc } from "./performance-register-views.mjs";
import { externalIdentities, nameKey } from "./performance-external-identities.mjs";

const indexById = items => new Map(items.map(r => [r.playerId, r]));
const describe = r => r ? [r.name, ...r.aliases, ...(r.retired ? ["Historical"] : [])].join(" · ") : "Unlinked";
const identical = (a,b) => a?.name === b?.name && a?.retired === b?.retired &&
  JSON.stringify(a?.aliases) === JSON.stringify(b?.aliases);

function identityLine(player, row) {
  const name = esc(player.name);
  return `<div class="pr-pod-line pr-identity-line" data-name-row>
    <div><strong>${name}</strong><small>${esc(player.position || player.roleGroup || "Squad")}</small></div>
    <label><span>Whistle name</span><input maxlength="120" autocomplete="off" aria-label="Whistle name for ${name}" value="${esc(row?.name)}"></label>
    <label><span>Aliases</span><input autocomplete="off" aria-label="Aliases for ${name}" value="${esc(row?.aliases.join(" | "))}"></label>
    <label class="pr-identity-check"><input type="checkbox" aria-label="Historical only for ${name}" ${row?.retired ? "checked" : ""}><span>Historical only</span></label>
    <button type="button" class="pr-link" data-unlink aria-label="Unlink ${name}">Clear</button>
  </div>`;
}

function editor(ctx, saved) {
  const linked = indexById(saved.items);
  return `<div class="pr-pod-tools">
    <input type="search" placeholder="Find a name or alias" aria-label="Find a name or alias">
    <label class="pr-pod-filter"><input type="checkbox" data-unlinked> Unlinked only</label>
    <button type="button" class="pr-link" data-discard hidden>Discard changes</button>
    <button type="button" class="pr-plan-primary" data-review disabled>Review changes</button>
  </div>
  <p>Separate aliases with |. Select Historical only for retired Whistle profiles. Squad names and past sessions stay unchanged.</p>
  <div data-pod-rows>
    <div class="pr-pod-line pr-pod-columns pr-identity-line"><span>Squad</span><span>Whistle name</span><span>Aliases</span><span>Historical only</span></div>
    ${ctx.players.map(p=>identityLine(p,linked.get(p.id))).join("")}
    <p data-empty hidden>No matching players.</p>
  </div>
  <details class="pr-name-check"><summary>Check names from a Whistle session</summary>
    <p>Paste one name per line to check against saved links. This does not import GPS data.</p>
    <textarea rows="4" aria-label="Whistle session names" maxlength="61000"></textarea>
    <button type="button" class="pr-source" data-check>Check names</button>
    <div data-matches aria-live="polite"></div>
  </details>`;
}

export function mountNames(node, ctx, call, signal) {
  let saved, dirty = false, busy = false;
  const canLeave = () => !busy && (!dirty || window.confirm("Discard unsaved Whistle changes?"));
  node.innerHTML = `<div class="pr-pod-top"><div><h2>Whistle names</h2><p data-count></p></div></div>
    <div data-pod-message role="status"></div><div data-pod-content></div>`;
  const get = selector => node.querySelector(selector);
  const content = get("[data-pod-content]");
  function status(message, error=false) {
    const el = get("[data-pod-message]");
    el.setAttribute("role",error ? "alert" : "status");
    el.textContent = message;
  }
  async function run(action) {
    if (busy || signal.aborted) return;
    busy = content.inert = true;
    try {
      await action();
    } catch (e) {
      if (!signal.aborted) {
        status(e.message || "Check the Whistle links.",true);
        get("[data-pod-message]").insertAdjacentHTML("beforeend",' <button type="button" class="pr-link" data-reload>Reload</button>');
      }
    } finally {
      busy = content.inert = false;
    }
  }
  const load = () => run(async () => {
    status("Loading Whistle names…");
    const result = await call();
    if (!signal.aborted) show(result);
  });
  function show(data, message="") {
    saved = data;
    dirty = false;
    const active = data.items.filter(r => !r.retired).length;
    get("[data-count]").textContent = active + " active · " + (data.items.length-active) + " historical · " +
      (ctx.players.length-data.items.length) + " unlinked" + (data.revision ? " · Revision " + data.revision : "");
    content.innerHTML = editor(ctx,data);
    refresh();
    status(message);
  }
  function fields() {
    return [...node.querySelectorAll("[data-name-row]")].map((row,i)=>{
      const [name,aliases,retired] = row.querySelectorAll("input");
      return { row, player:ctx.players[i], name, aliases, retired };
    });
  }
  function draft() {
    return fields().flatMap(({player,name,aliases,retired}) => {
      if (!name.value.trim() && !aliases.value.trim() && !retired.checked) return [];
      return [{playerId:player.id, name:name.value.trim(), retired:retired.checked,
        aliases:aliases.value.trim() ? aliases.value.split("|").map(v=>v.trim()) : []}];
    });
  }
  function refresh(editing=false) {
    const search = nameKey(get("[type=search]").value);
    let visible = 0;
    for (const {row,player,name,aliases,retired} of fields()) {
      if (!editing) row.hidden = (get("[data-unlinked]").checked && !!name.value.trim()) ||
        ![player.name,name.value,aliases.value].some(v=>nameKey(v).includes(search));
      row.querySelector("button").disabled = !name.value && !aliases.value && !retired.checked;
      if (!row.hidden) visible++;
    }
    get("[data-empty]").hidden = !!visible;
    get("[data-discard]").hidden = !dirty;
    get("[data-review]").disabled = !dirty;
    get("[data-check]").disabled = dirty;
    if (dirty) {
      get("[data-matches]").replaceChildren();
      status("Unsaved changes");
    }
  }
  async function preview() {
    const before = indexById(saved.items);
    const next = indexById(externalIdentities(draft(),ctx.scope.players,ctx.players));
    const changed = ctx.players.filter(p=>!identical(before.get(p.id),next.get(p.id)));
    if (!changed.length) return show(saved,"No changes to save.");
    const items = changed.map(p=>next.get(p.id) || {playerId:p.id,clear:true});
    const result = await call({ mode:"preview",revision:saved.revision,items });
    if (signal.aborted) return;
    if (!result.preview || result.revision!==saved.revision) throw new Error("Reload to review the latest names.");
    const verified = indexById(result.items);
    if (changed.some(p=>!identical(next.get(p.id),verified.get(p.id)))) throw new Error("Could not verify the changes.");
    const back = document.createDocumentFragment();
    back.append(...content.childNodes);
    status("");
    content.innerHTML = `<div class="pr-pod-tools"><h3>Review Whistle names (${changed.length})</h3>
      <button type="button" data-back class="pr-link">Back to editing</button>
      <button type="button" data-save class="pr-plan-primary">Save Whistle names</button></div>
      <ul>${changed.map(p=>`<li><strong>${esc(p.name)}</strong><span>${esc(describe(before.get(p.id)))}</span>
        <span>→ ${esc(describe(verified.get(p.id)))}</span></li>`).join("")}</ul>`;
    get("[data-back]").onclick = () => { content.replaceChildren(back); refresh(); };
    get("[data-save]").onclick = () => run(async () => {
      const data = await call({mode:"save",revision:saved.revision,items});
      if (!signal.aborted) show(data,"Whistle names saved.");
    });
  }
  async function check() {
    const names = get("textarea").value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);
    const data = await call({mode:"match",names});
    if (signal.aborted) return;
    if (data.revision !== saved.revision) throw new Error("Links changed. Reload before checking names.");
    const reasons = { unmatched:"No saved link", historical:"Historical only", conflict:"Review conflict", duplicate:"Duplicate player" };
    get("[data-matches]").innerHTML = `<ul>${data.results.map(r=>`<li><strong>${esc(names[r.index])}</strong>
      <span>${esc(r.via || "Review")}</span><span>${esc(reasons[r.reason] || ctx.names.get(r.playerId))}</span></li>`).join("")}</ul>`;
  }
  content.oninput = event => {
    if (event.target.matches("textarea")) return get("[data-matches]").replaceChildren();
    const editing = !!event.target.closest("[data-name-row]");
    if (editing) dirty = true;
    refresh(editing);
  };
  node.onclick = event => {
    const button = event.target.closest("button");
    if (!button || busy) return;
    if (button.matches("[data-reload]") && canLeave()) load();
    if (button.matches("[data-discard]") && canLeave()) show(saved);
    if (button.matches("[data-review]")) run(preview);
    if (button.matches("[data-check]")) run(check);
    if (button.matches("[data-unlink]")) {
      const [name,aliases,retired] = button.closest("[data-name-row]").querySelectorAll("input");
      name.value = aliases.value = "";
      retired.checked = false;
      dirty = true;
      refresh();
    }
  };
  load();
  return { canLeave };
}
