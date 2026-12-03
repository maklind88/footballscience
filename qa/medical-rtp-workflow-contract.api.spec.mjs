import { test, expect } from "@playwright/test";
import { createMedicalRtpExerciseCatalogRenderer } from "../src/modules/medical/medical-rtp-exercise-catalog-renderer.mjs";
import { medicalExerciseDemonstrations, renderMedicalExercisePlayer, getMedicalExerciseBodyAreas } from "../src/modules/medical/medical-rtp-exercise-media.mjs";
import { medicalIndividualProtocols, additionalMedicalDemonstrations } from "../src/modules/medical/medical-exercise-demonstration-additions.mjs";
import { readFileSync } from "node:fs";
import { getMedicalRtpExerciseCatalogItems } from "../src/modules/medical/medical-rtp-exercise-bank-data.mjs";
import { updateMedicalProgramExercise } from "../src/modules/medical/medical-program-exercise-update.mjs";
import { captureMedicalExerciseForms, restoreMedicalExerciseForms } from "../src/modules/medical/medical-exercise-form-drafts.mjs";
import { createMedicalWorkspaceRuntimeRenderer } from "../src/modules/medical/medical-workspace-runtime-renderer.mjs";
import { getMedicalRtpBodyGroups } from "../src/modules/medical/medical-rtp-library-browse.mjs";

test("RTP body-area browsing preserves overlapping locations and general health", () => {
  expect(getMedicalRtpBodyGroups("Anterior hip/thigh")).toEqual(["thigh", "hip-groin"]);
  expect(getMedicalRtpBodyGroups("Shoulder/neck")).toEqual(["upper-limb", "head-neck"]);
  expect(getMedicalRtpBodyGroups("Patellofemoral joint")).toEqual(["knee"]);
  expect(getMedicalRtpBodyGroups("Mental health")).toEqual(["other"]);
});

