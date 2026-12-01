import { canSharePlayerDevelopment } from "./idp-player-sharing.mjs";

const formatDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "America/New_York" });

function selectedProfile(runtime) {
  const { ui, playerDetail } = runtime.store.getState();
  return playerDetail?.profile?.playerId === ui.selectedPlayerId ? playerDetail.profile : null;
}

function feedbackCard(doc, entry) {
  const card = doc.createElement("li");
  card.className = "idp-share-preview";
  const date = doc.createElement("time");
  date.dateTime = entry.createdAt;
  date.textContent = formatDate.format(new Date(entry.createdAt));
  const message = doc.createElement("p");
  message.textContent = entry.message;
  card.append(date, message);
  return card;
}

export function handleIdpStaffPlayerFeedbackClick(event, runtime) {
  const trigger = event?.target?.closest?.("[data-idp-staff-player-feedback]");
  if (!trigger) return false;
  const profile = selectedProfile(runtime);
  if (!profile) return true;
  event.preventDefault();

  const doc = trigger.ownerDocument;
  const dialog = doc.createElement("dialog");
  dialog.className = "idp-action-dialog idp-share-dialog idp-staff-feedback-dialog";
  dialog.setAttribute("aria-labelledby", "idp-staff-feedback-title");
  dialog.innerHTML = `
    <header>
      <div>
        <h2 id="idp-staff-feedback-title">Player feedback</h2>
        <span data-player-feedback-name></span>
      </div>
      <button type="button" class="idp-dialog-close" aria-label="Close" autofocus>×</button>
    </header>
    <p class="idp-share-feedback" role="status"></p>
    <ul class="idp-staff-feedback-list" aria-label="Submitted feedback" hidden></ul>
    <button type="button" class="idp-share-record-button" data-player-feedback-retry hidden>Try again</button>
  `;
  dialog.querySelector("[data-player-feedback-name]").textContent = profile.playerName || "Selected player";
  const status = dialog.querySelector("[role=status]");
  const list = dialog.querySelector("ul");
  const retry = dialog.querySelector("[data-player-feedback-retry]");
  const coachId = runtime.context.currentUser?.id;
  const matchesContext = () => selectedProfile(runtime)?.playerId === profile.playerId
    && runtime.context.currentUser?.id === coachId
    && canSharePlayerDevelopment(runtime.context);
  const controller = new AbortController();

  async function load() {
    status.textContent = "Loading player feedback…";
    retry.hidden = true;
    try {
      const result = await runtime.api.loadStaffPlayerFeedback(profile.playerId, controller.signal);
      if (!dialog.open || !matchesContext()) return;
      list.replaceChildren(...result.feedback.map((entry) => feedbackCard(doc, entry)));
      list.hidden = !result.feedback.length;
      status.textContent = result.feedback.length ? "" : "The player hasn’t submitted feedback yet.";
    } catch {
      if (!dialog.open || !matchesContext()) return;
      status.textContent = "Could not load player feedback.";
      retry.hidden = false;
    }
  }

  const unsubscribe = runtime.store.subscribe(() => {
    if (matchesContext()) return;
    list.replaceChildren();
    dialog.close();
  });
  dialog.addEventListener("close", () => {
    controller.abort();
    unsubscribe();
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  }, { once: true });
  dialog.querySelector("[aria-label=Close]").addEventListener("click", () => dialog.close());
  retry.addEventListener("click", () => void load());
  doc.body.append(dialog);
  dialog.showModal();
  void load();
  return true;
}
