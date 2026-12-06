import { expect, test } from "@playwright/test";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const api = require("../api/_lib/video-analysis-database.js");
const clipSharing = require("../api/_lib/video-analysis-clip-sharing.js");
const libraryApi = require("../api/_lib/video-analysis-library-database.js");
const presentationApi = require("../api/_lib/video-analysis-presentation-database.js");
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const actor = {
  id: "6cf3a58f-7f5e-4fc7-9a22-8840a9d8aa41",
  clubId: "club-ncc",
  teamId: "team-ncc-first",
};

test("video analysis payloads reject local paths, raw files, and inline video data", () => {
  expect(api.containsForbiddenVideoPayload({ filePath: "/Users/coach/match.mp4" })).toMatchObject({
    reason: "forbidden_video_payload_key",
  });
  expect(api.containsForbiddenVideoPayload({ source: "file:///Users/coach/match.mp4" })).toMatchObject({
    reason: "local_video_path_or_inline_video",
  });
  expect(api.containsForbiddenVideoPayload({ nested: { VideoBytes: "abc" } })).toMatchObject({
    reason: "forbidden_video_payload_key",
  });
  expect(() => api.rejectForbiddenPayload({ videoPath: "C:\\video\\match.mp4" })).toThrow(/must not be sent/i);
});

test("video analysis clip normalization keeps millisecond precision and football language", () => {
  const clip = api.normalizeClipPayload(
    {
      matchId: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      videoId: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
      startMs: 1234.4,
      endMs: 6789.6,
      phase: "In Possession",
      subPhase: "Build Up",
      teamPrincipleId: "create-free-player",
      miniGamePrincipleId: "third-player",
      outcome: "Positive",
      codingMode: "instant",
      preRollMs: 4000,
      postRollMs: 6000,
      players: [{ playerId: "p1", playerLabel: "Player One", role: "secondary" }],
      tags: ["press", "wide"],
      descriptors: [
        { type: "unit", value: "Midfield" },
        { type: "pitch-zone", value: "Final Third" },
      ],
      note: "Good timing.",
    },
    actor
  );

  expect(clip.startMs).toBe(1234);
  expect(clip.endMs).toBe(6790);
  expect(clip.outcome).toBe("Positive");
  expect(clip.codingMode).toBe("instant");
  expect(clip.preRollMs).toBe(4000);
  expect(clip.players[0]).toMatchObject({ playerId: "p1", role: "secondary" });
  expect(clip.descriptors).toEqual([
    { type: "unit", value: "Midfield", label: null },
    { type: "pitch_zone", value: "Final Third", label: null },
  ]);
  expect(clip.tags).toEqual(["press", "wide"]);
  expect(clip.visibility).toBe("idp");
});

test("video analysis clip normalization stores multiple MG principles as searchable labels", () => {
  const clip = api.normalizeClipPayload(
    {
      matchId: "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
      videoId: "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
      startMs: 1000,
      endMs: 16000,
      phase: "In Possession",
      subPhase: "Build Up",
      miniGamePrincipleId: "drive-past-press",
      labels: [
        { type: "mini_game_principle", value: "drive-past-press", label: "Drive past press" },
        { type: "mini_game_principle", value: "ft3-find-the-third", label: "FT3 (Find the Third)" },
      ],
    },
    actor
  );

  expect(clip.labels.filter((label) => label.type === "mini_game_principle")).toEqual([
    { type: "mini_game_principle", value: "drive-past-press", label: "Drive past press" },
    { type: "mini_game_principle", value: "ft3-find-the-third", label: "FT3 (Find the Third)" },
  ]);
});

