import { setIdpBoardToolGroup } from "../idp/idp-board-toolbox.mjs";

// Keep the original command nodes so IDP's selection, permissions and history stay in sync.
export function arrangeMedicalFieldTools(host, win, signal) {
  const layout = host.querySelector(".session-tacticalboard-layout");
  const toolbox = layout.querySelector(".session-tacticalboard-toolbox");
  const commands = toolbox.querySelector(".idp-board-quick-actions");
  const tabs = toolbox.querySelector(".idp-board-tool-tabs");
  const view = toolbox.querySelector(".idp-board-view-actions");
  const settings = view.querySelector(".idp-board-settings-menu");
  const inspector = settings.querySelector(".session-tacticalboard-inspector");
  const actions = inspector.querySelector(".session-tacticalboard-actions");
  const clipboard = [...actions.querySelectorAll("[data-session-copy-tactical-selected], [data-session-paste-tactical-clipboard]")];
  const remove = commands.querySelector("[data-session-delete-tactical-selected]");
  const summary = settings.querySelector("summary");
  summary.title = summary.textContent;
  summary.setAttribute("aria-label", summary.textContent);
  for (const button of commands.querySelectorAll("button")) button.replaceChildren();
  for (const button of toolbox.querySelectorAll('[data-session-tactical-tool$="-player"]')) {
    button.title = button.querySelector(".session-tactical-tool-label").textContent + " player";
  }

  const groups = [...tabs.querySelectorAll("[data-idp-board-tool-group]")].map(tab => {
    const panel = toolbox.querySelector("#" + tab.getAttribute("aria-controls"));
    const heading = host.ownerDocument.createElement("h3");
    heading.id = panel.id + "-heading";
    heading.className = "medical-field-group-title";
    heading.textContent = tab.textContent;
    panel.before(heading);
    return { tab, panel, heading };
  });

  // At smaller widths restore the shared tabbed palette, keeping the active tool in view.
  const wide = win.matchMedia("(min-width: 860px)");
  function arrange() {
    const expanded = wide.matches;
    layout.classList.toggle("medical-field-expanded", expanded);
    tabs.hidden = settings.hidden = expanded;
    settings.open = false;
    for (const { tab, panel, heading } of groups) {
      heading.hidden = !expanded;
      panel.setAttribute("role", expanded ? "group" : "tabpanel");
      panel.setAttribute("aria-labelledby", expanded ? heading.id : tab.id);
      if (expanded) panel.hidden = false;
    }
    if (expanded) {
      remove.before(...clipboard);
      layout.append(view);
      view.append(inspector);
    } else {
      actions.prepend(...clipboard);
      settings.append(inspector);
      toolbox.append(view);
      const activePanel = toolbox.querySelector('[data-session-tactical-tool][aria-pressed="true"]')?.closest("[data-idp-board-tool-panel]");
      setIdpBoardToolGroup(toolbox, activePanel?.dataset.idpBoardToolPanel || "players");
    }
  }
  arrange();
  wide.addEventListener("change", arrange, { signal });
}
