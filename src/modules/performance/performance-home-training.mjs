import { isValidDate } from "./performance-overview.mjs";

const dayLabel = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

export function createTrainingRequest(getAuthToken, fetchImpl) {
  return async (body, signal) => {
    const token = await getAuthToken();
    if (!token) throw Object.assign(new Error("Sign in to open test training."), { status: 401 });
    const response = await fetchImpl("/api/performance-load-plan?view=home-test-training", {
      method: body ? "POST" : "GET",
      headers: { Authorization: "Bearer " + token, ...(body && { "Content-Type": "application/json" }) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || data?.ok !== true || typeof data.date !== "string" || !isValidDate(data.date)
      || data.time !== "15:00" || !Number.isSafeInteger(data.revision) || data.revision < 0
      || typeof data.shared !== "boolean" || !Array.isArray(data.blocks) || !data.blocks.length
      || !data.blocks.every(block => typeof block?.title === "string" && block.title.trim()
        && Number.isSafeInteger(block.minutes) && block.minutes > 0)
      || (body && (data.date !== body.date || data.shared !== (body.action === "share")))) {
      throw Object.assign(new Error("Test training unavailable."), { status: response.status });
    }
    return data;
  };
}

export function createTestTraining(doc, request) {
  const card = doc.createElement("section");
  card.className = "pr-panel pr-home-training";
  card.setAttribute("aria-labelledby", "pr-training-title");
  card.innerHTML = `<header class="pr-panel-head"><div>
      <h2 id="pr-training-title">FS Player test training</h2>
      <p>Only Test Spelare can see this session. The team schedule stays unchanged.</p>
    </div>
    <button type="button" class="pr-gps-test-publish" data-pr-focus="home-test-training" hidden></button>
    </header>
    <strong></strong>
    <ol></ol>
    <p class="pr-gps-test-status" role="status" aria-atomic="true"></p>`;
  const button = card.querySelector("button");
  const status = card.querySelector("[role=status]");
  const summary = card.querySelector("strong");
  const list = card.querySelector("ol");
  const controller = new AbortController();
  const { signal } = controller;
  let state;
  let busy = false;

  function render(data) {
    const total = data.blocks.reduce((minutes, block) => minutes + block.minutes, 0);
    summary.textContent = [dayLabel.format(new Date(data.date)), data.time + " ET", total + " min", "Expires at midnight ET"].join(" · ");
    list.replaceChildren(...data.blocks.map(block => {
      const item = doc.createElement("li");
      const time = doc.createElement("span");
      time.textContent = block.minutes + " min";
      item.append(block.title, time);
      return item;
    }));
    button.textContent = data.shared ? "Withdraw test training" : "Share test training";
    status.textContent = data.shared ? "Shared with Test Spelare in FS Player Home." : "Not shared.";
  }

  async function update() {
    if (busy || signal.aborted) return;
    busy = true;
    button.setAttribute("aria-disabled", "true");
    const action = state?.shared ? "withdraw" : "share";
    const body = state && { action, date: state.date, revision: state.revision };
    status.textContent = !body ? "Checking test training…" : state.shared ? "Withdrawing…" : "Sharing…";
    try {
      const data = await request(body, signal);
      if (signal.aborted) return;
      state = data;
      render(data);
      if (body?.action === "withdraw") status.textContent = "Test training withdrawn from FS Player.";
    } catch (error) {
      if (signal.aborted) return;
      state = undefined;
      if (error.status === 401 || error.status === 403) {
        card.hidden = true;
        return;
      }
      // On uncertain writes, read the current revision before offering any further action.
      summary.textContent = "";
      list.replaceChildren();
      status.textContent = error.status === 409 ? "The date or session has changed. Reload before sharing."
        : "Could not confirm the sharing status. Reload to check.";
      button.textContent = "Reload test training";
    } finally {
      busy = false;
      button.removeAttribute("aria-disabled");
      button.hidden = false;
    }
  }

  button.addEventListener("click", update);
  void update();
  return { card, dispose() { controller.abort(); card.remove(); } };
}
