const options = [
  ["default", "Default access", "Only active staff on this team can view and edit this presentation."],
  ["private", "Only me", "Only you can open and edit this presentation."],
  ["selected", "Selected staff", "Choose who can view or edit. Only you can change access."],
];

const searchKey = value => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

function accessMode({ restricted, viewerIds, editorIds = [] }) {
  if (!restricted) return "default";
  return viewerIds.length || editorIds.length ? "selected" : "private";
}

function staffRow(doc, person, selected) {
  const row = doc.createElement("div");
  row.className = "presentation-access-person";
  row.innerHTML = `<label>
    <input type="checkbox"><span aria-hidden="true"></span><strong></strong><small></small>
  </label>
  <select>
    <option value="viewer">Can view</option>
    <option value="editor">Can edit</option>
  </select>`;
  const role = String(person.role || "Staff").replace(/-/g, " ");
  row.querySelector("span").textContent = person.name.trim().split(/\s+/).slice(0, 2)
    .map(word => word[0]).join("").toUpperCase();
  row.querySelector("strong").textContent = person.name;
  row.querySelector("small").textContent = role;
  const input = row.querySelector("input");
  input.value = person.id;
  input.checked = selected.has(person.id);
  input.setAttribute("aria-label", person.name);
  const select = row.querySelector("select");
  select.setAttribute("aria-label", "Access for " + person.name);
  select.value = selected.get(person.id) || "viewer";
  select.hidden = !input.checked;
  row.dataset.search = searchKey(person.name + " " + role);
  return row;
}