test("video analysis clip sharing keeps private clips owner-only and player clips IDP-shared", () => {
  const privateMetadata = clipSharing.buildClipSharingMetadata({
    payload: { visibility: "private" },
    clip: { actorId: "coach-a", players: [] },
    actor: { id: "coach-a" },
  });
  const sharedMetadata = clipSharing.buildClipSharingMetadata({
    payload: { visibility: "team" },
    clip: { actorId: "coach-a", players: [] },
    actor: { id: "coach-a" },
  });
  const idpMetadata = clipSharing.buildClipSharingMetadata({
    payload: { visibility: "private" },
    clip: { actorId: "coach-a", players: [{ playerId: "player-8" }] },
    actor: { id: "coach-a" },
  });

  expect(privateMetadata).toMatchObject({ visibility: "private", ownerId: "coach-a", isShared: false, idpShared: false });
  expect(sharedMetadata).toMatchObject({ visibility: "team", ownerId: "coach-a", isShared: true, idpShared: false });
  expect(idpMetadata).toMatchObject({ visibility: "idp", ownerId: "coach-a", isShared: true, idpShared: true });
  expect(clipSharing.canActorViewClip({ metadata: privateMetadata, created_by: "coach-a" }, { id: "coach-a" })).toBe(true);
  expect(clipSharing.canActorViewClip({ metadata: privateMetadata, created_by: "coach-a" }, { id: "coach-b" })).toBe(false);
  expect(clipSharing.canActorViewClip({ metadata: sharedMetadata, created_by: "coach-a" }, { id: "coach-b" })).toBe(true);
});

test("video analysis clip search params are team-scoped and bounded", () => {
  const params = api.buildClipSearchParams(
    { phase: "Set Pieces", outcome: "Development", limit: 9999 },
    { organizationId: "club-ncc", teamId: "team-ncc-first" }
  );

  expect(params.get("organization_id")).toBe("eq.club-ncc");
  expect(params.get("team_id")).toBe("eq.team-ncc-first");
  expect(params.get("phase")).toBe("eq.Set Pieces");
  expect(params.get("outcome")).toBe("eq.Development");
  expect(params.get("limit")).toBe("200");
});

test("video analysis clip search includes match and video names without using private source identifiers", () => {
  const clip = {
    sub_phase: "High Press", match_title: "NCC - Denver", opponent: "Denver Summit", video_title: "November Angle 1",
    video_source_identifier: "private-source-key", notes: [{ note: "Regained possession" }],
  };
  for (const text of ["high press", "ncc - denver", "denver summit", "november angle", "regained possession"]) {
    expect(api.clipMatchesSearch(clip, text), text).toBe(true);
  }
  expect(api.clipMatchesSearch(clip, "private-source-key")).toBe(false);
});

test("clip library combines terms across clip fields with predictable prefix matches", () => {
  const clip = { match_title: "NCC - Denver", sub_phase: "High Press", outcome: "Positive", players: [{ player_label: "Zoë Smith" }] };
  for (const query of ["Denver high press", "press Zoe pos", "SMITH, Denver"]) {
    expect(api.clipMatchesSearch(clip, query, api.searchWords(query)), query).toBe(true);
  }
  expect(api.clipMatchesSearch(clip, "Denver Liverpool", api.searchWords("Denver Liverpool"))).toBe(false);
  expect(api.clipMatchesSearch(clip, "Denver high press")).toBe(false);
  expect(api.buildClipSearchParams({ searchMode: "words" }).get("order")).toBe("created_at.desc,id.desc");
});

test("clip library facets match any selected value in every selected category", () => {
  const libraryFacets = JSON.stringify({ subPhase: ["High Press", "Build Up"], playerId: ["player-6", "player-8"],
    miniGamePrincipleId: ["third-player", "counterpress-five-seconds"], outcome: ["Positive", "Development"] });
  const facets = api.parseClipLibraryFacets({ searchMode: "words", libraryFacets });
  const clip = { sub_phase: "Build Up", outcome: "Positive", players: [{ player_id: "player-8" }],
    labels: [{ label_type: "mini_game_principle", label_value: "third-player" }] };
  expect(api.clipMatchesLibraryFacets(clip, facets)).toBe(true);
  expect(api.clipMatchesLibraryFacets({ ...clip, sub_phase: "Finishing Phase" }, facets)).toBe(false);
  expect(api.clipMatchesLibraryFacets({ ...clip, outcome: "Neutral" }, facets)).toBe(false);
  expect(api.clipMatchesLibraryFacets({ ...clip, players: [{ player_id: "different-player" }] }, facets)).toBe(false);
  expect(api.clipMatchesLibraryFacets({ ...clip, labels: [] }, facets)).toBe(false);
  expect(api.parseClipLibraryFacets({ libraryFacets })).toEqual({});
  expect(api.parseClipLibraryFacets({ searchMode: "words", libraryFacets: "invalid" })).toEqual({});
});

