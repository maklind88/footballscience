import { expect } from "@playwright/test";
import { installSdpAppFixture, waitForStorageHealthApp } from "./sdp-app-fixture.mjs";
import { applyCommand } from "../../src/modules/sdp/domain.mjs";
import { formatScheduleDateValue } from "../../src/modules/schedule/events.mjs";

export const staffId = "11111111-2222-4333-8444-555555555555";
const teamId = "22222222-3333-4444-8555-666666666666";
export async function setup(page) {
  const { server } = await installSdpAppFixture(page);
  const actorId = server.actor.id;
  const data = {
    ok: true, teamId, actorId, admin: true,
    staff: [
      { id: staffId, name: "QA Assistant", role: "Coach", department: "Coaching", canManage: true },
      { id: actorId, name: "QA Manager", role: "Head Coach", department: "Coaching", canManage: true },
    ],
    plans: { [staffId]: { version: 0 }, [actorId]: { version: 0 } }, library: { version: 0 },
    privateNotes: { [staffId]: { version: 0, notes: [] } },
  };
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/api/team-seasons**", route => route.fulfill({ json: { ok: true, team: { id: teamId },
    seasons: [{ id: "season", label: "Test season", startsOn: "2020-01-01", endsOn: "2040-01-01" }] } }));
  await page.route("**/api/sdp**", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: data });
    const { staffId: id, command, version } = route.request().postDataJSON();
    if (command.type === "prepare") return route.fulfill({ json: { ok: true, enabled: false } });
    const collection = command.type === "library" ? data : command.type === "private" ? data.privateNotes : data.plans;
    const key = command.type === "library" ? "library" : id;
    const document = collection[key];
    if (version !== (document?.version || 0)) return route.fulfill({ status: 409, json: { reason: "Version conflict." } });
    try {
      const result = applyCommand({ document, command, library: data.library, actorId,
        now: formatScheduleDateValue(new Date()) + "T12:00:00.000Z", staffIds: data.staff.map(s => s.id) });
      collection[key] = { ...result, version: version + 1 };
      if (command.type === "private") {
        const { id: noteId, createdAt, bookingId } = result.notes.at(-1);
        return route.fulfill({ json: { ok: true, noteId, createdAt, bookingId } });
      }
      return route.fulfill({ json: { ok: true } });
    } catch (error) {
      errors.push(error.message);
      return route.fulfill({ status: 400, json: { reason: error.message } });
    }
  });
  await page.goto("/?workspace=sdp");
  await waitForStorageHealthApp(page);
  const root = page.locator("#sdpWorkspace");
  const dialog = root.getByRole("dialog");
  const click = async (name, scope = root) => scope.getByRole("button", { name, exact: true }).click();
  const field = name => dialog.locator('[name="' + name + '"]');
  const save = async (label = "Save") => {
    // Save closes the dialog before the refreshed snapshot replaces the old view.
    const previousView = await root.locator(".sd-content").elementHandle();
    await click(label, dialog);
    await expect(dialog).toHaveCount(0);
    await previousView.waitForElementState("hidden");
    await expect(root.locator(".sd-message, .sd-recap-saved").filter({ hasText: /Saved\.|Meeting completed\.|Conversation saved/ })).toHaveCount(1);
  };
  await expect(root.getByRole("heading", { name: "Who would you like to talk to first?" })).toBeVisible();
  return { root, click, dialog, field, save, data, errors };
}