export function openPresentationAccessDialog({ documentRef, meetingLabel, dateLabel, load, save, onClose }) {
  const previous = documentRef.activeElement;
  const dialog = documentRef.createElement("dialog");
  dialog.className = "presentation-access-dialog";
  dialog.setAttribute("aria-label", "Presentation access");
  dialog.setAttribute("aria-describedby", "presentationAccessMeeting");
  dialog.innerHTML = `<header>
    <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round">
      <rect x="4.5" y="10" width="15" height="11" rx="2.5"/><path d="M7.5 10V7a4.5 4.5 0 0 1 9 0v3m-4.5 4v3"/>
    </svg>
    <div><h2 tabindex="-1">Presentation access</h2><p id="presentationAccessMeeting"></p></div>
    <button type="button" data-close aria-label="Close access settings">×</button>
  </header>
  <div class="presentation-access-body">
    <fieldset hidden>
      <div class="presentation-access-modes" role="radiogroup" aria-label="Who can open this presentation?">
        ${options.map(([value, title]) => `<label><input type="radio" name="access" value="${value}"><span>${title}</span></label>`).join("")}
      </div>
      <p data-description aria-live="polite"></p>
      <section aria-label="Staff access" hidden>
        <div class="presentation-access-search">
          <input type="search" placeholder="Search staff" aria-label="Search staff" autocomplete="off">
          <span data-count aria-live="polite"></span>
        </div>
        <div class="presentation-access-people"></div>
        <p data-empty hidden>No matching staff</p>
      </section>
    </fieldset>
    <p role="alert" hidden></p>
  </div>
  <footer>
    <span role="status"></span>
    <button type="button" data-cancel>Cancel</button>
    <button type="button" data-reload hidden>Reload</button>
    <button type="button" data-save hidden>Save changes</button>
  </footer>`;
  const find = selector => dialog.querySelector(selector);
  find("#presentationAccessMeeting").textContent = [meetingLabel, dateLabel].filter(Boolean).join(" · ");
  const panel = find("fieldset");
  const staffSection = find("section");
  const people = find(".presentation-access-people");
  const search = find("input[type=search]");
  const message = find("[role=status]");
  const alert = find("[role=alert]");
  const cancel = find("[data-cancel]");
  const submit = find("[data-save]");
  const reload = find("[data-reload]");
  const mode = () => find("input[type=radio]:checked").value;
  let saved;
  let selected;
  let saving = false;

  function close() {
    if (!dialog.isConnected) return;
    dialog.close();
    dialog.remove();
    if (previous?.isConnected) previous.focus?.({ preventScroll: true });
    onClose?.();
  }

  function filterStaff() {
    const query = searchKey(search.value);
    let shown = 0;
    for (const row of people.children) {
      row.hidden = !row.dataset.search.includes(query);
      if (!row.hidden) shown++;
    }
    find("[data-empty]").hidden = shown > 0;
  }

  function update() {
    const choice = mode();
    staffSection.hidden = choice !== "selected";
    find("[data-description]").textContent = options.find(([id]) => choice === id)[2];
    const { viewerIds, editorIds } = grants();
    const count = (ids, role) => ids.length + " " + role + (ids.length === 1 ? "" : "s");
    find("[data-count]").textContent = count(viewerIds, "viewer") + " · " + count(editorIds, "editor");
    const changed = choice !== accessMode(saved) || (choice === "selected" &&
      (selected.size !== saved.viewerIds.length + (saved.editorIds?.length || 0) ||
        saved.viewerIds.some(id => selected.get(id) !== "viewer") ||
        saved.editorIds?.some(id => selected.get(id) !== "editor")));
    submit.disabled = !changed || (choice === "selected" && !selected.size);
    cancel.textContent = "Cancel";
    message.textContent = choice === "selected" && !selected.size ? "Choose at least one person." : "";
  }

  function grants() {
    const viewerIds = [], editorIds = [];
    if (mode() === "selected") {
      for (const [id, access] of selected) (access === "editor" ? editorIds : viewerIds).push(id);
    }
    return { viewerIds, editorIds };
  }

  function render(data) {
    saved = data;
    selected = new Map(data.viewerIds.map(id => [id, "viewer"]));
    for (const id of data.editorIds || []) selected.set(id, "editor");
    const staff = data.people.filter(person => person.id !== data.ownerId)
      .sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)) || a.name.localeCompare(b.name));
    people.replaceChildren(...staff.map(person => staffRow(documentRef, person, selected)));
    find("[data-empty]").textContent = staff.length ? "No matching staff" : "No staff available";
    search.value = "";
    people.scrollTop = 0;
    filterStaff();
    find(`input[type=radio][value="${accessMode(data)}"]`).checked = true;
    panel.hidden = submit.hidden = false;
    update();
  }

  async function request(change) {
    if (saving || !dialog.open) return;
    saving = Boolean(change);
    // Keep key events in the modal while its buttons are disabled.
    find("h2").focus({ preventScroll: true });
    panel.disabled = submit.disabled = true;
    cancel.disabled = find("[data-close]").disabled = saving;
    reload.hidden = alert.hidden = true;
    message.textContent = saving ? "Saving…" : "Checking access…";
    dialog.setAttribute("aria-busy", "true");
    try {
      const result = await (change ? save(change) : load());
      if (!dialog.open) return;
      render(result);
      if (change) {
        message.textContent = "Access saved";
        cancel.textContent = "Done";
      }
    } catch (error) {
      if (!dialog.open) return;
      message.textContent = "";
      alert.textContent = error?.message || "Access could not be confirmed. Reload and try again.";
      alert.hidden = reload.hidden = false;
      alert.scrollIntoView({ block: "nearest" });
    } finally {
      saving = false;
      dialog.removeAttribute("aria-busy");
      cancel.disabled = find("[data-close]").disabled = false;
      panel.disabled = !alert.hidden;
      if (dialog.open && (change || documentRef.activeElement === find("h2"))) {
        const target = !alert.hidden ? reload : change ? cancel : find("input[type=radio]:checked");
        target?.focus({ preventScroll: true });
      }
    }
  }

  panel.addEventListener("change", event => {
    const row = event.target.closest(".presentation-access-person");
    if (row) {
      const input = row.querySelector("input");
      const select = row.querySelector("select");
      select.hidden = !input.checked;
      if (input.checked) selected.set(input.value, select.value);
      else {
        selected.delete(input.value);
        select.value = "viewer";
      }
    } else if (event.target.type !== "radio") return;
    update();
  });
  search.addEventListener("input", filterStaff);
  submit.addEventListener("click", () => {
    if (!saved || submit.disabled) return;
    request({ revision: saved.revision, restricted: mode() !== "default", ...grants() });
  });
  reload.addEventListener("click", () => request());
  cancel.addEventListener("click", close);
  find("[data-close]").addEventListener("click", close);
  dialog.addEventListener("keydown", event => {
    event.stopPropagation();
    if (event.key !== "Escape") return;
    event.preventDefault();
    if (!saving) close();
  });
  dialog.addEventListener("cancel", event => {
    event.preventDefault();
    if (!saving) close();
  });
  documentRef.body.append(dialog);
  dialog.showModal();
  request();
  return close;
}
