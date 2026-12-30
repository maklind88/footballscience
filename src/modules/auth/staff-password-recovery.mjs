const steps = {
  request: ["Forgot password?", "Enter your Staff email address. We’ll send you a one-time code to reset your password.", "Send reset code"],
  verify: ["Enter your code", "Enter your Staff email address and the 8-digit code from your reset email. Codes expire after 15 minutes.", "Verify code"],
  complete: ["Set a new password", "Use 12–72 characters. Choose a password you haven’t used before.", "Save new password"],
  expired: ["Code expired", "This code has expired or has already been used. Request a new code to continue.", "Request a new code"],
  rejected: ["Password not accepted", "This code has been used. Request a new code and choose a different password.", "Request a new code"],
  unconfirmed: ["Check your sign-in", "We couldn’t confirm the update. Try signing in with your new password before requesting another code.", "Back to sign in"],
  success: ["Password updated", "You can now sign in to Football Science with your new password.", "Back to sign in"],
};
const pending = { request: "Requesting code…", verify: "Checking code…", complete: "Saving password…" };
const offline = "You’re offline. Connect to the internet to reset your password.";

// Keep one real input for selection, paste, screen readers and OS code autofill.
// The visual cells are decorative and never contain a second copy of the code.
function bindCodeField(field) {
  const boxes = field.previousElementSibling;
  boxes.replaceChildren(...Array.from({ length: 8 }, () => document.createElement("span")));
  function position() {
    const active = Math.min(field.selectionStart ?? 0, boxes.childElementCount - 1);
    Array.from(boxes.children).forEach((box, index) => {
      box.classList.toggle("current", index === active);
      box.classList.toggle("selected", index >= field.selectionStart && index < field.selectionEnd);
    });
  }
  function update() {
    const digits = field.value.replace(/[^0-9]/g, "");
    if (digits !== field.value) {
      const cursor = field.value.slice(0, field.selectionStart).replace(/[^0-9]/g, "").length;
      field.value = digits;
      field.setSelectionRange(cursor, cursor);
    }
    position();
  }
  field.addEventListener("input", update);
  for (const event of ["focus", "click", "keyup", "select"]) field.addEventListener(event, position);
  return update;
}

function bindReveal(field, label) {
  const button = field.nextElementSibling;
  function reveal(visible) {
    field.type = visible ? "text" : "password";
    button.setAttribute("aria-label", (visible ? "Hide " : "Show ") + label);
    button.innerHTML = visible
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M9 5.5a12 12 0 0 1 3-.5c7 0 10 7 10 7a18 18 0 0 1-3 4M6 7a15 15 0 0 0-4 5s3 7 10 7c1.6 0 3.1-.4 4.5-1.1M10 10a3 3 0 0 0 4 4"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>';
  }
  button.addEventListener("click", () => reveal(field.type === "password"));
  return () => { field.value = ""; reveal(false); };
}