test("video analysis clip search params support bounded presentation date match sets", () => {
  const params = api.buildClipSearchParams(
    {
      matchIds: [
        "2a4e615e-f3e7-4fc7-bb70-a02db63c9152",
        "26c70a43-5ee1-43f7-9e56-8e1c1be3a725",
        "not-a-uuid",
      ],
      limit: 80,
    },
    { organizationId: "club-ncc", teamId: "team-ncc-first" }
  );

  expect(params.get("match_id")).toBe("in.(2a4e615e-f3e7-4fc7-bb70-a02db63c9152,26c70a43-5ee1-43f7-9e56-8e1c1be3a725)");
  expect(params.get("limit")).toBe("80");
});

test("video analysis clip search params support bounded timeline pagination", () => {
  const params = api.buildClipSearchParams(
    { limit: 200, offset: 400 },
    { organizationId: "club-ncc", teamId: "team-ncc-first" }
  );
  const capped = api.buildClipSearchParams(
    { limit: 9999, offset: 99999 },
    { organizationId: "club-ncc", teamId: "team-ncc-first" }
  );

  expect(params.get("limit")).toBe("200");
  expect(params.get("offset")).toBe("400");
  expect(capped.get("limit")).toBe("200");
  expect(capped.get("offset")).toBe("10000");
});

test("video analysis library API supports schedule candidates and autosaved match links", () => {
  const source = fs.readFileSync(path.join(rootDir, "api/_lib/video-analysis-database.js"), "utf8");
  const librarySource = fs.readFileSync(path.join(rootDir, "api/_lib/video-analysis-library-database.js"), "utf8");

  expect(source).toContain('action === "matches"');
  expect(source).toContain('action === "update-match-link"');
  expect(librarySource).toContain("scheduleCandidates");
  expect(librarySource).toContain("scheduleEventId");
  expect(librarySource).toContain("scheduleDayKey");
  expect(librarySource).toContain("linkedFrom");
  expect(source).toContain("rejectForbiddenPayload(payload)");
});

test("video analysis library prefers the current actor local source without changing match metadata", () => {
  const match = { id: "match-1", title: "Match", metadata: {}, match_date: "2026-06-16" };
  const videoA = { id: "video-a", match_id: "match-1", created_at: "2026-06-15T10:00:00Z" };
  const videoB = { id: "video-b", match_id: "match-1", created_at: "2026-06-16T10:00:00Z" };
  const sourceA = { id: "source-a", video_id: "video-a", created_by: "coach-a", created_at: "2026-06-15T10:00:00Z" };
  const sourceB = { id: "source-b", video_id: "video-b", created_by: "coach-b", created_at: "2026-06-16T10:00:00Z" };
  const related = {
    videosByMatch: new Map([["match-1", [videoB, videoA]]]),
    sourcesByVideo: new Map([["video-a", [sourceA]], ["video-b", [sourceB]]]),
    clipCounts: new Map(),
  };

  expect(libraryApi.videoMatchFromRow(match, related, { actorId: "coach-a" }).latest_source).toMatchObject({ id: "source-a" });
  expect(libraryApi.videoMatchFromRow(match, related, { actorId: "coach-a" }).latest_video).toMatchObject({ id: "video-a" });
  expect(libraryApi.videoMatchFromRow(match, related, { actorId: "coach-b" }).latest_source).toMatchObject({ id: "source-b" });
});

