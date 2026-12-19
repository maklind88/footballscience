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

  root.id = "homeSeasonPicker";
  root.className = "home-season-picker";
  root.innerHTML = `
    <div class="home-season-info">
      <strong>Team seasons<span data-home-season-owner></span></strong>
      <small>Your selection filters Home and search on this device.</small>
    </div>
    <details class="home-season-disclosure">
      <summary class="home-season-trigger">
        <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
          <rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M7 14h3m4 3h3"/>
        </svg>
        <span>Season</span>
        <strong data-home-season-current>All seasons</strong>
      </summary>
      <div class="home-season-options">
        <button type="button" data-home-season-all aria-pressed="true">All seasons</button>
        <div data-home-season-list></div>
        <p class="home-season-status" role="status" hidden></p>
        <div class="home-season-actions" hidden>
          <button type="button" data-home-season-rename aria-haspopup="dialog" hidden>Rename season</button>
          <button type="button" data-home-season-new aria-haspopup="dialog" hidden>New season</button>
        </div>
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

  const owner = root.querySelector("[data-home-season-owner]");
  const disclosure = root.querySelector("details");
  const trigger = disclosure.querySelector("summary");
  const currentLabel = disclosure.querySelector("[data-home-season-current]");
  const allButton = disclosure.querySelector("[data-home-season-all]");
  const seasonList = disclosure.querySelector("[data-home-season-list]");
  const status = disclosure.querySelector(".home-season-status");
  const actions = disclosure.querySelector(".home-season-actions");
  const renameButton = actions.querySelector("[data-home-season-rename]");
  const newButton = actions.querySelector("[data-home-season-new]");
  const loadError = root.querySelector(".home-season-load-error");
  const retryButton = loadError.querySelector("button");
  const dialog = root.querySelector("dialog");
  const form = dialog.querySelector("form");
  const dialogTitle = dialog.querySelector("#homeSeasonDialogTitle");
  const teamLabel = dialog.querySelector("[data-home-season-team]");
  const labelInput = form.elements.namedItem("label");
  const dateFields = form.querySelector(".home-season-dates");
  const startInput = form.elements.namedItem("startsOn");
  const endInput = form.elements.namedItem("endsOn");
  const formError = dialog.querySelector(".home-season-form-error");
  const submitButton = form.querySelector("[type='submit']");
  const formControls = form.querySelectorAll("input, button");

  let userId = "";
  let scopeKey = "";
  let scopeController = null;
  let loadPromise = null;
  let loadState = "idle";
  let team = null;
  let seasons = [];
  let selectedSeason = null;
  let seasonToRename = null;
  let canCreate = false;
  let canRename = false;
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
    owner.textContent = team?.name ? ` · ${team.name}` : "";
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
    renameButton.hidden = !canRename || !selectedSeason;
    actions.hidden = newButton.hidden && renameButton.hidden;
    loadError.hidden = loadState !== "error";
  }

  function select(season) {
    const changed = season !== selectedSeason;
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
    const renaming = Boolean(seasonToRename);
    form.setAttribute("aria-busy", String(saving));
    for (const control of formControls) control.disabled = saving;
    startInput.disabled = endInput.disabled = saving || renaming;
    submitButton.textContent = renaming
      ? (saving ? "Saving…" : "Save name")
      : (saving ? "Creating…" : "Create season");
  }

  function openSeasonDialog(season = null) {
    disclosure.open = false;
    seasonToRename = season;
    dialogTitle.textContent = season ? "Rename season" : "New season";
    teamLabel.textContent = team.name;
    teamLabel.hidden = !team.name;
    form.reset();
    dateFields.hidden = Boolean(season);
    if (season) labelInput.value = season.label;
    showFormError();
    setSaving(false);
    dialog.showModal();
    if (season) labelInput.select();
  }

  function changeScope(nextUserId, nextScope = "") {
    scopeController?.abort();
    scopeController = nextUserId ? new AbortController() : null;
    userId = nextUserId;
    scopeKey = nextScope;
    loadPromise = null;
    loadState = "idle";
    team = null;
    seasons = [];
    selectedSeason = null;
    seasonToRename = null;
    canCreate = false;
    canRename = false;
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
        canRename = payload.canRename === true;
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
    if (!userId) return;
    changeScope("");
    onSelect(null);
  }

  function refresh(nextUserId, nextScope = "") {
    const nextId = cleanText(nextUserId);
    if (nextId === userId && nextScope === scopeKey) return loadPromise;
    if (!nextId) return reset();
    const previousSeason = selectedSeason;
    changeScope(nextId, nextScope);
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
    openSeasonDialog();
  });
  renameButton.addEventListener("click", () => {
    if (!canRename || !team || !selectedSeason) return;
    openSeasonDialog(selectedSeason);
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
    const seasonId = seasonToRename?.id;
    if (saving || !team || (seasonId ? !canRename : !canCreate)) return;
    const label = cleanText(labelInput.value);
    if (!label) {
      showFormError("Enter a season name.");
      labelInput.focus();
      return;
    }

    const body = { teamId: team.id, label };
    if (seasonId) {
      if (label === seasonToRename.label) {
        dialog.close();
        return;
      }
      body.seasonId = seasonId;
    } else {
      const startsOn = normalizeDate(startInput.value);
      const endsOn = normalizeDate(endInput.value);
      if (!startsOn || !endsOn || startsOn > endsOn) {
        showFormError("Enter valid dates with the end date on or after the start date.");
        endInput.focus();
        return;
      }
      Object.assign(body, { startsOn, endsOn });
    }

    const signal = scopeController.signal;
    showFormError();
    setSaving(true);
    let season;
    try {
      const payload = await request(seasonId ? "PATCH" : "POST", signal, body);
      if (signal.aborted) return;
      season = normalizeSeason(payload.season);
      if (!season || (seasonId && season.id !== seasonId)) {
        throw new Error("The saved season could not be displayed. Reload the page to check it.");
      }
    } catch (error) {
      if (signal.aborted) return;
      setSaving(false);
      showFormError(error?.message || "Could not save the season. Try again.");
      return;
    }
    setSaving(false);
    seasons = seasonId
      ? seasons.map((entry) => entry.id === seasonId ? season : entry)
      : [season, ...seasons.filter((entry) => entry.id !== season.id)];
    dialog.close();
    select(season);
  });

  render();
  return { refresh, reset, teamFor: id => id === userId ? team?.id : undefined };
}
