const teamSeasonsPath = "/api/team-seasons";
const selectionKeyPrefix = "football-home-season-v1";
const seasonDateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
});

function cleanText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function normalizeDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return "";
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value ? value : "";
}

function normalizeSeason(season) {
  const id = cleanText(season?.id);
  const label = cleanText(season?.label);
  const startsOn = normalizeDate(season?.startsOn);
  const endsOn = normalizeDate(season?.endsOn);
  return id && label && startsOn && endsOn && startsOn <= endsOn ? { id, label, startsOn, endsOn } : null;
}

function formatDate(value) {
  return seasonDateFormat.format(new Date(`${value}T00:00:00Z`));
}

export function createHomeSeasonPicker({
  root,
  getAuthToken = () => "",
  onSelect = () => {},
  doc = root?.ownerDocument || globalThis.document,
  win = doc?.defaultView || globalThis.window,
  fetchImpl = win?.fetch?.bind(win) || globalThis.fetch,
} = {}) {
  if (!root) return { refresh() {}, reset() {} };

  root.innerHTML = `
    <details class="home-season-disclosure">
      <summary class="home-season-trigger">
        <span>Season</span>
        <strong data-home-season-current>All seasons</strong>
      </summary>
      <div class="home-season-options">
        <button type="button" data-home-season-all aria-pressed="true">All seasons</button>
        <div data-home-season-list></div>
        <p class="home-season-status" role="status" hidden></p>
        <button type="button" class="home-season-new" data-home-season-new hidden>New season</button>
      </div>
    </details>
    <div class="home-season-load-error" hidden>
      <span role="status">Could not load seasons.</span>
      <button type="button" data-home-season-retry>Retry</button>
    </div>
    <dialog class="home-season-dialog" aria-labelledby="homeSeasonDialogTitle">
      <form class="home-season-form">
        <header>
          <div>
            <h2 id="homeSeasonDialogTitle">New season</h2>
            <p data-home-season-team hidden></p>
          </div>
          <button type="button" class="home-season-close" data-home-season-dismiss aria-label="Close">&times;</button>
        </header>
        <label>Season name<input name="label" type="text" maxlength="80" required autofocus></label>
        <div class="home-season-dates">
          <label>Start date<input name="startsOn" type="date" required></label>
          <label>End date<input name="endsOn" type="date" required></label>
        </div>
        <p class="home-season-form-error" role="alert" hidden></p>
        <footer>
          <button type="button" data-home-season-dismiss>Cancel</button>
          <button type="submit" class="home-season-submit">Create season</button>
        </footer>
      </form>
    </dialog>`;

  const disclosure = root.querySelector("details");
  const trigger = disclosure.querySelector("summary");
  const currentLabel = disclosure.querySelector("[data-home-season-current]");
  const allButton = disclosure.querySelector("[data-home-season-all]");
  const seasonList = disclosure.querySelector("[data-home-season-list]");
  const status = disclosure.querySelector(".home-season-status");
  const newButton = disclosure.querySelector("[data-home-season-new]");
  const loadError = root.querySelector(".home-season-load-error");
  const retryButton = loadError.querySelector("button");
  const dialog = root.querySelector("dialog");
  const form = dialog.querySelector("form");
  const teamLabel = dialog.querySelector("[data-home-season-team]");
  const labelInput = form.elements.namedItem("label");
  const startInput = form.elements.namedItem("startsOn");
  const endInput = form.elements.namedItem("endsOn");
  const formError = dialog.querySelector(".home-season-form-error");
  const submitButton = form.querySelector("[type='submit']");
  const formControls = form.querySelectorAll("input, button");

  let userId = "";
  let scopeController = null;
  let loadPromise = null;
  let loadState = "idle";
  let team = null;
  let seasons = [];
  let selectedSeason = null;
  let canCreate = false;
  let saving = false;

  function selectionKey() {
    return `${selectionKeyPrefix}:${JSON.stringify([userId, team.id])}`;
  }

  function readSelection() {
    try {
      const id = win.localStorage.getItem(selectionKey());
      return seasons.find((season) => season.id === id) || null;
    } catch {
      return null;
    }
  }

  function saveSelection() {
    try {
      const key = selectionKey();
      if (selectedSeason) win.localStorage.setItem(key, selectedSeason.id);
      else win.localStorage.removeItem(key);
    } catch {}
  }

  function render() {
    root.hidden = !userId;
    const label = selectedSeason?.label || "All seasons";
    currentLabel.textContent = label;
    trigger.setAttribute("aria-label", `Season: ${label}`);
    allButton.setAttribute("aria-pressed", String(!selectedSeason));
    seasonList.replaceChildren(...seasons.map((season) => {
      const button = doc.createElement("button");
      const name = doc.createElement("strong");
      const range = doc.createElement("small");
      button.type = "button";
      button.dataset.homeSeasonId = season.id;
      button.setAttribute("aria-pressed", String(season.id === selectedSeason?.id));
      name.textContent = season.label;
      range.textContent = `${formatDate(season.startsOn)} – ${formatDate(season.endsOn)}`;
      button.append(name, range);
      return button;
    }));
    const message = loadState === "loading" ? "Loading seasons…" : loadState === "ready" && !seasons.length ? "No seasons yet." : "";
    status.textContent = message;
    status.hidden = !message;
    newButton.hidden = !canCreate;
    loadError.hidden = loadState !== "error";
  }

  function select(season) {
    const changed = season?.id !== selectedSeason?.id;
    selectedSeason = season;
    if (team) saveSelection();
    disclosure.open = false;
    render();
    trigger.focus();
    if (changed) onSelect(selectedSeason);
  }

  function showFormError(message = "") {
    formError.textContent = message;
    formError.hidden = !message;
  }

  function setSaving(value) {
    saving = value;
    form.setAttribute("aria-busy", String(saving));
    for (const control of formControls) control.disabled = saving;
    submitButton.textContent = saving ? "Creating…" : "Create season";
  }

  function changeScope(nextUserId) {
    scopeController?.abort();
    scopeController = nextUserId ? new AbortController() : null;
    userId = nextUserId;
    loadPromise = null;
    loadState = "idle";
    team = null;
    seasons = [];
    selectedSeason = null;
    canCreate = false;
    disclosure.open = false;
    if (dialog.open) dialog.close();
    form.reset();
    showFormError();
    setSaving(false);
    render();
  }

  async function request(method, signal, body) {
    const token = cleanText(await getAuthToken());
    if (signal.aborted) return null;
    if (!token) throw new Error("Sign in to access team seasons.");
    const headers = { Authorization: `Bearer ${token}` };
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetchImpl(teamSeasonsPath, { method, signal, headers, body: body && JSON.stringify(body) });
    const payload = await response.json().catch(() => null);
    if (!response.ok || payload?.ok !== true) {
      throw new Error(cleanText(payload?.reason).slice(0, 240) || "The season request failed. Try again.");
    }
    return payload;
  }

  function loadSeasons() {
    const signal = scopeController.signal;
    loadState = "loading";
    render();
    loadPromise = (async () => {
      try {
        const payload = await request("GET", signal);
        if (signal.aborted) return;
        const id = cleanText(payload.team?.id);
        if (!id || !Array.isArray(payload.seasons)) throw new Error("Invalid team season response.");
        team = { id, name: cleanText(payload.team.name) };
        seasons = payload.seasons.map(normalizeSeason).filter(Boolean);
        canCreate = payload.canCreate === true;
        selectedSeason = readSelection();
        loadState = "ready";
      } catch {
        if (signal.aborted) return;
        loadState = "error";
      }
      loadPromise = null;
      render();
      onSelect(selectedSeason);
    })();
    return loadPromise;
  }

  function reset() {
    changeScope("");
    onSelect(null);
  }

  function refresh(nextUserId) {
    const nextId = cleanText(nextUserId);
    if (nextId === userId) return loadPromise;
    if (!nextId) return reset();
    const previousSeason = selectedSeason;
    changeScope(nextId);
    const pending = loadSeasons();
    if (previousSeason) onSelect(null);
    return pending;
  }

  allButton.addEventListener("click", () => select(null));
  seasonList.addEventListener("click", (event) => {
    const id = event.target.closest("[data-home-season-id]")?.dataset.homeSeasonId;
    const season = seasons.find((entry) => entry.id === id);
    if (season) select(season);
  });
  retryButton.addEventListener("click", () => {
    if (loadState !== "error") return;
    trigger.focus();
    loadSeasons();
  });
  doc.addEventListener("click", (event) => {
    if (disclosure.open && !root.contains(event.target)) disclosure.open = false;
  });
  disclosure.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !disclosure.open) return;
    event.stopPropagation();
    disclosure.open = false;
    trigger.focus();
  });

  newButton.addEventListener("click", () => {
    if (!canCreate || !team) return;
    disclosure.open = false;
    teamLabel.textContent = team.name;
    teamLabel.hidden = !team.name;
    form.reset();
    showFormError();
    dialog.showModal();
  });
  for (const button of dialog.querySelectorAll("[data-home-season-dismiss]")) {
    button.addEventListener("click", () => dialog.close());
  }
  dialog.addEventListener("cancel", (event) => {
    if (saving) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    if (!dialog.open && !root.hidden) trigger.focus();
  });
  form.addEventListener("input", () => showFormError());
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saving || !canCreate || !team) return;
    const label = cleanText(labelInput.value);
    const startsOn = normalizeDate(startInput.value);
    const endsOn = normalizeDate(endInput.value);
    if (!label) {
      showFormError("Enter a season name.");
      labelInput.focus();
      return;
    }
    if (!startsOn || !endsOn || startsOn > endsOn) {
      showFormError("Enter valid dates with the end date on or after the start date.");
      endInput.focus();
      return;
    }

    const signal = scopeController.signal;
    showFormError();
    setSaving(true);
    let season;
    try {
      const payload = await request("POST", signal, { teamId: team.id, label, startsOn, endsOn });
      if (signal.aborted) return;
      season = normalizeSeason(payload.season);
      if (!season) throw new Error("The saved season could not be displayed. Reload the page to check it.");
    } catch (error) {
      if (signal.aborted) return;
      setSaving(false);
      showFormError(error?.message || "Could not create the season. Try again.");
      return;
    }
    setSaving(false);
    seasons = [season, ...seasons.filter((entry) => entry.id !== season.id)];
    dialog.close();
    select(season);
  });

  render();
  return { refresh, reset };
}
