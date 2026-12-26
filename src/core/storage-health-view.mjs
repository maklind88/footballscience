// View-only layout. The storage controller owns access, checks and recovery.
const paths = {
  database: "M3 6c0-4.5 18-4.5 18 0s-18 4.5-18 0v12c0 4.5 18 4.5 18 0V6M3 12c0 4.5 18 4.5 18 0",
  close: "m6 6 12 12M18 6 6 18",
  history: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2",
  archive: "M3 4h18v5H3zm2 5v11h14V9m-9 4h4",
  warning: "M12 3 2 20h20ZM12 9v4m0 3v.1",
  tabs: "M3 5h18v14H3zm0 4h18m-12 0v10",
  images: "M3 4h18v16H3zm0 12 5-5 4 4 4-4 5 5M15 8h.01",
  copies: "M8 8h12v13H8zm-4 8H3V3h12v1",
  library: "M4 4v16M9 4v16m4-15 6 15",
  details: "M4 19V9m6 10V5m6 14v-7m5 7H2",
  upgrade: "M4 14v6h16v-6M12 3v12m-5-7 5-5 5 5",
};

export function storageIcon(doc, name) {
  const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
  const path = doc.createElementNS(svg.namespaceURI, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("storage-icon");
  path.setAttribute("d", paths[name]);
  svg.append(path);
  return svg;
}

export function createStorageView(doc, dialog) {
  if (!doc.querySelector("link[data-storage-health-style]")) {
    const style = doc.createElement("link");
    style.rel = "stylesheet";
    style.href = new URL("./storage-health.css", import.meta.url).href;
    style.dataset.storageHealthStyle = "";
    doc.head.append(style);
  }
  function node(tag, className, text) {
    const element = doc.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }
  const header = node("header", "storage-health-head");
  const close = node("button", "storage-close");
  close.type = "button";
  close.setAttribute("aria-label", "Close storage health");
  close.title = "Close storage health";
  close.append(storageIcon(doc, "close"));
  close.addEventListener("click", () => dialog.close());
  header.append(storageIcon(doc, "database"), node("h2", "", "Storage health"), close);
  const content = node("div", "storage-health-body");
  const status = node("p", "storage-check-status", "Checking storage...");
  status.setAttribute("role", "status");
  content.append(status);
  dialog.append(header, content);

  function message(text) {
    status.textContent = text;
    content.replaceChildren(status);
    content.scrollTop = 0;
  }
  function disclosure(label, graphic) {
    const details = node("details", "storage-disclosure");
    const summary = node("summary", "", label);
    summary.prepend(storageIcon(doc, graphic));
    details.append(summary);
    return details;
  }
  function group(label) {
    const section = node("section", "storage-info");
    section.append(node("h4", "", label));
    return section;
  }
  const alerts = node("section", "storage-alerts");
  const heading = node("h3", "", "Needs attention");
  heading.prepend(storageIcon(doc, "warning"));
  alerts.append(heading);
  const forecast = node("section", "storage-capacity");
  const history = node("section", "storage-history");
  const title = node("h3", "", "History check");
  title.prepend(storageIcon(doc, "history"));
  const archive = node("section", "storage-automatic");
  const overview = node("div", "storage-protection");
  overview.append(history, archive);
  const actions = node("section", "storage-actions");
  actions.append(node("h3", "", "Checks & recovery"));
  function tool(button, graphic, ...results) {
    const row = node("div", "storage-tool");
    button.prepend(storageIcon(doc, graphic));
    row.append(button, ...results);
    actions.append(row);
  }
  const copies = node("div", "storage-copies");
  const connection = node("div", "storage-connection");
  const technical = disclosure("Technical details", "details");
  const local = group("Browser storage");
  const library = group("Exercise Library");
  const databases = group("Saved history & databases");
  technical.append(local, library, databases);
  const upgrade = disclosure("Prepare older tabs for upgrade", "upgrade");
  function show() {
    history.append(title, status);
    content.replaceChildren(alerts, forecast, overview, connection, actions, copies, technical, upgrade);
  }
  return { close, status, message, show, alerts, forecast, history, archive, tool, copies, connection,
    local, library, databases, upgrade };
}
