export function readPlatformFormValues(form, options = {}) {
  const FormDataCtor = typeof options.FormDataCtor === "function" ? options.FormDataCtor : globalThis.FormData;
  if (typeof FormDataCtor !== "function") {
    return {};
  }
  const data = new FormDataCtor(form);
  return Object.fromEntries(Array.from(data.entries()).map(([key, value]) => [key, String(value).trim()]));
}

export function getPlatformPasswordValidationMessage(values = {}) {
  const password = String(values.password || "");
  const passwordConfirm = String(values.passwordConfirm || "");
  if (password && password.length < 6) {
    return "Password must be at least 6 characters.";
  }
  if (!password && passwordConfirm) {
    return "Enter the password first.";
  }
  if (password && password !== passwordConfirm) {
    return "Passwords do not match.";
  }
  return "";
}

export function stripPlatformPasswordConfirmation(values = {}) {
  const nextValues = { ...values };
  delete nextValues.passwordConfirm;
  return nextValues;
}
