import { mountSessionWorkingRecovery } from "./session-working-recovery.mjs";
import { describeSessionDifferences } from "./session-save-protocol.mjs";
import { confirmPlatformAction } from "../../core/platform-confirm-dialog.mjs";

export async function openSessionSaveReview({ document: doc, bridge, legacy, working, allowUseLocal = true, onResolved = () => {}, canReview, returnFocus = doc.activeElement }) {
  if (!canReview() || doc.querySelector("dialog.session-save-review")) return;
  if (!doc.querySelector("[data-session-save-review-css]")) {
    const link = doc.createElement("link");
    link.rel = "stylesheet";
    link.href = new URL("./session-save-review.css", import.meta.url).href;
    link.dataset.sessionSaveReviewCss = "";
    doc.head.append(link);
  }
  const dialog = doc.createElement("dialog");
  dialog.className = "session-save-review";
  dialog.setAttribute("aria-label", "Review local saves");
  const head = doc.createElement("header");
  const title = doc.createElement("h2"); title.textContent = "Review local saves";
  const close = doc.createElement("button"); close.type = "button"; close.textContent = "Close";
  close.addEventListener("click", () => dialog.close());
  head.append(title, close);
  const hasWorkingCopy = Boolean(working?.get?.());
  const content = doc.createElement("div"); content.className = "session-save-review-content";
  const status = doc.createElement("p"); status.setAttribute("role", "status"); status.textContent = "Loading local saves...";
  content.append(status); dialog.append(head);
  mountSessionWorkingRecovery({ document: doc, host: dialog, working, canUse: canReview });
  dialog.append(content); doc.body.append(dialog);
  const onUserChange = () => { dialog.close(); };
  doc.defaultView.addEventListener("platform:user-change", onUserChange);
  dialog.addEventListener("close", () => {
    doc.defaultView.removeEventListener("platform:user-change", onUserChange);
    dialog.remove();
    if (returnFocus?.isConnected && returnFocus.ownerDocument === doc) returnFocus.focus();
  }, { once: true });
  dialog.showModal();
  let busy = false;
  dialog.addEventListener("cancel", (event) => { if (busy) event.preventDefault(); });
  async function confirmReviewChoice(trigger, title, message, confirmLabel) {
    if (busy || !canReview()) return false;
    const confirmed = await confirmPlatformAction({
      win: doc.defaultView,
      parentDialog: dialog,
      eyebrow: "Session Planner",
      title,
      message,
      confirmLabel,
      tone: "warning",
    });
    return confirmed && !busy && dialog.open && trigger.isConnected && canReview();
  }
  const text = (value) => value === undefined || value === null ? "Not present" : typeof value === "string" ? value : JSON.stringify(value, null, 2);
  async function resolveRows(rows, useLocal) {
    busy = true;
    dialog.querySelectorAll("button").forEach((item) => { item.disabled = true; });
    try {
      if (bridge.hydrate && !await bridge.hydrate({ fresh: true })) throw new Error("Central training could not be refreshed. Local copies are retained.");
      for (const row of rows) {
        if (!canReview()) throw new Error("Account or team changed.");
        const result = row.queued ? await bridge.resolveSessionSaveReview(row.change.id, useLocal, row.central) : await legacy.resolve(row, useLocal);
        if (!result.ok) throw new Error(result.reason || "Review could not be saved.");
      }
      if (!canReview()) throw new Error("Account or team changed.");
      await onResolved();
      await render();
    } catch (error) { status.textContent = error.message || "Review could not be saved."; }
    finally {
      busy = false;
      dialog.querySelectorAll("button").forEach((item) => { item.disabled = false; });
    }
  }
  async function render() {
    if (!canReview()) { dialog.close(); return; }
    if (bridge.hydrate && !await bridge.hydrate({ fresh: true })) throw new Error("Central training could not be refreshed. Local copies are retained.");
    const queued = await bridge.getSessionSaveReviews?.() || [];
    const old = await legacy.list();
    if (!canReview() || !dialog.isConnected) { dialog.close(); return; }
    content.replaceChildren(status);
    const rows = [...queued.map((row) => ({ ...row, date: row.change.date, local: row.change.after,
      differences: describeSessionDifferences(row.central, row.change.after, row.change.date), queued: true })), ...old];
    status.textContent = rows.length ? `${rows.length} local version${rows.length === 1 ? "" : "s"} to review` : hasWorkingCopy ? "No saved local versions needed review at the last check." : "No unresolved local versions.";
    if (rows.length > 1) {
      const keepCentral = doc.createElement("button");
      keepCentral.type = "button";
      keepCentral.textContent = "Keep central for all listed versions";
      keepCentral.addEventListener("click", async () => {
        if (!(await confirmReviewChoice(keepCentral, `Keep central for these ${rows.length} local versions?`,
          "Local copies will remain archived. New edits are not included.", "Keep central"))) return;
        await resolveRows(rows, false);
      });
      content.append(keepCentral);
    }
    for (const row of rows) {
      const section = doc.createElement("section");
      const heading = doc.createElement("h3"); heading.textContent = `${row.date} - ${row.local.session?.title || "Training"}`;
      const reason = doc.createElement("p");
      reason.textContent = row.queued
        ? (row.conflicts?.includes("An earlier local version needs review.")
          ? "This change depends on an earlier unresolved local version. Review that version first."
          : "A queued local edit conflicts with central training. Compare the versions before choosing.")
        : "This is a retained local recovery copy. Its differences do not by themselves prove another person edited the training.";
      section.append(heading, reason);
      for (const difference of row.differences) {
        const details = doc.createElement("details");
        const summary = doc.createElement("summary"); summary.textContent = `${difference.title} - ${difference.field}`;
        const comparison = doc.createElement("div"); comparison.className = "session-save-comparison";
        for (const [label, value] of [["Central", difference.before], ["Local", difference.after]]) {
          const column = doc.createElement("div");
          const strong = doc.createElement("strong"); strong.textContent = label;
          const pre = doc.createElement("pre"); pre.textContent = text(value);
          column.append(strong, pre); comparison.append(column);
        }
        details.append(summary, comparison); section.append(details);
      }
      const actions = doc.createElement("footer");
      const choices = [["Keep central version", false]];
      if (allowUseLocal) choices.push(["Use local version", true]);
      for (const [label, useLocal] of choices) {
        const button = doc.createElement("button"); button.type = "button"; button.textContent = label;
        button.addEventListener("click", async () => {
          if (!(await confirmReviewChoice(button, `${label} for ${row.date}?`,
            "The local copy will remain archived.", label))) return;
          await resolveRows([row], useLocal);
        });
        actions.append(button);
      }
      section.append(actions); content.append(section);
    }
  }
  try { await bridge.prepareSessionLocalReview?.(); await render(); } catch (error) { status.textContent = error.message || "Local saves could not be read."; }
}
