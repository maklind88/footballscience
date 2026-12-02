const publishers = new Set(["admin", "club-admin", "team-admin", "coach"]);

export function renderPlayerPublication(playerId, focusTitle, options, escape) {
  if (!publishers.has(options.currentUser?.role) || !/north carolina courage/i.test(options.teamName || "")) return "";
  return `
    <article class="idp-legacy-publication" aria-label="Legacy player view">
      <div class="idp-legacy-publication-head">
        <strong>Legacy player view</strong>
        <button type="button" data-idp-publication-load>Load legacy view</button>
      </div>
      <p role="status" data-idp-publication-status></p>
      <form class="idp-action-form" data-idp-player-publication="${escape(playerId)}" hidden>
        <p>Once a focus is shared from its card, the player app uses card sharing.</p>
        <label>Shared focus<input name="focus" value="${escape(focusTitle || "")}" required maxlength="180"></label>
        <label>Next step<textarea name="nextStep" required maxlength="800"></textarea></label>
        <label>Coach feedback<textarea name="feedback" maxlength="1200"></textarea></label>
        <button type="submit" value="publish">Publish legacy focus</button>
        <button type="submit" value="withdraw" formnovalidate hidden>Withdraw</button>
      </form>
    </article>
  `;
}

function updateForm(form, publication) {
  form.hidden = false;
  form.dataset.revision = String(publication?.revision || 0);
  for (const name of ["focus", "nextStep", "feedback"]) {
    const field = form.elements[name];
    field.value = publication ? publication[name] || "" : field.defaultValue;
  }
  form.querySelector('[value="withdraw"]').hidden = !publication?.published;
}

export async function loadPlayerPublication(button, api) {
  if (button.disabled) return;
  const section = button.closest("article");
  const form = section.querySelector("[data-idp-player-publication]");
  const status = section.querySelector("[data-idp-publication-status]");
  button.disabled = true;
  form.hidden = true;
  status.textContent = "Loading…";
  try {
    const { publication } = await api.loadPlayerPublication(form.dataset.idpPlayerPublication);
    updateForm(form, publication);
    status.textContent = publication?.published ? "Legacy focus is published." : "No legacy focus is published.";
    button.textContent = "Reload legacy view";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

export async function savePlayerPublication(form, operation, api) {
  if (form.dataset.saving === "true") return;
  const section = form.closest("article");
  const status = section.querySelector("[data-idp-publication-status]");
  const controls = [...form.elements, section.querySelector("[data-idp-publication-load]")];
  const fields = Object.fromEntries(new FormData(form));
  form.dataset.saving = "true";
  for (const control of controls) control.disabled = true;
  status.textContent = "Saving…";
  try {
    const { publication } = await api.savePlayerPublication(form.dataset.idpPlayerPublication, {
      ...fields, operation, revision: Number(form.dataset.revision),
    });
    updateForm(form, publication);
    status.textContent = publication?.published ? "Legacy focus is published." : "Legacy focus withdrawn.";
  } catch (error) {
    status.textContent = error.message;
  } finally {
    form.dataset.saving = "false";
    for (const control of controls) control.disabled = false;
  }
}