test("RTP catalogue preserves all exercises, escapes targets and separates choosing from saving", () => {
  const markup = createMedicalRtpExerciseCatalogRenderer().renderExerciseCatalog({
    targets: [{ id: 'plan"bad', label: '<img src=x onerror=alert(1)>' }], canEdit: true,
  });
  expect((markup.match(/data-medical-rtp-exercise="/g) || []).length).toBe(getMedicalRtpExerciseCatalogItems().length);
  expect(markup).toContain("&lt;img");
  expect(markup).not.toContain("<img src=x");
});

test("RTP demonstrations are exact catalogue mappings with provenance and privacy-safe media", () => {
  const items = getMedicalRtpExerciseCatalogItems();
  expect(Object.keys(medicalExerciseDemonstrations)).toHaveLength(46);
  for (const [id, media] of Object.entries(medicalExerciseDemonstrations)) {
    const item = items.find(value => value.id === id);
    expect(item).toBeTruthy();
    expect(media.videoId).toMatch(/^[a-zA-Z0-9_-]{11}$/);
    expect(new URL(media.sourceUrl).protocol).toBe("https:");
    const markup = createMedicalRtpExerciseCatalogRenderer().renderExerciseDetails(item, { canEdit: true });
    expect(markup).not.toContain("<a ");
    expect(markup).not.toContain("medical-exercise-source");
    expect(markup).not.toContain("Open on YouTube");
    expect(markup).toContain('referrerpolicy="no-referrer"');
    expect(markup).not.toContain("<iframe");
    expect(markup).toContain("Catalogue dose, not a prescription");
    expect(markup).toContain("Choose for program");
    expect(markup).not.toContain('type="submit"');
  }
});

test("Every RTP entry has a movement demonstration or an explicit individual protocol", () => {
  const items = getMedicalRtpExerciseCatalogItems();
  expect(items).toHaveLength(72);
  expect(Object.keys(medicalIndividualProtocols)).toHaveLength(26);
  for (const item of items) {
    expect(Boolean(medicalExerciseDemonstrations[item.id]) !== Boolean(medicalIndividualProtocols[item.id])).toBe(true);
  }
  for (const media of Object.values(additionalMedicalDemonstrations)) expect(media.matchNote.length).toBeGreaterThan(30);
  for (const id of Object.keys(medicalIndividualProtocols)) {
    const item = items.find(value => value.id === id);
    expect(item).toBeTruthy();
    expect(renderMedicalExercisePlayer(item, String)).toBe("");
    expect(createMedicalRtpExerciseCatalogRenderer().renderExerciseDetails(item)).toContain("Individual clinical plan");
  }
});

test("Exercise display anatomy uses the demonstrated region without mutating catalogue data", () => {
  for (const [id, area] of [["achilles-energy-storage-hop", "calf"], ["toe-mtp-extension-loading", "foot"], ["cervical-isometric-control", "neck"], ["tibialis-raise-dorsiflexion-control", "lower leg"], ["rectus-femoris-lengthened-lunge", "anterior thigh"]]) {
    const item = getMedicalRtpExerciseCatalogItems().find(value => value.id === id);
    const before = JSON.stringify(item);
    expect(getMedicalExerciseBodyAreas(item)).toContain(area);
    expect(JSON.stringify(item)).toBe(before);
  }
});

test("RTP embeds use fixed public IDs, no autoplay and origin-only referrers", () => {
  for (const id of Object.keys(medicalExerciseDemonstrations)) {
    const markup = renderMedicalExercisePlayer({ id, patientName: "PRIVATE", url: "https://bad.example" }, String);
    expect(markup).toContain(`https://www.youtube-nocookie.com/embed/${medicalExerciseDemonstrations[id].videoId}?playsinline=1&amp;autoplay=0`);
    expect(markup).toContain('referrerpolicy="strict-origin-when-cross-origin"');
    expect(markup).not.toMatch(/PRIVATE|bad.example/);
    expect(markup).toContain("controls=0&amp;enablejsapi=1&amp;rel=0&amp;origin=https%3A%2F%2Ffootballscience.xyz");
    expect(markup.match(/data-medical-video-action=/g)).toHaveLength(3);
    expect(markup).toContain('aria-label="Stop video"');
    expect(markup).toContain('aria-label="Mute video"');
    expect(markup).toContain('allow="autoplay; encrypted-media; picture-in-picture; fullscreen"');
  }
  expect(renderMedicalExercisePlayer({ id: '<script>"' }, String)).toBe("");
  const config = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url)));
  const csp = config.headers.flatMap(entry => entry.headers).find(header => header.key === "Content-Security-Policy").value;
  expect(csp.match(/frame-src ([^;]+)/)[1].split(" ")).toEqual(["'self'", "https://ncskunk-harris.github.io", "https://www.youtube-nocookie.com"]);
  expect(csp.match(/script-src ([^;]+)/)[1].split(" ")).toEqual(["'self'", "'unsafe-inline'", "https://cdn.jsdelivr.net", "https://www.youtube.com/iframe_api", "https://www.youtube.com/s/player/"]);
  const local = renderMedicalExercisePlayer({ id: "single-leg-step-down-control" }, String, "http://127.0.0.1:5084/private?player=SECRET");
  expect(local).toContain("origin=http%3A%2F%2F127.0.0.1%3A5084");
  expect(local).not.toContain("SECRET");
});

test("Video variants and clinical cautions remain in a closed reference disclosure", () => {
  const renderer = createMedicalRtpExerciseCatalogRenderer();
  const item = getMedicalRtpExerciseCatalogItems().find(item => item.id === "achilles-energy-storage-hop");
  const html = renderer.renderExerciseDetails(item);
  expect(html).toMatch(/<details><summary>Load and progression reference<\/summary><p class="medical-exercise-match-note">Two-foot elastic rebound component only/);
  expect(html).toContain("Clinical staff must confirm suitability");
  expect(html).not.toContain("Your Rehab Physio");
  expect(renderer.renderExerciseCatalog()).not.toContain("UCSF Sports Medicine");
});

