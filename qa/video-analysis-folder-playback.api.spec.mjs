import { expect, test } from "@playwright/test";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { configureFolder, digest, locateVideo, readFolder } from "../desktop/local-video-app/local-video-server/video-folder.mjs";
import { createLocalVideoServer } from "../desktop/local-video-app/local-video-server/server.mjs";

const { localPlaybackTicket } = createRequire(import.meta.url)("../api/_lib/video-analysis-local-playback.js");
const origin = "https://footballscience.xyz";
const actor = { id: randomUUID(), clubId: "club", teamId: "team" };
const ids = { matchId: randomUUID(), videoId: randomUUID() };
const name = "Example - 1.mp4";

test("One paired folder serves three independent clients after rename and refuses other users and files", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fs-playback-"));
  const original = path.join(dir, "Games");
  const renamed = path.join(dir, "Videos");
  const folderConfig = path.join(dir, "folder.json");
  const server = createLocalVideoServer({ engine: {}, folderConfig });
  try {
    await fs.mkdir(original);
    const source = path.join(original, name);
    await fs.writeFile(source, "0123456789");
    const stat = await fs.stat(source);
    const identifier = "local-video-" + digest([name, stat.size, Math.floor(stat.mtimeMs), "video/mp4"].join("|")).slice(0, 40);
    await configureFolder("add", original, folderConfig);
    const address = await server.listen(0);
    const base = "http://127.0.0.1:" + address.port;
    const start = () => fetch(base + "/session", { method: "POST", headers: { origin } }).then(r => r.json());
    const issue = async (client, who = actor) => {
      const { payload } = await localPlaybackTicket({ ...ids, ...client.folderPlayback }, who, {
        staff: async () => true, readSecret: () => "test-only",
        select: async (table, params) => {
          expect(table).toBe("video_videos");
          expect(Object.fromEntries(params)).toMatchObject({ id: "eq." + ids.videoId, match_id: "eq." + ids.matchId,
            status: "eq.active", team_id: "eq." + who.teamId, organization_id: "eq." + who.clubId });
          return { ok: true, payload: [{ local_video_identifier: identifier }] };
        },
      });
      return payload;
    };
    const open = (client, proof) => fetch(base + "/folder/playback", {
      method: "POST", headers: { origin, "x-football-science-session": client.sessionToken }, body: JSON.stringify(proof),
    });
    const first = await start();
    const ticket = await issue(first);
    const { pairing } = await (await open(first, ticket)).json();
    expect(pairing).toMatch(/^[a-f0-9]{32}$/);
    await configureFolder("approve", pairing, folderConfig);
    await fs.rename(original, renamed);
    await fs.mkdir(original);
    await fs.writeFile(source, "other file");
    await fs.symlink(source, path.join(renamed, "wrong.mp4"));
    const urls = [];
    for (let i = 0; i < 3; i++) {
      const client = await start();
      expect((await open(client, ticket)).status).toBe(404);
      const response = await open(client, await issue(client));
      expect(response.status).toBe(200);
      const result = await response.json();
      expect(JSON.stringify(result)).not.toContain(dir);
      expect(result.identifier).toBe(identifier);
      urls.push(base + "/folder/" + result.id + "/video?access=" + result.access);
    }
    for (const url of urls) {
      const res = await fetch(url, { headers: { origin, range: "bytes=3-6" } });
      expect(res.status).toBe(206);
      expect(await res.text()).toBe("3456");
    }
    expect((await fetch(urls[0].split("?")[0])).status).toBe(404);
    expect((await fetch(urls[0], { headers: { origin: "http://localhost:4321" } })).status).not.toBe(200);
    expect((await open(first, await issue(first, { ...actor, id: randomUUID() }))).status).toBe(404);
    expect((await open(first, await issue(first, { ...actor, teamId: "another" }))).status).toBe(404);
    expect((await open(first, { ...ticket, ticket: ticket.ticket + " " })).status).toBe(404);
    await fs.writeFile(path.join(renamed, name), "something new");
    expect((await fetch(urls[0])).status).toBe(404);
    expect(await locateVideo(await readFolder(folderConfig), identifier)).toBeNull();
    await configureFolder("forget", null, folderConfig);
    expect((await start()).folderPlayback).toBeUndefined();
  } finally {
    await server.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
});

test("No ticket without verified staff and a registered video", async () => {
  const input = { ...ids, challenge: "a".repeat(64), device: "b".repeat(64) };
  for (const staff of [false, true]) {
    const result = await localPlaybackTicket(input, actor, {
      staff: async () => staff, select: async () => ({ ok: true, payload: [] }),
    });
    expect(result.status).toBe(403);
    expect(result.payload).toBeUndefined();
  }
});
