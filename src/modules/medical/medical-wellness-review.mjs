import { reportDate, uuidPattern } from "./medical-wellness-body-report-model.mjs";

const states = { acknowledged: "Acknowledged", reviewed: "Reviewed", "follow-up": "Follow-up scheduled" };
const actions = { acknowledge: "Acknowledge report", review: "Mark reviewed", "follow-up": "Schedule follow-up for me" };
const caseTypes = {
  injury: "Injury", illness: "Illness", "load-management": "Load management", "return-to-play": "Return to play", other: "Medical case",
};
const dateTime = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York",
});
const calendarDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" });

export function createMedicalWellnessReviewRequest({ getAccessToken, fetchImpl = globalThis.fetch }) {
  return async ({ teamId, playerId, date, signal, body }) => {
    const token = await getAccessToken();
    if (typeof token !== "string" || !/^[A-Za-z0-9._~-]{1,8192}$/.test(token)) {
      throw Object.assign(new Error("Medical sign-in required"), { status: 401 });
    }
    signal.throwIfAborted();
    const query = new URLSearchParams({ view: "wellness-body-review", teamId, player: playerId, date });
    const response = await fetchImpl(`/api/medical?${query}`, {
      method: body ? "POST" : "GET", cache: "no-store", redirect: "error", credentials: "same-origin",
      referrerPolicy: "no-referrer", signal,
      headers: {
        Accept: "application/json", Authorization: `Bearer ${token}`,
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get("Content-Type") || "")) {
      throw Object.assign(new Error("Medical review is unavailable"), { status: response.status });
    }
    return response.json();
  };
}

function readReviewReceipt(result, write) {
  if (result?.ok !== true) throw new Error("Invalid Medical review receipt");
  const { review, caseOptions, planOptions } = result;
  const validCase = (entry) => typeof entry?.id === "string" && uuidPattern.test(entry.id)
    && Object.hasOwn(caseTypes, entry.caseType) && reportDate(entry.openedOn);
  const validPlan = (entry) => typeof entry?.id === "string" && uuidPattern.test(entry.id) && reportDate(entry.startsOn)
    && reportDate(entry.endsOn) && entry.startsOn <= entry.endsOn;
  const validOptions = (options, validate) => Array.isArray(options) && options.length <= 20 && options.every(validate);
  if (!validOptions(caseOptions, validCase) || !validOptions(planOptions, validPlan)) {
    throw new Error("Invalid Medical link options");
  }
  if (review === null && !write) return { review, caseOptions, planOptions };
  if (!review || !Object.hasOwn(states, review.status) || !Number.isInteger(review.revision) || review.revision < 1
    || typeof review.updatedAt !== "string" || !Number.isFinite(Date.parse(review.updatedAt))
    || (review.note !== undefined && (typeof review.note !== "string" || Array.from(review.note).length > 1200))
    || (review.medicalCase !== undefined && !validCase(review.medicalCase))
    || (review.medicalPlan !== undefined && !validPlan(review.medicalPlan))
    || (review.status === "follow-up" && !reportDate(review.followUpOn))) throw new Error("Invalid Medical review receipt");
  return { review, caseOptions, planOptions };
}

export function createMedicalWellnessReviewPanel(doc, { request, signal }) {
  function node(tag, text) {
    const element = doc.createElement(tag);
    if (text !== undefined) element.textContent = text;
    return element;
  }
  function label(text, control) {
    const wrapper = node("label");
    wrapper.className = "medical-wellness-field";
    wrapper.append(node("span", text), control);
    return wrapper;
  }

  const panel = node("details");
  panel.className = "medical-wellness-review";
  const message = node("p");
  message.setAttribute("role", "status");
  const receipt = node("p");
  const retry = node("button", "Load review again");
  retry.type = "button";
  retry.className = "medical-wellness-reset";
  retry.hidden = true;
  const form = node("form");
  form.hidden = true;
  const fields = node("fieldset");
  const action = node("select");
  action.required = true;
  for (const [value, text] of [["", "Choose an action"], ...Object.entries(actions)]) {
    const option = node("option", text);
    option.value = value;
    action.append(option);
  }
  const acknowledge = action.children[1];
  const note = node("textarea");
  note.rows = 3;
  note.maxLength = 1200;
  const linkedCase = node("select");
  const caseLabel = label("Link to existing Medical case", linkedCase);
  const linkedPlan = node("select");
  const planLabel = label("Link to existing Medical plan", linkedPlan);
  const followUp = node("input");
  followUp.type = "date";
  const followUpLabel = label("Follow-up date", followUp);
  const submit = node("button", "Save Medical review");
  submit.type = "submit";
  submit.className = "medical-wellness-reset";
  fields.append(label("Medical action", action), label("Staff note", note), caseLabel, planLabel, followUpLabel, submit);
  form.append(fields);
  panel.append(node("summary", "Medical review"), receipt, message, retry, form);

  let current;
  let loading = false;

  function syncAction() {
    followUpLabel.hidden = action.value !== "follow-up";
    followUp.required = !followUpLabel.hidden;
    submit.disabled = !action.value;
  }

  function showLinks(control, wrapper, candidates, selected, blankLabel, describe) {
    const options = new Map(candidates.map((item) => [item.id, item]));
    if (selected) options.set(selected.id, selected);
    const empty = node("option", blankLabel);
    empty.value = "";
    const choices = [...options.values()].map((item) => {
      const option = node("option", describe(item));
      option.value = item.id;
      return option;
    });
    control.replaceChildren(empty, ...choices);
    control.value = selected?.id ?? "";
    wrapper.hidden = !choices.length;
  }

  const formatDate = (value) => calendarDate.format(new Date(`${value}T00:00:00Z`));
  function showReview({ review, caseOptions, planOptions }) {
    current = review;
    form.hidden = false;
    retry.hidden = true;
    action.value = "";
    note.value = review?.note ?? "";
    showLinks(linkedCase, caseLabel, caseOptions, review?.medicalCase, "No linked Medical case",
      (item) => `${caseTypes[item.caseType]} · Opened ${formatDate(item.openedOn)}`);
    showLinks(linkedPlan, planLabel, planOptions, review?.medicalPlan, "No linked Medical plan",
      (item) => `Medical plan · ${formatDate(item.startsOn)} – ${formatDate(item.endsOn)}`);
    followUp.value = review?.followUpOn ?? "";
    acknowledge.disabled = review?.status === "reviewed" || review?.status === "follow-up";
    receipt.textContent = review
      ? `${states[review.status]} · ${dateTime.format(new Date(review.updatedAt))} ET`
      : "Waiting for Medical review.";
    if (review?.followUpOn) {
      const due = node("span", ` · Follow-up ${review.followUpOn}`);
      receipt.append(due);
    }
    syncAction();
  }

  async function load(body) {
    if (loading || signal.aborted) return;
    loading = true;
    fields.disabled = true;
    retry.hidden = true;
    message.textContent = body ? "Saving Medical review…" : "Loading Medical review…";
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
    let saved = false;
    try {
      const response = await request({ signal: requestSignal, body });
      if (signal.aborted) return;
      requestSignal.throwIfAborted();
      showReview(readReviewReceipt(response, Boolean(body)));
      saved = Boolean(body);
      message.textContent = body ? "Medical review saved." : "";
    } catch (error) {
      if (signal.aborted) return;
      if ([401, 403, 404].includes(error?.status)) {
        current = undefined;
        form.hidden = true;
        note.value = "";
        receipt.textContent = "";
        message.textContent = "Medical review is unavailable for this report.";
      } else if (error?.status === 409) {
        submit.disabled = true;
        current = undefined;
        retry.hidden = false;
        message.textContent = "This review changed. Load the saved review before saving again.";
      } else {
        retry.hidden = current !== undefined;
        message.textContent = body ? "Medical review could not be saved. Try again." : "Medical review could not be loaded.";
      }
    } finally {
      loading = false;
      fields.disabled = false;
    }
    if (saved && doc.defaultView?.CustomEvent) {
      panel.dispatchEvent(new doc.defaultView.CustomEvent("medical:review-saved", { bubbles: true }));
    }
  }

  panel.addEventListener("toggle", () => {
    if (panel.open && current === undefined) void load();
  });
  retry.addEventListener("click", () => { void load(); });
  action.addEventListener("change", syncAction);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!Object.hasOwn(actions, action.value) || current === undefined || submit.disabled || !form.reportValidity()) return;
    void load({
      action: action.value, expectedRevision: current?.revision ?? 0, note: note.value,
      ...(action.value === "follow-up" ? { followUpOn: followUp.value } : {}),
      ...((linkedCase.value || null) !== (current?.medicalCase?.id ?? null) ? { medicalCaseId: linkedCase.value || null } : {}),
      ...((linkedPlan.value || null) !== (current?.medicalPlan?.id ?? null) ? { medicalPlanId: linkedPlan.value || null } : {}),
    });
  });
  return panel;
}