export function mountStaffPasswordRecovery() {
  const get = name => document.getElementById("forgotPassword" + name);
  const screen = document.getElementById("loginScreen");
  const login = document.getElementById("loginUsername");
  const form = get("Form");
  const toggle = get("Toggle");
  if (!screen || !form || !toggle || !get("Code") || form.dataset.ready) return;
  const email = get("Identifier");
  const code = get("Code");
  const password = get("New");
  const confirmation = get("Confirm");
  const submit = get("Submit");
  const updateCode = bindCodeField(code);
  const resetPassword = bindReveal(password, "new password");
  const resetConfirmation = bindReveal(confirmation, "confirmed password");
  let stage = "";
  let ticket = "";
  let active = null;

  function message(text = "", kind = "error") {
    const element = get("Message");
    element.dataset.kind = kind;
    element.textContent = text;
  }

  function clearSecrets() {
    ticket = "";
    code.value = "";
    updateCode();
    resetPassword();
    resetConfirmation();
    get("Match").textContent = "";
  }

  function setPending(action) {
    const busy = Boolean(action);
    for (const input of [email, code, password, confirmation]) input.readOnly = busy;
    for (const button of form.querySelectorAll("button")) {
      button.disabled = busy && (button !== get("Cancel") || action === "complete");
    }
    if (stage) submit.textContent = busy ? pending[action] : steps[stage][2];
    form.setAttribute("aria-busy", String(busy));
  }

  function show(next, { direct = false, token = "" } = {}) {
    clearSecrets();
    stage = next;
    const askEmail = next === "request" || direct;
    ticket = token;
    form.dataset.step = stage;
    get("Title").textContent = steps[stage][0];
    get("Summary").textContent = next === "verify" && !direct
      ? "If " + email.value + " is connected to a Staff account, you’ll receive an 8-digit code. It expires after 15 minutes."
      : steps[stage][1];
    get("EmailField").hidden = email.disabled = !askEmail;
    get("CodeField").hidden = code.disabled = next !== "verify";
    get("Fields").hidden = password.disabled = confirmation.disabled = next !== "complete";
    get("Expired").hidden = !["expired", "rejected", "unconfirmed"].includes(next);
    get("Success").hidden = next !== "success";
    get("Existing").hidden = next !== "request";
    get("Change").hidden = next !== "verify" || direct;
    get("Resend").hidden = next !== "verify";
    get("Cancel").hidden = next === "success" || next === "unconfirmed";
    setPending();
    message(!navigator.onLine && pending[next] ? offline : "");
    const focus = askEmail ? email : next === "verify" ? code : next === "complete" ? password : get("Title");
    focus.focus();
  }

  function open(direct = false) {
    if (stage || screen.hidden) return;
    screen.classList.add("is-recovering");
    toggle.setAttribute("aria-expanded", "true");
    form.hidden = false;
    email.value = login.value.includes("@") ? login.value.trim() : "";
    show(direct ? "verify" : "request", { direct });
  }

  function close({ focus = true } = {}) {
    if (!stage) return;
    active?.abort();
    active = null;
    const signIn = stage === "success" || stage === "unconfirmed";
    if (signIn) {
      login.value = email.value;
      document.getElementById("loginPassword").value = "";
      document.getElementById("loginError").hidden = true;
    }
    stage = "";
    clearSecrets();
    email.value = "";
    get("Summary").textContent = "";
    message();
    form.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
    screen.classList.remove("is-recovering");
    if (focus) (signIn ? document.getElementById("loginPassword") : toggle).focus();
  }

  function invalid(input, reason) {
    message(reason);
    input.focus();
    input.select();
  }

  function validate(action) {
    if (action !== "complete" && (!email.value || email.validity.typeMismatch)) {
      invalid(email, "Enter a valid email address.");
    } else if (action === "verify" && !/^[0-9]{8}$/.test(code.value)) {
      invalid(code, "Enter the 8 digits from your email.");
    } else if (action === "complete" && (Array.from(password.value).length < 12 || password.value.length > 72)) {
      invalid(password, "Use 12–72 characters for your new password.");
    } else if (action === "complete" && new TextEncoder().encode(password.value).length > 72) {
      invalid(password, "Use a shorter password. Accented letters and symbols can take extra space.");
    } else if (action === "complete" && password.value !== password.value.trim()) {
      invalid(password, "Remove spaces at the start or end of your password.");
    } else if (action === "complete" && password.value !== confirmation.value) {
      invalid(confirmation, "The passwords don’t match. Enter the same password twice.");
    } else return true;
    return false;
  }

  function failure(action, status) {
    if (status === 429) return message("Too many attempts. Please wait before trying again.");
    if (action === "complete" && status === 409) return show("rejected");
    if (action === "complete" && (status >= 500 || status < 300)) return show("unconfirmed");
    if (status >= 500) return message("Password reset is temporarily unavailable. Please try again.");
    if (status === 410 || (action === "complete" && [400, 401, 403].includes(status))) return show("expired");
    if (action === "verify") return invalid(code, "That code is incorrect or expired. Try again or request a new code.");
    if (action === "complete") return invalid(password, "Couldn’t update your password. Try a different password or request a new code.");
    message("Couldn’t request a reset code. Please try again.");
  }

  async function send(action) {
    if (active || !pending[action] || !validate(action)) return;
    if (!navigator.onLine) return message(offline);
    const resend = stage === "verify" && action === "request";
    const request = new AbortController();
    active = request;
    setPending(action);
    message();
    const timeout = setTimeout(() => request.abort(), 25000);
    try {
      const payload = action === "complete" ? { ticket, password: password.value }
        : action === "verify" ? { email: email.value, code: code.value } : { email: email.value };
      const response = await fetch("/api/send-reset", {
        method: "POST", headers: { "Content-Type": "application/json" },
        credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
        signal: request.signal, body: JSON.stringify({ action, ...payload }),
      });
      const data = await response.json().catch(() => null);
      if (request !== active) return;
      setPending();
      if (!response.ok || data?.ok !== true) return failure(action, response.status);
      if (action === "request") {
        show("verify");
        if (resend) message("New code requested. Use the latest email.", "success");
      } else if (action === "verify") {
        if (typeof data.ticket !== "string" || !data.ticket) return failure(action, 500);
        show("complete", { token: data.ticket });
      } else show("success");
    } catch {
      if (request === active) {
        setPending();
        if (action === "complete") show("unconfirmed");
        else message(!navigator.onLine ? offline : "Couldn’t connect. Check your connection and try again.");
      }
    } finally {
      clearTimeout(timeout);
      if (active === request) active = null;
    }
  }

  toggle.addEventListener("click", () => open());
  get("Cancel").addEventListener("click", () => close());
  get("Existing").addEventListener("click", () => show("verify", { direct: true }));
  get("Change").addEventListener("click", () => show("request"));
  get("Resend").addEventListener("click", () => send("request"));
  form.addEventListener("submit", event => {
    event.preventDefault();
    if (stage === "success" || stage === "unconfirmed") return close();
    if (stage === "expired" || stage === "rejected") return show("request");
    send(stage);
  });
  form.addEventListener("keydown", event => {
    if (event.key === "Escape") {
      event.preventDefault();
      if (!active || stage !== "complete") close();
    }
  });
  form.addEventListener("input", () => {
    if (navigator.onLine) message();
    if (stage === "verify" && code.value.length > 8) {
      code.value = "";
      updateCode();
      message("Enter only the 8 digits from your email.");
    }
    if (stage !== "complete") return;
    const same = confirmation.value === password.value;
    const match = get("Match");
    match.dataset.kind = same ? "success" : "error";
    match.textContent = !confirmation.value ? "" : same ? "Passwords match" : "Passwords don’t match";
  });
  window.addEventListener("offline", () => { if (pending[stage]) message(offline); });
  window.addEventListener("online", () => { if (get("Message").textContent === offline) message(); });
  window.addEventListener("pagehide", () => close({ focus: false }));
  let openCode = new URL(location.href).searchParams.get("recovery") === "code";
  function syncScreen(changes = []) {
    if (screen.hidden || changes.some(change => change.oldValue !== null)) close({ focus: false });
    if (!screen.hidden && openCode) {
      openCode = false;
      open(true);
    }
  }
  new MutationObserver(syncScreen).observe(screen, { attributeFilter: ["hidden"], attributeOldValue: true });
  form.dataset.ready = "true";
  toggle.disabled = false;
  syncScreen();
}
