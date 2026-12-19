// Keep the insertion points from index.html. Each successful sheet replaces its
// template permanently, so a retry only downloads the sheets that failed.
const pending = new WeakMap();

function activate(template) {
  if (pending.has(template)) return pending.get(template);
  const loading = new Promise(resolve => {
    const link = template.content.querySelector("link").cloneNode();
    const timeout = setTimeout(() => finish(false), 12000);
    function finish(ok) {
      clearTimeout(timeout);
      link.onload = link.onerror = null;
      pending.delete(template);
      if (ok) template.remove();
      else link.remove();
      resolve(ok);
    }
    link.onload = () => finish(true);
    link.onerror = () => finish(false);
    template.before(link);
  });
  pending.set(template, loading);
  return loading;
}

// Keep synchronous navigation for open decks, stand-alone views and tests.
// On the first launch, wait for @imports before measuring slides or thumbnails.
export function withPresentationStyles(doc, ready) {
  const templates = doc?.head?.querySelectorAll?.("template[data-presentation-styles]");
  if (!templates?.length) {
    ready();
    return;
  }
  const loading = Promise.all(Array.from(templates, activate));
  const dialog = doc.createElement("dialog");
  dialog.className = "dashboard-meeting-loading";
  dialog.setAttribute("aria-label", "Presentation");
  const message = doc.createElement("span");
  message.setAttribute("role", "status");
  message.textContent = "Opening presentation…";
  const button = doc.createElement("button");
  button.type = "button";
  button.textContent = "Cancel";
  const dismiss = () => {
    dialog.close();
    dialog.remove();
  };
  button.onclick = dialog.oncancel = dismiss;
  dialog.append(message, button);
  doc.body.append(dialog);
  dialog.showModal();
  loading.then(results => {
    if (!dialog.open) return;
    if (!results.every(Boolean)) {
      message.textContent = "Presentation could not load. Close and try again.";
      button.textContent = "Close";
      return;
    }
    dismiss();
    ready();
  });
  return dismiss;
}
