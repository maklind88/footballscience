import { createTestTraining } from "./performance-home-training.mjs";
import { isValidDate, shiftDate } from "./performance-overview.mjs";

const clubDate = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit",
});
const today = () => clubDate.format(new Date());
const fields = ["date", "distance", "hsr", "maxSpeed"];

function reportCard(doc) {
  const card = doc.createElement("section");
  card.className = "pr-panel pr-gps-test-report";
  card.setAttribute("aria-labelledby", "pr-gps-test-title");
  card.innerHTML = `<header class="pr-panel-head"><div>
    <h2 id="pr-gps-test-title">GPS test report</h2>
    <p>Publishes to Test Spelare’s FS Player app only.</p>
    </div></header>
    <form class="pr-gps-test-form">
      <label>Report date <input name="date" type="date" required min="1900-01-01" data-pr-focus="gps-test-date"></label>
      <label>Distance (m) <input name="distance" type="number" required min="0" max="1000000" step="any" inputmode="decimal" data-pr-focus="gps-test-distance"></label>
      <label>High-speed running (m) <input name="hsr" type="number" required min="0" max="1000000" step="any" inputmode="decimal" data-pr-focus="gps-test-hsr"></label>
      <label>Top speed (km/h) <input name="maxSpeed" type="number" required min="0" max="100" step="any" inputmode="decimal" data-pr-focus="gps-test-speed"></label>
      <button type="submit" class="pr-gps-test-publish" data-pr-focus="gps-test-publish">Publish test report</button>
    </form>
    <p class="pr-gps-test-status" role="status" aria-atomic="true"></p>`;
  return card;
}

export function createGpsTestReport({ readGpsTestReport, publishGpsTestReport, requestTestTraining }) {
  let host;
  let card;
  let training;
  let read;
  let saving;
  let checked = false;

  function reset() {
    read?.abort();
    saving?.abort();
    training?.dispose();
    training = undefined;
    card?.remove();
    if (host) host.hidden = true;
    host = card = read = saving = undefined;
    checked = false;
  }

  function showReport(report) {
    const form = card.querySelector("form");
    form.elements.date.max = today();
    for (const name of fields) form.elements[name].value = report?.[name] ?? "";
    if (!report) form.elements.date.value = shiftDate(today(), -1);
  }

  function attach() {
    host.append(card);
    if (requestTestTraining) {
      training ??= createTestTraining(host.ownerDocument, requestTestTraining);
      host.append(training.card);
    }
    host.hidden = false;
  }

  function bindCard() {
    const form = card.querySelector("form");
    const status = card.querySelector("[role=status]");
    const publish = form.querySelector("button");
    const { date, distance, hsr, maxSpeed } = form.elements;

    function setHsrValidity() {
      hsr.setCustomValidity(hsr.valueAsNumber > distance.valueAsNumber ? "High-speed running cannot exceed total distance." : "");
    }

    form.addEventListener("input", () => {
      setHsrValidity();
      if (!saving) status.textContent = "";
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (saving) return;
      date.max = today();
      setHsrValidity();
      if (!form.reportValidity() || !isValidDate(date.value)) return;

      const controller = new AbortController();
      saving = controller;
      const body = { date: date.value, distance: distance.valueAsNumber, hsr: hsr.valueAsNumber, maxSpeed: maxSpeed.valueAsNumber };
      publish.setAttribute("aria-disabled", "true");
      for (const name of fields) form.elements[name].readOnly = true;
      status.textContent = "Publishing test report…";
      try {
        const { eligible, report } = await publishGpsTestReport(body, controller.signal);
        if (controller.signal.aborted) return;
        if (!eligible) return reset();
        showReport(report);
        status.textContent = "Test report published to FS Player.";
      } catch (error) {
        if (controller.signal.aborted) return;
        if (error.status === 401 || error.status === 403) return reset();
        status.textContent = "Could not publish the test report. Try again.";
      } finally {
        if (saving === controller) {
          saving = undefined;
          publish.removeAttribute("aria-disabled");
          for (const name of fields) form.elements[name].readOnly = false;
        }
      }
    });
  }

  function mount(target, isArchived = () => false) {
    if (isArchived({ name: "Test Spelare" })) return reset();
    host = target;
    if (!host) {
      training?.dispose();
      training = undefined;
      read?.abort();
      read = undefined;
      checked = Boolean(card);
      return;
    }
    if (card) {
      if (!saving) card.querySelector('input[name="date"]').max = today();
      attach();
      return;
    }
    if (checked || read) return;
    const controller = new AbortController();
    read = controller;
    void readGpsTestReport(controller.signal).then(({ eligible, report }) => {
      if (controller.signal.aborted || !host) return;
      if (!eligible) return;
      card = reportCard(host.ownerDocument);
      showReport(report);
      bindCard();
      attach();
      if (report) card.querySelector("[role=status]").textContent = "A test report is published. Publishing again replaces it.";
    }).catch(() => {}).finally(() => {
      if (read !== controller) return;
      read = undefined;
      checked = true;
    });
  }

  return { mount, reset };
}