test("video analysis presentation API normalizes metadata and blocks video payloads", () => {
  expect(() => presentationApi.normalizePresentationPayload({
    title: "Team meeting",
    sections: [{ title: "Build up", items: [] }],
    localPath: "/Users/coach/match.mp4",
  }, actor)).toThrow(/must not be sent/i);

  const presentation = presentationApi.normalizePresentationPayload({
    title: "Team meeting",
    purpose: "team-meeting",
    notes: "Coach prep",
    sections: [{
      id: "not-a-real-id",
      title: "Build up",
      sectionType: "team",
      items: [{
        clipId: "6b9a0aa2-7da2-4eb0-8d29-599647c9fe5a",
        startMs: 1200.4,
        endMs: 9200.6,
        drawings: [{
          timestampMs: 2400.4,
          durationMs: 1800.1,
          tool: "spotlight",
          geometry: { cx: 52, cy: 46, rx: 18, ry: 13 },
          style: { color: "#ffffff" },
          text: "Freeze cue",
        }],
      }],
    }],
    shareTargets: [{ targetType: "player", targetId: "player-9", accessLevel: "present" }],
  }, actor);

  expect(presentation.organizationId).toBe("club-ncc");
  expect(presentation.teamId).toBe("team-ncc-first");
  expect(presentation.sections[0].items[0]).toMatchObject({
    clipId: "6b9a0aa2-7da2-4eb0-8d29-599647c9fe5a",
    startMs: 1200,
    endMs: 9201,
  });
  expect(presentation.sections[0].items[0].drawings[0]).toMatchObject({
    timestampMs: 2400,
    durationMs: 1800,
    tool: "spotlight",
    text: "Freeze cue",
  });
  expect(presentation.shareTargets[0]).toMatchObject({ targetType: "player", targetId: "player-9", accessLevel: "present" });
});

test("video analysis smart collections behave like shareable clip playlists", () => {
  const collection = presentationApi.normalizeSmartCollection({
    title: "High press wins",
    description: "Auto-updating clips for the next team meeting.",
    visibility: "coach-analyst",
    sortMode: "match-date",
    search: {
      phase: "Out of Possession",
      outcome: "Positive",
      tag: "press",
    },
    shareTargets: [
      { targetType: "role", targetId: "coach", accessLevel: "edit" },
      { targetType: "role", targetId: "analyst", accessLevel: "edit" },
    ],
  }, actor);

  expect(collection).toMatchObject({
    title: "High press wins",
    description: "Auto-updating clips for the next team meeting.",
    visibility: "coach-analyst",
    sortMode: "match-date",
    collectionType: "smart",
  });
  expect(collection.searchJson).toMatchObject({ tag: "press" });
  expect(collection.shareTargets).toHaveLength(2);
  expect(collection.shareTargets[0]).toMatchObject({ targetType: "role", targetId: "coach", accessLevel: "edit" });
});

test("video analysis API exposes presentation builder actions behind the service layer", () => {
  const source = fs.readFileSync(path.join(rootDir, "api/_lib/video-analysis-database.js"), "utf8");
  const presentationSource = fs.readFileSync(path.join(rootDir, "api/_lib/video-analysis-presentation-database.js"), "utf8");

  for (const action of [
    "list-presentations",
    "get-presentation",
    "list-presentation-clips",
    "save-presentation",
    "archive-presentation",
    "save-smart-collection",
    "save-smart-collection-share-targets",
    "save-drawing-layer",
    "save-share-targets",
  ]) {
    expect(source).toContain(action);
  }
  expect(presentationSource).toContain("normalizePresentationPayload");
  expect(presentationSource).toContain("normalizeDrawingLayer");
  expect(presentationSource).toContain("rejectForbiddenPayload(payload)");
  expect(presentationSource).toContain("video_presentations");
  expect(presentationSource).toContain("video_drawing_layers");
  expect(presentationSource).not.toMatch(/\b(video_path|local_path|file_path|storage_bucket|bucket_id|base64|bytea)\b/i);
});

test("video analysis coding template save archives removed buttons and links", () => {
  const templateSource = fs.readFileSync(path.join(rootDir, "api/_lib/video-analysis-coding-template-database.js"), "utf8");

  expect(templateSource).toMatch(/archiveMissingCodingRows\(\s*"video_coding_buttons"/);
  expect(templateSource).toMatch(/archiveMissingCodingRows\(\s*"video_coding_button_links"/);
  expect(templateSource).toContain('params.set("status", "eq.active")');
  expect(templateSource).toContain('status: "archived"');
  expect(templateSource).toContain("archived_at: new Date().toISOString()");
  expect(templateSource).toContain("savedLinks.map((row) => row.id).filter(Boolean)");
  expect(templateSource).not.toContain("rowList(savedLinks)");
});
