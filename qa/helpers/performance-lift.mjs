import { expect } from "@playwright/test";
import { weekDates } from "../../src/modules/performance/performance-overview.mjs";

export const today = "2026-11-25";
export const players = [{ id: "one", name: "Alex Example" }, { id: "two", name: "Blair Example" }];
export const button = (root, name) => root.getByRole("button", { name, exact: typeof name === "string" });

// Performance Room itself remains behind the verified owner preview gate.
export async function openRoom(page, { role = "admin", deepLink = true, standalone = false, entries = {}, roster = players, board = false, sessions: initial = [] } = {}) {
  const mock = { calls: [], writes: [], sessions: initial, library: [], programReads: [], otherPerformanceRequests: [] };
  const user = {
    id: "qa-lift-user", email: "qa-lift@footballscience.test",
    user_metadata: { firstName: "QA", lastName: "Lift", username: "qa.lift" },
    app_metadata: { role, status: "active", teamId: "team-north-carolina-courage" },
  };
  await page.clock.setFixedTime(new Date(today + "T15:00:00Z"));
  await page.addInitScript(() => { window.__footballScienceQaForceCentralState = true; });
  await page.route("**/npm/@supabase/supabase-js@2/**", route => route.fulfill({ contentType: "text/javascript", body: `
    const session = ${JSON.stringify({ access_token: "qa-lift-token", user })};
    window.supabase = { createClient: () => ({ auth: {
      getSession: async () => ({ data: { session }, error: null }),
      refreshSession: async () => ({ data: { session }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    } }) };` }));
  await page.route("**/api/client-config", route => route.fulfill({ json: {
    ok: true, url: "https://qa.supabase.co", anonKey: "qa-public-key", hasServiceRoleKey: true,
  } }));
  await page.route("**/api/admin-users**", route => route.fulfill({ json: {
    ok: true, user, users: [user], canPreviewWorkspaces: role === "admin",
  } }));
  await page.route("**/api/presence**", route => route.fulfill({ json: { ok: true, entries: [] } }));
  await page.route("**/api/app-state**", route => {
    const keys = (new URL(route.request().url()).searchParams.get("keys") || "").split(",");
    const present = keys.filter(key => key in entries);
    return route.fulfill({ json: {
      ok: true, entries: Object.fromEntries(present.map(key => [key, JSON.stringify(entries[key])])),
      metadata: Object.fromEntries(present.map(key => [key, { revision: 1 }])),
      absentKeys: keys.filter(key => !(key in entries)),
    } });
  });
  await page.route("**/api/performance-load-plan**", route => {
    const request = route.request();
    const params = new URL(request.url()).searchParams;
    const week = params.get("week");
    if (params.get("view") !== "lift") {
      mock.otherPerformanceRequests.push(request.url());
      return route.fulfill({ json: { ok: true, week, canEdit: false, records: [], activities: [], players, wellness: [] } });
    }
    expect(request.headers().authorization).toBe("Bearer qa-lift-token");
    const program = params.get("program");
    if (program) {
      mock.programReads.push(program);
      if (mock.denied) return route.fulfill({ status: 403, json: { ok: false } });
      return route.fulfill({ json: program === "list" ? { ok: true,
        programs: mock.library.map(p => ({ id: p.id, title: p.title, names: p.exercises.map(row => row.name) })) }
        : { ok: true, program: mock.library.find(p => p.id === program) } });
    }
    mock.calls.push(week);
    if (request.method() === "POST") {
      const body = request.postDataJSON();
      if (body.action === "save-program") {
        expect(Object.keys(body).sort()).toEqual(["action", "exercises", "title"]);
        if (mock.library.some(p => p.title === body.title)) {
          return route.fulfill({ status: 409, json: { ok: false, reason: "This program name is taken." } });
        }
        const id = "template-" + mock.library.length;
        mock.library.push({ ...body, id });
        return route.fulfill({ json: { ok: true, title: body.title, id } });
      }
      if (["upload", "media", "program-upload", "program-media"].includes(body.action)) {
        (mock.media ||= []).push(body);
        const kind = body.mime?.split("/")[0] || "image";
        return route.fulfill({ json: { ok: true, kind, media: { kind, id: "fbdc4d2d-4af0-48c3-90ed-f950cebfd016" },
          url: "https://qa.supabase.co/storage/v1/object/" + body.action } });
      }
      mock.writes.push(body);
      const { playerId, day, revision, action } = body;
      const previous = mock.sessions.find(item => item.playerId === playerId && item.day === day);
      if (mock.conflict || revision !== (previous?.revision ?? 0)) {
        return route.fulfill({ status: 409, json: { ok: false, reason: "Refresh before trying again." } });
      }
      const { title, note, exercises } = ["archive", "withdraw"].includes(action) ? previous : body;
      mock.sessions = mock.sessions.filter(item => item !== previous);
      mock.sessions.push({
        title, day, note, playerId, revision: revision + 1, status: { draft: "draft", publish: "published", withdraw: "withdrawn", archive: "archived" }[action],
        exercises: exercises.map(row => ({ done: false, ...row })),
      });
    }
    const sessions = mock.sessions.filter(item => weekDates(item.day)[0] === week);
    return route.fulfill({ json: { ok: true, today, week, players: roster, sessions } });
  });
  const url = standalone ? "/?workspace=lift&performancePlayer=two&performanceDate=2026-11-26"
    : "/?workspace=performance-room" + (deepLink ? "&performancePlan=lift" : "");
  await page.goto(url, { waitUntil: "domcontentloaded" });
  const room = page.locator("#performanceWorkspace");
  const lift = room.locator(".pr-lift");
  if (role === "coach") await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  else if (standalone) await expect(lift).toBeVisible();
  else await expect(room.getByRole("heading", { name: "Performance Room" })).toBeVisible();
  if (role !== "coach" && !standalone && deepLink && !board) await lift.locator("[data-lift-action=open]").first().click();
  return { mock, room, lift };
}

export async function exercise(root, name) {
  await root.getByLabel("Exercise", { exact: true }).fill(name);
  await root.getByLabel("Sets").fill("3");
  await root.getByLabel("Reps").fill("8");
}
