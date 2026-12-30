import { expect, test } from "@playwright/test";
import {
  getPlatformPasswordValidationMessage,
  readPlatformFormValues,
  stripPlatformPasswordConfirmation,
} from "../src/modules/platform/form-helpers.mjs";

class MockFormData {
  constructor(form) {
    this.form = form;
  }

  entries() {
    return this.form.entries;
  }
}

test("Platform form helpers normalize form values without owning submit behavior", () => {
  const values = readPlatformFormValues(
    {
      entries: [
        ["firstName", " Mak "],
        ["email", " mak@example.com "],
      ],
    },
    { FormDataCtor: MockFormData }
  );

  expect(values).toEqual({
    firstName: "Mak",
    email: "mak@example.com",
  });
});

test("Platform form helpers validate password confirmation without writing users", () => {
  expect(getPlatformPasswordValidationMessage({ password: "short", passwordConfirm: "short" })).toBe(
    "Password must be at least 6 characters."
  );
  expect(getPlatformPasswordValidationMessage({ passwordConfirm: "secret123" })).toBe("Enter the password first.");
  expect(getPlatformPasswordValidationMessage({ password: "secret123", passwordConfirm: "other123" })).toBe(
    "Passwords do not match."
  );
  expect(getPlatformPasswordValidationMessage({ password: "secret123", passwordConfirm: "secret123" })).toBe("");
});

test("Platform form helpers remove confirmation-only values", () => {
  expect(stripPlatformPasswordConfirmation({ username: "mak", passwordConfirm: "secret123" })).toEqual({
    username: "mak",
  });
});

test("Platform forms cannot prepare password-bearing emails or status messages", async () => {
  const helpers = await import("../src/modules/platform/form-helpers.mjs");
  expect(helpers).not.toHaveProperty("buildPlatformUserCredentialMessage");
  expect(helpers).not.toHaveProperty("buildPlatformTemporaryLoginMessage");
});
