// Private, tab-local edits only. Never write drafts into the synced workspace.
const sessions = new WeakMap();
const forms = new WeakMap();

export function attachReportSession(form, owner, scope, seed) {
  if (!owner) return;
  const key = JSON.stringify([scope, seed.recordId, seed.revisionOf, seed.comparison || null]);
  let session = sessions.get(owner);
  if (!session) {
    session = new Map();
    sessions.set(owner, session);
  }
  const banner = form.querySelector("[data-resumed-report]");
  const initial = new FormData(form);
  const saved = session.get(key);
  if (saved) {
    for (const [name, value] of saved) {
      const field = form.elements.namedItem(name);
      if (field && name !== "recordId" && name !== "revisionOf") field.value = value;
    }
    banner.hidden = false;
  }
  const clear = () => session.delete(key);
  const remember = () => {
    session.set(key, new FormData(form));
    if (session.size > 12) session.delete(session.keys().next().value);
  };
  forms.set(form, { clear, owner, scope });
  form.addEventListener("input", remember);
  form.addEventListener("change", remember);
  banner.querySelector("button").addEventListener("click", () => {
    form.reset();
    for (const [name, value] of initial) form.elements.namedItem(name).value = value;
    banner.hidden = true;
    form.dispatchEvent(new Event("change"));
    clear();
    form.elements.title.focus();
  });
}

export function ownsReportForm(form, owner, scope) {
  const session = forms.get(form);
  return !session || (session.owner === owner && session.scope === scope);
}

export function clearReportSession(form) {
  forms.get(form)?.clear();
}

export function revisionSeed(report) {
  const fields = {};
  for (const part of report.summary.split(/\s+(?=(?:Strengths|Risks \/ questions|Next step): )/)) {
    const match = part.match(/^(Assessment|Strengths|Risks \/ questions|Next step): (.+)$/);
    const key = { Assessment: "summary", Strengths: "strengths", "Risks / questions": "risks", "Next step": "nextStep" }[match?.[1]] || "summary";
    fields[key] = [fields[key], match?.[2] || part].filter(Boolean).join(" ");
  }
  return { ...report, summary: "", ...fields, revisionOf: report.id };
}

export function printSavedReport(article) {
  const doc = article.ownerDocument;
  doc.querySelector("body > .scouting-report-print")?.remove();
  const print = doc.createElement("article");
  print.className = "scouting-report-print";
  const reader = article.querySelector(".scouting-report-reader").cloneNode(true);
  reader.open = true;
  reader.querySelectorAll("details").forEach((item) => { item.open = true; });
  reader.querySelectorAll("button, svg").forEach((item) => item.remove());
  print.append(reader);
  doc.body.append(print);
  const win = doc.defaultView;
  win.addEventListener("afterprint", () => print.remove(), { once: true });
  try { win.print(); } catch (error) { print.remove(); throw error; }
}
