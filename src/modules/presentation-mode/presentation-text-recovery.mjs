// Render only local edit state. Never infer server sync from a local read-back.
export function renderPresentationTextStatus(root, label, tone = "", compare = null, expanded = false) {
  const brand = root?.querySelector?.(".presentation-control-brand > div");
  if (!brand) return;
  let status = brand.querySelector("[data-presentation-text-status]");
  if (!label) { status?.remove(); return; }
  if (!status) {
    status = brand.ownerDocument.createElement("span");
    status.setAttribute("data-presentation-text-status", "");
    status.setAttribute("role", "status");
    brand.append(status);
  }
  if (compare) {
    const button = status.querySelector("button") || brand.ownerDocument.createElement("button");
    button.type = "button";
    button.title = "Compare text versions";
    button.setAttribute("aria-expanded", String(expanded));
    button.onclick = compare;
    if (button.textContent !== label) button.textContent = label;
    if (!button.parentNode) status.replaceChildren(button);
  } else if (status.textContent !== label || status.firstElementChild) status.textContent = label;
  status.dataset.tone = tone;
}

export function renderPresentationRecovery({ root, documentRef, issues, choice, storageFailed, onAction, onUndo }) {
  const previous = root.querySelector("[data-presentation-draft-recovery], [data-presentation-undo-choice]");
  if (!issues.length && !choice) { previous?.remove(); return; }
  // Keep focus and the user's copy selection across unrelated flushes.
  const signature = JSON.stringify([storageFailed, choice, issues.map(({ draft, saved, status }) => [draft, saved, status])]);
  if (previous?.dataset.recoverySignature === signature) return;
  previous?.remove();
  const node = (tag, label = "") => {
    const el = documentRef.createElement(tag);
    el.textContent = label;
    return el;
  };
  const action = (label, run) => {
    const button = node("button", label);
    button.type = "button";
    button.addEventListener("click", () => { if (root.contains(panel)) run(); });
    return button;
  };
  const panel = node("aside");
  panel.className = "presentation-draft-recovery";
  panel.dataset.recoverySignature = signature;
  panel.setAttribute(issues.length ? "data-presentation-draft-recovery" : "data-presentation-undo-choice", "");
  panel.setAttribute("aria-label", "Text recovery");
  if (choice) {
    const notice = node("div");
    notice.className = "presentation-draft-choice";
    notice.append(node("span", choice.missing ? "Draft discarded" : "Saved text kept"), action("Undo choice", onUndo));
    panel.append(notice);
  }
  for (const issue of issues) {
    const { title, draft, saved, status } = issue;
    const group = node("section");
    const history = status === "history";
    const message = node("p", storageFailed ? "Browser recovery storage is unavailable. Copy your text before leaving."
      : status === "missing" ? "The text box is missing."
      : status === "retry" ? "Could not restore the box. Your draft is still here."
      : status === "conflict" ? "Saved text changed. Choose which version to keep."
      : "Could not save the exact text. Your draft is still here.");
    message.setAttribute("role", "status");
    group.append(node("strong", title));
    if (!history || storageFailed) group.append(message);
    const versions = node("div");
    versions.className = "presentation-draft-versions";
    group.append(versions);
    const version = (label, value, attribute) => {
      const field = node("label", label);
      const preview = node("textarea");
      preview.readOnly = true;
      preview.value = value;
      preview.placeholder = "Empty text";
      preview.setAttribute(attribute, "");
      preview.setAttribute("aria-label", label + " · " + title);
      field.append(preview);
      versions.append(field);
    };
    version(history ? "Before edit" : "Your draft", history ? draft.baseValue : draft.value, "data-presentation-recovered-text");
    if (saved.exists || saved.value) {
      version(history ? "Current text" : saved.exists ? "Saved text" : "Last text from this box", saved.value, "data-presentation-stored-text");
    }
    if (history) {
      group.append(action("Restore previous text", () => onAction(issue, "previous")),
        action("Done", () => onAction(issue, "close")));
    } else if (saved.exists) {
      group.append(action("Use my draft", () => onAction(issue, "use")),
        action("Keep saved text", () => onAction(issue, "keep")));
    } else if (status === "missing" || status === "retry") {
      group.append(action("Restore as new text box", () => onAction(issue, "restore")),
        action("Discard draft", () => onAction(issue, "discard")));
    }
    panel.append(group);
  }
  root.append(panel);
}