test("RTP exercise edits retain identity, other exercises, board drawings and legacy references", () => {
  const original = { id: "e1", title: "Step down", phase: "Rehab", dose: "2 x 5", focusArea: "knee", detail: "Review", createdAt: "2026-12-01T12:00:00Z" };
  const other = { id: "e2", title: "Balance" };
  const board = { pitchMode: "full-wide", elements: [{ id: "cone-1", type: "cone" }], exercises: [original, other] };
  const plan = { rtpProgramExercises: ["Legacy exercise", "Step down | Rehab | 2 x 5 | knee | Review"] };
  const result = updateMedicalProgramExercise(board, plan, { ...original, id: "new-id", dose: "3 x 5", createdAt: "now" }, "e1");
  expect(result.board.exercises).toEqual([{ ...original, dose: "3 x 5" }, other]);
  expect(result.board.elements).toEqual(board.elements);
  expect(result.values.rtpProgramExercises).toEqual(["Legacy exercise", "Step down | Rehab | 3 x 5 | knee | Review"]);
  expect(board.exercises[0].dose).toBe("2 x 5");
  expect(updateMedicalProgramExercise(board, plan, original, "missing")).toBeNull();
});

test("Read-only catalogue has no enabled assignment control", () => {
  const renderer = createMedicalRtpExerciseCatalogRenderer();
  expect(renderer.renderExerciseCatalog()).toContain('aria-label="Player / injury" disabled');
  expect(renderer.renderExerciseDetails(getMedicalRtpExerciseCatalogItems()[0])).toMatch(/data-medical-exercise-use="[^"]+" disabled/);
});

test("RTP transient form preservation restores only the matching plan and editor", () => {
  const makeForm = (planId, editor = false) => {
    const fields = Object.fromEntries(["title", "phase", "dose", "focusArea", "detail"].map(name => [name, { value: "" }]));
    const details = { open: false };
    const submit = { textContent: "Add to program" };
    return { dataset: { medicalBoardExerciseForm: planId }, elements: { namedItem: name => fields[name] },
      closest: selector => selector === "details" ? details : editor ? {} : null,
      querySelector: () => submit };
  };
  const source = makeForm("plan-1");
  source.elements.namedItem("title").value = "Unfinished exercise";
  source.elements.namedItem("dose").value = "2 x 5";
  source.dataset.medicalExerciseEditId = "exercise-1";
  source.closest("details").open = true;
  const drafts = captureMedicalExerciseForms({ querySelectorAll: () => [source, makeForm("empty")] });
  expect(drafts).toHaveLength(1);
  const target = makeForm("plan-1");
  const otherPlan = makeForm("plan-2");
  const boardEditor = makeForm("plan-1", true);
  restoreMedicalExerciseForms({ querySelectorAll: () => [target, otherPlan, boardEditor] }, drafts);
  expect(target.elements.namedItem("dose").value).toBe("2 x 5");
  expect(target.dataset.medicalExerciseEditId).toBe("exercise-1");
  expect(target.closest("details").open).toBe(true);
  expect(target.querySelector().textContent).toBe("Save changes");
  expect(otherPlan.elements.namedItem("title").value).toBe("");
  expect(boardEditor.elements.namedItem("title").value).toBe("");
});

test("RTP exercise drafts survive a same-scope rerender but never cross an account boundary", () => {
  let scope = "actor-a:team-a";
  let form;
  const workspace = {
    ownerDocument: { defaultView: { footballScienceCentralState: { getReadScope: () => scope } } },
    querySelector: () => null,
    querySelectorAll: () => form ? [form] : [],
    set innerHTML(value) {
      const fields = new Map();
      form = { dataset: { medicalBoardExerciseForm: "same-plan-id" }, closest: () => null, querySelector: () => null,
        elements: { namedItem: name => {
          if (!fields.has(name)) fields.set(name, { value: "" });
          return fields.get(name);
        } } };
    },
  };
  const { renderMedicalTeamWorkspace: render } = createMedicalWorkspaceRuntimeRenderer({ getWorkspace: () => workspace });
  render();
  form.elements.namedItem("title").value = "Private draft";
  render();
  expect(form.elements.namedItem("title").value).toBe("Private draft");
  scope = "actor-b:team-a";
  render();
  expect(form.elements.namedItem("title").value).toBe("");
  scope = "";
  form.elements.namedItem("title").value = "Unknown owner";
  render();
  expect(form.elements.namedItem("title").value).toBe("");
  form.elements.namedItem("title").value = "Still no owner";
  render();
  expect(form.elements.namedItem("title").value).toBe("");
});
