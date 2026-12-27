import { availableSlideTemplates } from "../src/modules/presentation-mode/presentation-slide-templates.mjs";
import { expect, test } from "@playwright/test";
import {
  createPresentationModeController,
  createPresentationBirthdaySlide,
  createPresentationModeRenderer,
  copyPresentationSlideToDeck,
  dashboardPresentationStorageKey,
  isReadablePresentationTextColor,
  mergeDashboardPresentationStatePreservingLocalEdits,
  normalizePresentationSlideStyle,
} from "../src/modules/presentation-mode/index.mjs";
import {
  createSetPiecePlay,
  duplicateSetPiecePhase,
  normalizeSetPiecesState,
} from "../src/modules/set-pieces-room/state.mjs";

function createDocumentHarness() {
  const classNames = new Set();
  const root = {
    hidden: true,
    innerHTML: "",
    className: "",
    id: "",
    setAttribute: () => {},
    querySelector: () => null,
    contains: () => true,
  };
  return {
    root,
    documentRef: {
      body: {
        appendChild: () => {},
        classList: {
          add: (className) => classNames.add(className),
          remove: (className) => classNames.delete(className),
        },
      },
      createElement: () => root,
      addEventListener: () => {},
      fullscreenElement: null,
    },
  };
}

for (const meetingType of ["team", "technical"]) {
  test(`${meetingType}: block non-participants only include squad players across load thresholds and refreshes`, () => {
    const harness = createDocumentHarness();
    const renderer = createPresentationModeRenderer();
    const writes = [];
    const item = (id, participation, membership = {}, reviewed = true) => ({
      player: { id, name: id, ...membership },
      ...(reviewed ? { record: { id: `record-${id}` } } : {}),
      participation,
    });
    let items = [
      item("Squad out", 0, { countsInSquad: true, rosterType: "squad" }),
      item("Squad modified", 25, { countsInSquad: true, rosterType: "squad" }),
      item("Legacy squad out", 0),
      item("Squad full", 100, { countsInSquad: true }),
      item("Unreviewed squad", 0, { countsInSquad: true }, false),
      item("Guest out", 0, { countsInSquad: false, rosterType: "guest" }),
      item("Trial modified", 25, { rosterType: "trialist" }),
      item("Academy out", 0, { rosterType: "academy" }),
      item("Loan out", 0, { rosterType: "loan" }),
      item("Temporary out", 0, { countsInSquad: false }),
      item("Guest full", 100, { countsInSquad: false, rosterType: "guest" }),
    ];
    const controller = createPresentationModeController({
      documentRef: harness.documentRef, win: {}, renderer,
      readJson: (key, fallback) => fallback,
      writeJson: (...args) => writes.push(args),
      getTodayValue: () => "2026-10-27",
      getSessionForDate: () => ({ blocks: Array.from({ length: 4 }, (_, i) => ({ id: `b${i + 1}` })) }),
      getAvailabilityItems: () => items,
    });
    controller.open("2026-10-27", meetingType);
    const blocks = () => controller.buildModel().slides.filter((slide) => slide.type === "block");
    const names = (slide) => slide.playerSummary.nonParticipants.map(({ player }) => player.name);
    expect(names(blocks()[0])).toEqual(["Legacy squad out", "Squad out"]);
    expect(names(blocks()[1])).toEqual(["Legacy squad out", "Squad out", "Squad modified"]);
    expect(names(blocks()[2])).toEqual(["Legacy squad out", "Squad out", "Squad modified"]);
    expect(names(blocks()[3])).toEqual(["Legacy squad out", "Squad out", "Squad modified"]);
    expect(blocks()[0].playerSummary.plannedPlayers.map(({ player }) => player.name)).toContain("Trial modified");
    expect(blocks()[3].playerSummary.plannedPlayers.map(({ player }) => player.name)).toContain("Guest full");
    const html = renderer.renderBlockSlide(controller.buildModel(), blocks()[3]);
    expect(html).toContain("3 Players");
    expect(html).toContain("Squad modified");
    expect(html).not.toContain("Trial modified");
    expect(html).not.toContain("Guest out");
    items = items.map((entry) => entry.player.id === "Squad out"
      ? { ...entry, player: { ...entry.player, countsInSquad: false, rosterType: "guest" } }
      : entry);
    controller.render();
    expect(names(blocks()[0])).toEqual(["Legacy squad out"]);
    expect(writes).toEqual([]);
  });
}

test("birthday slide builder is deterministic, date-bound and Team Meeting only", () => {
  const birthdayCalendar = {
    items: [
      {
        id: "p1",
        name: "Evelyn Ijeh",
        nextBirthday: "2026-09-12",
        daysUntil: 0,
        turningAge: 25,
        photoUrl: "https://example.com/evelyn.jpg",
      },
      {
        id: "p2",
        name: "Maycee Bell",
        nextBirthday: "2026-09-12",
        daysUntil: 0,
        turningAge: 26,
      },
    ],
  };

  const slide = createPresentationBirthdaySlide({
    birthdayCalendar,
    dateValue: "2026-09-12",
    meetingType: "team",
  });

  expect(slide.id).toBe("system-birthday-2026-09-12");
  expect(slide.readOnly).toBe(true);
  expect(slide.systemKind).toBe("birthday");
  expect(slide.infoSlide.title).toBe("Happy Birthday!");
  expect(slide.infoSlide.body).toContain("Evelyn Ijeh turns 25 today.");
  expect(slide.infoSlide.body).toContain("Maycee Bell turns 26 today.");
  expect(slide.infoSlide.birthdayPlayers).toEqual([
    { id: "p1", name: "Evelyn Ijeh", photoUrl: "https://example.com/evelyn.jpg", turningAge: 25 },
    { id: "p2", name: "Maycee Bell", photoUrl: "", turningAge: 26 },
  ]);
  expect(
    createPresentationBirthdaySlide({ birthdayCalendar, dateValue: "2026-09-12", meetingType: "technical" })
  ).toBeNull();
  expect(
    createPresentationBirthdaySlide({ birthdayCalendar, dateValue: "2026-09-13", meetingType: "team" })
  ).toBeNull();
});

test("Birthday slides celebrate players with unknown ages without claiming they turn zero", () => {
  const dateValue = "2026-09-12";
  const items = [null, "", "0", 25].map((turningAge, index) => ({
    name: `Player ${index + 1}`, nextBirthday: dateValue, daysUntil: 0, turningAge,
  }));
  const slide = createPresentationBirthdaySlide({ dateValue, birthdayCalendar: { items } });
  const html = createPresentationModeRenderer().renderInfoSlide({}, slide);
  expect(slide.infoSlide.body).toContain("Player 1 celebrates today.");
  expect(html).not.toMatch(/turns 0/i);
  expect(html).toContain("Birthday player");
  expect(html).toContain("Turns 25");
});

test("Team Meeting pins a read-only birthday slide after cover without persisting it", () => {
  const storage = new Map();
  const writes = [];
  const birthdayCalendarReads = [];
  const harness = createDocumentHarness();
  const renderer = createPresentationModeRenderer({ escapeHtml: (value) => String(value ?? "") });
  const controller = createPresentationModeController({
    documentRef: harness.documentRef,
    win: {},
    renderer,
    readJson: (key, fallback) => storage.get(key) || fallback,
    writeJson: (key, value) => {
      writes.push({ key, value });
      storage.set(key, value);
    },
    getTodayValue: () => "2026-09-12",
    getSessionForDate: () => ({ title: "Team Meeting", blocks: [] }),
    getBirthdayCalendar: (dateValue) => {
      birthdayCalendarReads.push(dateValue);
      return {
        items: [
          {
            id: "p1",
            name: "Evelyn Ijeh",
            nextBirthday: "2026-09-12",
            daysUntil: 0,
            turningAge: 25,
            photoUrl: "https://example.com/evelyn.jpg",
          },
        ],
        todayCount: 1,
      };
    },
  });

  controller.open("2026-09-12", "team");
  const model = controller.buildModel();
  const birthdaySlide = model.slides[1];
  const birthdayHtml = renderer.renderInfoSlide({ ...model, slideIndex: 1 }, birthdaySlide);
  const birthdayControls = renderer.renderControlBar({ ...model, slideIndex: 1 });
  const footerHtml = renderer.render({ ...model, slideIndex: 1 });

  expect(model.slides[0].id).toBe("cover");
  expect(birthdaySlide.id).toBe("system-birthday-2026-09-12");
  expect(birthdaySlide.readOnly).toBe(true);
  expect(birthdayHtml).toContain("Happy Birthday, Evelyn Ijeh!");
  expect(birthdayHtml).toContain("Evelyn Ijeh turns 25 today.");
  expect(birthdayHtml).toContain("is-system-birthday");
  expect(birthdayHtml).toContain("presentation-birthday-player");
  expect(birthdayHtml).toContain("https://example.com/evelyn.jpg");
  expect(birthdayHtml).toContain("presentation-birthday-cake");
  expect(birthdayHtml).not.toContain("data-presentation-info-field");
  expect(birthdayHtml).not.toContain('contenteditable="true"');
  expect(birthdayControls).not.toContain("Generated from player profiles");
  expect(birthdayControls).not.toContain("data-presentation-send-slide-menu");
  expect(birthdayControls).not.toContain("data-presentation-theme-menu");
  expect(birthdayControls).not.toContain("data-presentation-delete-slide");
  expect(birthdayControls).toContain("This slide is read-only.");
  expect(footerHtml).toContain('draggable="false"');
  expect(footerHtml).toContain('data-presentation-slide-read-only="true"');
  expect(writes).toHaveLength(0);

  controller.open("2026-09-12", "technical");
  const technicalOpenReadCount = birthdayCalendarReads.length;
  expect(controller.buildModel().slides.some((slide) => slide.systemKind === "birthday")).toBe(false);
  expect(birthdayCalendarReads).toHaveLength(technicalOpenReadCount);
  expect(writes).toHaveLength(0);
});

test("Presentation skips missing player records and unresolved guests without losing valid players", () => {
  const { documentRef } = createDocumentHarness();
  const controller = createPresentationModeController({
    documentRef, win: {}, renderer: createPresentationModeRenderer(),
    getSessionForDate: () => ({ blocks: [{ id: "warmup" }] }),
    getAvailabilityItems: () => [null, { player: { id: "p1", name: "Ada" }, record: {}, participation: 100 }],
    getCustomPeople: () => [{ id: "unresolved" }],
  });
  controller.open("2026-06-02");
  const block = controller.buildModel().slides.find(slide => slide.type === "block");
  expect(block.playerSummary.plannedPlayers.map(item => item.player.id)).toEqual(["p1"]);
  expect(block.playerSummary.nonParticipants).toEqual([]);
});

test("Presentation Mode builds cover, info, overview and block slides from existing session data", () => {
  const storage = new Map();
  const exerciseVisualCalls = [];
  const harness = createDocumentHarness();
  const renderer = createPresentationModeRenderer({
    escapeHtml: (value) => String(value ?? ""),
    renderExerciseVisual: (block, options = {}) => {
      exerciseVisualCalls.push({ block, options });
      return `<div data-exercise-visual data-landscape="${String(Boolean(options.landscape))}"></div>`;
    },
  });
  const controller = createPresentationModeController({
    documentRef: harness.documentRef,
    win: {},
    renderer,
    readJson: (key, fallback) => storage.get(key) || fallback,
    writeJson: (key, value) => storage.set(key, value),
    getTodayValue: () => "2026-06-02",
    getPasses: () => [{ dateValue: "2026-06-02", dateLabel: "Tue 2 Jun", title: "Training", blockCount: 1, totalMinutes: 30 }],
    getSessionForDate: () => ({
      title: "Training Session",
      theme: "Build Up",
      blocks: [
        {
          id: "b1",
          label: "Block 1",
          title: "Rondo",
          minutes: 30,
          pitchSize: "SSG",
          phase: "In Possession, Out of Possession",
          subPhase: "Build Up, Block Defending",
          principles: "- Scan early\n\n- Play forward when open",
        },
      ],
    }),
    getPeriodizationDay: () => ({
      physicalLoad: "Hard",
      pitchSize: "SSG",
      matchPhases: ["In Possession"],
      subPhases: ["Build Up"],
      preTrainingVideo: "Scout clips",
      preTrainingNotes: "- Switches behind pressure\n\n- Opposite fullback timing",
    }),
    getAvailabilityItems: () => [
      { player: { id: "p1", name: "Ada Keeper", position: "GK", photoUrl: "https://example.com/ada.jpg" }, record: { id: "r1" }, participation: 100, status: { label: "Full" } },
      { player: { id: "p2", name: "Bea Mid", position: "CM" }, record: { id: "r2" }, participation: 0, status: { label: "Unavailable" } },
      { player: { id: "p6", name: "Zara Striker", position: "Forward" }, participation: 0, status: { label: "Unavailable" } },
      { player: { id: "p7", name: "Anna Defender", position: "Defender" }, participation: 0, status: { label: "Unavailable" } },
      { player: { id: "p8", name: "Kara Keeper", position: "Goalkeeper" }, status: { label: "Not set" } },
      { player: { id: "p3", name: "Zoe Striker", position: "Forward" }, participation: 100, status: { label: "Full" } },
      { player: { id: "p4", name: "Cara Defender", position: "Defender" }, participation: 100, status: { label: "Full" } },
      { player: { id: "p5", name: "Mia Midfield", position: "Midfielder" }, participation: 100, status: { label: "Full" } },
      { player: { id: "guest-1", name: "Recommended Guest", position: "Forward", rosterType: "guest", countsInSquad: false }, record: { id: "guest-r1" }, participation: 25, status: { label: "Modified" } },
      { player: { id: "guest-2", name: "Unreviewed Guest", position: "Forward", rosterType: "trialist", countsInSquad: false }, participation: null, status: { label: "Not set" } },
      { player: { id: "guest-3", name: "Unavailable Guest", position: "Defender", rosterType: "guest", countsInSquad: false }, record: { id: "guest-r3" }, participation: 0, status: { label: "Unavailable" } },
    ],
    getCustomPeople: () => [{ id: "staff-1", name: "Coach", kind: "staff", role: "Staff" }],
    createCustomPersonItem: (person) => ({
      player: { id: person.id, name: person.name, position: person.role, playerBoardCustom: true },
      planningOnly: true,
      participation: 100,
      status: { label: "Added manually" },
    }),
    getTeamName: () => "North Carolina Courage",
    getTeamLogoUrl: () => "assets/football-science-logo.png",
  });

  controller.open("2026-06-02");

  const model = controller.buildModel();
  expect(model.slides.map((slide) => slide.type)).toEqual(["cover", "info", "overview", "block"]);
  expect(model.medicalRecommendations.map((item) => item.player.name)).toEqual([
    "Anna Defender",
    "Bea Mid",
    "Zara Striker",
    "Recommended Guest",
    "Ada Keeper",
    "Cara Defender",
    "Mia Midfield",
    "Zoe Striker",
    "Kara Keeper",
  ]);
  expect(model.medicalRecommendations.map((item) => item.player.name)).not.toContain("Unavailable Guest");
  const blockSlide = model.slides.find((slide) => slide.type === "block");
  expect(blockSlide.playerSummary.plannedPlayers.map((item) => item.player.name)).toEqual(["Ada Keeper", "Coach", "Recommended Guest"]);
  expect(blockSlide.playerSummary.nonParticipants.map((item) => item.player.name)).toEqual(["Bea Mid"]);
  expect(harness.root.innerHTML).toContain("Presentation Mode");
  expect(harness.root.innerHTML).toMatch(/<footer class="presentation-footer-nav">[\s\S]*<nav class="presentation-slide-tabs"/);
  expect(harness.root.innerHTML).toMatch(/<nav class="presentation-slide-tabs"[\s\S]*<div class="presentation-footer-pager">/);
  expect(harness.root.innerHTML).toContain("data-presentation-slide-tab");
  expect(harness.root.innerHTML).toContain('data-presentation-slide-read-only="false"');
  expect(harness.root.innerHTML).toContain('draggable="true"');
  const controlHtml = renderer.renderControlBar(model);
  expect(controlHtml).toContain("<strong>Presentation Mode</strong>");
  expect(controlHtml).toContain("data-presentation-theme-menu");
  expect(controlHtml).toContain("data-presentation-theme-preset");
  expect(controlHtml).toContain('data-theme-family="light"');
  expect(controlHtml).toContain("Stadium Lights");
  expect(controlHtml).toContain("Tactical Board");
  expect(controlHtml).toContain("Recovery");
  expect(controlHtml).toContain("Film Room");
  expect(controlHtml).toContain("Whiteboard");
  expect(controlHtml).toContain("Medical Calm");
  expect(controlHtml.indexOf("data-presentation-theme-menu")).toBeLessThan(controlHtml.indexOf("data-presentation-add-info-menu"));
  expect(controlHtml).toContain("data-presentation-insert-menu");
  expect(controlHtml.indexOf("data-presentation-insert-menu")).toBeLessThan(controlHtml.indexOf("data-presentation-theme-menu"));
  expect(controlHtml.replace(/\s+/g, " ")).toContain("Insert");
  expect(controlHtml).toContain("data-presentation-add-text-box");
  expect(controlHtml).toContain('data-presentation-add-media="image"');
  expect(controlHtml).toContain('data-presentation-add-media="video"');
  expect(controlHtml).not.toContain("Choose an image from your device");
  expect(controlHtml).not.toContain("Choose a clip from your device");
  expect(controlHtml).toContain('data-presentation-add-shape="rect"');
  expect(controlHtml).toContain("data-presentation-insert-symbol");
  expect(controlHtml).toContain("data-presentation-add-info-menu");
  expect(controlHtml).toContain("data-presentation-add-info");
  expect(controlHtml).toContain('aria-haspopup="dialog"');
  expect(controlHtml).toContain('aria-label="Choose new slide layout"');
  expect(availableSlideTemplates(model).map(item => item.value)).toEqual(expect.arrayContaining(['text', 'title-subtitle', 'video', 'match-squad', 'starting-xi']));
  expect(availableSlideTemplates(model).map(item => item.value)).not.toContain('leaderboard');
  expect(controlHtml).not.toContain("data-presentation-delete-slide");
  expect(controlHtml).toContain("This slide is generated from the meeting");
  expect(controlHtml).not.toContain("data-presentation-send-slide-menu");
  const sendControlHtml = renderer.renderControlBar({ ...model, slideIndex: 1 });
  expect(sendControlHtml).toContain("data-presentation-send-slide-menu");
  expect(sendControlHtml).toContain("data-presentation-send-date");
  expect(sendControlHtml).toContain("Copy &amp; open");
  expect(sendControlHtml).toContain(`value="${model.sendDateValue}"`);
  expect(controlHtml).not.toContain("data-presentation-toggle-editor");
  expect(controlHtml).not.toContain(">Edit<");
  expect(controlHtml).not.toContain(model.sessionTitle);
  expect(controlHtml).not.toContain("<span>Date</span>");
  expect(harness.root.innerHTML).not.toContain("data-presentation-pass-select");
  expect(harness.root.innerHTML).toContain("data-presentation-date-input");
  const coverHtml = renderer.renderCoverSlide(model);
  expect(coverHtml).toContain("is-theme-whiteboard");
  expect(coverHtml).toContain("--presentation-slide-bg: #f3f7fb");
  expect(coverHtml).toContain('data-presentation-text-field="cover.title"');
  expect(coverHtml).toContain('contenteditable="true"');
  expect(renderer.renderCoverSlide({ ...model, presenting: true })).not.toContain('contenteditable="true"');
  expect(coverHtml).not.toContain(`<span>${model.passTypeLabel}</span>`);
  expect(coverHtml).not.toContain("presentation-cover-metrics");
  expect(coverHtml).not.toContain("<small>Blocks</small>");
  expect(coverHtml).not.toContain("<small>Minutes</small>");
  expect(coverHtml).not.toContain("<small>Load</small>");
  const overviewHtml = renderer.renderOverviewSlide(model);
  expect(overviewHtml).toContain("Training Overview");
  expect(overviewHtml).toContain('data-presentation-text-field="overview.heading"');
  expect(overviewHtml).toContain('data-presentation-text-field="overview.phase.value"');
  expect(overviewHtml).toContain('data-presentation-text-field="overview.subPhase.value"');
  expect(overviewHtml).toContain("presentation-day-overview");
  expect(overviewHtml).toContain('data-presentation-text-field="medical.p1.name"');
  expect(overviewHtml).not.toContain("<h2>");
  expect(overviewHtml).toContain("presentation-load-value");
  expect(overviewHtml).toContain("Player participation");
  expect(overviewHtml).toContain("Physical load: Hard");
  expect(overviewHtml).toContain("is-load is-hard");
  expect(overviewHtml).toContain("Planned Load");
  expect(overviewHtml).not.toContain("<span>Load</span>");
  expect(overviewHtml).not.toContain("presentation-load-copy");
  expect(overviewHtml).not.toContain("<strong>Hard</strong>");
  expect(overviewHtml).not.toContain("presentation-overview-metric is-phase");
  expect(overviewHtml.indexOf("is-load")).toBeLessThan(overviewHtml.indexOf("presentation-day-overview"));
  expect(overviewHtml).toContain("presentation-medical-overview");
  expect(overviewHtml).not.toContain("<header>");
  expect(overviewHtml).not.toContain("Medical Plan");
  expect(overviewHtml).toContain("https://example.com/ada.jpg");
  expect(overviewHtml).toContain("100%");
  expect(overviewHtml).toContain("0%");
  expect(overviewHtml).toContain("Not recommended");
  expect(overviewHtml).toContain("presentation-block-flow");
  expect(overviewHtml).not.toContain("Overview block meta");
  expect(overviewHtml).not.toContain('data-presentation-text-field="overview.b1.meta"');
  expect(overviewHtml.indexOf("is-pitch")).toBeLessThan(overviewHtml.indexOf("is-video"));
  expect(overviewHtml.indexOf("presentation-day-overview")).toBeLessThan(overviewHtml.indexOf("presentation-block-flow"));
  expect(overviewHtml).not.toContain("30 min");
  expect(overviewHtml).not.toContain("Ready");
  expect(overviewHtml).toContain("periodization-pitch-icon is-ssg");
  expect(overviewHtml).toContain("periodization-pitch-highlight");
  expect(overviewHtml.indexOf("is-pitch")).toBeLessThan(overviewHtml.indexOf("presentation-block-flow"));
  expect(overviewHtml).toContain('data-presentation-text-field="overview.video.notes"');
  expect(overviewHtml).toContain("presentation-overview-video-notes");
  expect(overviewHtml).toContain("- Switches behind pressure");
  expect(overviewHtml).toContain("- Opposite fullback timing");
  expect(overviewHtml.indexOf("is-match-day")).toBeLessThan(overviewHtml.indexOf("presentation-block-flow"));
  expect(overviewHtml).not.toContain("is-focus");
  expect(overviewHtml).not.toContain("Main Focus");
  const complexOverviewHtml = renderer.renderOverviewSlide({
    ...model,
    periodization: {
      ...model.periodization,
      matchPhases: ["Out of Possession", "Offensive Transition", "Defensive Transition", "Set Pieces"],
      subPhases: ["High Press", "Block Defending", "Offensive Transition", "Defensive Transition", "Offensive Set Pieces"],
    },
  });
  const complexOverviewText = complexOverviewHtml.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  expect(complexOverviewHtml).toContain("presentation-day-phase-list");
  expect(complexOverviewHtml.match(/presentation-day-phase-item/g)).toHaveLength(4);
  expect(complexOverviewText).toContain("Out of Possession");
  expect(complexOverviewText).toContain("( High Press / Block Defending )");
  expect(complexOverviewText).toContain("Offensive Transition");
  expect(complexOverviewText).not.toContain("( Offensive Transition )");
  expect(complexOverviewText).toContain("Defensive Transition");
  expect(complexOverviewText).toContain("Set Pieces");
  expect(complexOverviewText).toContain("( Offensive Set Pieces )");
  const infoSlide = model.slides.find((slide) => slide.type === "info");
  const infoControlHtml = renderer.renderControlBar({ ...model, slideIndex: infoSlide.index });
  expect(infoControlHtml).toContain("data-presentation-delete-slide");
  expect(infoControlHtml).toContain('aria-label="Delete slide"');
  const infoHtml = renderer.renderInfoSlide(model, infoSlide);
  expect(infoHtml.indexOf("presentation-info-title")).toBeLessThan(infoHtml.indexOf("presentation-info-rule"));
  expect(infoHtml).toContain('data-presentation-info-field="title"');
  expect(infoHtml).toContain('data-presentation-text-field="info.title"');
  expect(infoHtml).toContain('data-presentation-text-field="info.body"');
  expect(infoHtml).toContain("--presentation-info-body-size: max(3.5rem, 4.375cqw);");
  const videoInfoHtml = renderer.renderInfoSlide(model, {
    ...infoSlide,
    id: "video-slide",
    infoSlide: {
      ...infoSlide.infoSlide,
      id: "video-slide",
      layout: "video",
      title: "Video Analysis",
      body: "- Press trigger",
      mediaKind: "video",
      mediaName: "analysis-clip.mp4",
      mediaSrc: "blob:analysis-clip",
    },
  });
  expect(videoInfoHtml).toContain("presentation-info-media-panel is-video has-media");
  expect(videoInfoHtml).toContain("<video");
  expect(videoInfoHtml).toContain("controls");
  expect(videoInfoHtml).toContain('src="blob:analysis-clip"');
  expect(videoInfoHtml).toContain("analysis-clip.mp4");
  expect(videoInfoHtml).toContain("Replace Video");
  const imageInfoHtml = renderer.renderInfoSlide(model, {
    ...infoSlide,
    id: "image-slide",
    infoSlide: {
      ...infoSlide.infoSlide,
      id: "image-slide",
      layout: "media",
      title: "Question",
      body: "Discussion prompt",
      mediaKind: "image",
      mediaName: "team-photo.png",
      mediaSrc: "blob:team-photo",
      mediaWidth: 126,
      mediaHeight: 118,
      mediaOffsetX: 4,
      mediaOffsetY: -3,
    },
  });
  expect(imageInfoHtml).toContain("presentation-info-media-panel is-image has-media");
  expect(imageInfoHtml).toContain('src="blob:team-photo"');
  expect(imageInfoHtml).toContain('alt=""');
  expect(imageInfoHtml).toContain("--presentation-info-media-width: 126%");
  expect(imageInfoHtml).toContain("--presentation-info-media-height: 118%");
  expect(imageInfoHtml.match(/data-presentation-resize-info-media=/g)).toHaveLength(8);
  expect(imageInfoHtml).not.toContain("team-photo.png");
  expect(renderer.renderInfoSlide(model, {
    ...infoSlide,
    id: "empty-image-slide",
    infoSlide: {
      ...infoSlide.infoSlide,
      id: "empty-image-slide",
      layout: "media",
      mediaKind: "image",
      mediaName: "",
      mediaSrc: "",
    },
  })).toContain("presentation-info-media-empty-mark");
  const missingImageHtml = renderer.renderInfoSlide(model, {
    ...infoSlide,
    id: "missing-image-slide",
    infoSlide: {
      ...infoSlide.infoSlide,
      id: "missing-image-slide",
      layout: "media",
      mediaKind: "image",
      mediaId: "local-image-1",
      mediaStatus: "missing",
    },
  });
  expect(missingImageHtml).toContain("presentation-info-media-panel is-image is-empty is-missing");
  expect(missingImageHtml).toContain("Image file missing");
  expect(missingImageHtml).toContain("Relink Image");
  const blankTitleHtml = renderer.renderInfoSlide(model, {
    ...infoSlide,
    infoSlide: {
      ...infoSlide.infoSlide,
      title: "",
    },
  });
  expect(blankTitleHtml).toContain('value=""');
  expect(blankTitleHtml).not.toContain('value="Team Information"');
  expect(renderer.renderInfoSlide({ ...model, presenting: true }, {
    ...infoSlide,
    id: "video-slide",
    infoSlide: {
      ...infoSlide.infoSlide,
      id: "video-slide",
      layout: "video",
      mediaKind: "video",
      mediaName: "analysis-clip.mp4",
      mediaSrc: "blob:analysis-clip",
    },
  })).not.toContain("Replace Video");
  expect(renderer.renderInfoSlide({ ...model, presenting: true }, {
    ...infoSlide,
    id: "image-slide",
    infoSlide: {
      ...infoSlide.infoSlide,
      id: "image-slide",
      layout: "media",
      mediaKind: "image",
      mediaName: "team-photo.png",
      mediaSrc: "blob:team-photo",
    },
  })).not.toContain("data-presentation-resize-info-media");
  const toolbarHtml = renderer.renderTextToolbar(model);
  expect(toolbarHtml).toContain("data-presentation-text-toolbar");
  expect(toolbarHtml).toContain("data-presentation-add-text-box");
  expect(toolbarHtml).toContain("presentation-keynote-tool");
  expect(toolbarHtml).toContain("data-presentation-active-font-size");
  expect(toolbarHtml).not.toContain("data-presentation-delete-text-box");
  expect(toolbarHtml).toContain("16 pt");
  expect(toolbarHtml).toContain("56 pt");
  expect(toolbarHtml).toContain("128 pt");
  expect(toolbarHtml).toContain("data-presentation-symbol-menu");
  expect(toolbarHtml).toContain("data-presentation-insert-symbol");
  expect(toolbarHtml).toContain("data-presentation-shape-menu");
  expect(toolbarHtml).toContain("data-presentation-add-shape");
  expect(toolbarHtml).toContain("data-presentation-color-menu");
  expect(toolbarHtml).not.toContain("presentation-quick-style-controls");
  expect(toolbarHtml).toContain("data-presentation-style-menu");
  expect(toolbarHtml).toContain("data-presentation-active-shape-fill");
  expect(toolbarHtml).toContain("data-presentation-active-shape-stroke");
  expect(toolbarHtml).toContain("data-presentation-active-shape-opacity");
  expect(toolbarHtml).toContain('data-presentation-style-field="backgroundColor"');
  expect(toolbarHtml).toContain('data-presentation-style-field="accentColor"');
  expect(toolbarHtml).not.toContain("New info slide");
  const shapeToolHtml = renderer.renderTextToolbar({ ...model, slideIndex: infoSlide.index, shapeDrawTool: "circle" });
  expect(shapeToolHtml).toContain('data-presentation-add-shape="circle"');
  expect(shapeToolHtml).toContain('aria-pressed="true"');
  const fullHtml = renderer.render({ ...model, slideIndex: infoSlide.index });
  expect(fullHtml).toContain("data-presentation-text-toolbar");
  expect(fullHtml).not.toContain("data-presentation-context-menu");
  expect(fullHtml).not.toContain("data-presentation-toggle-editor");
  expect(fullHtml).not.toContain("is-editor-open");
  const contextHtml = renderer.render({
    ...model,
    contextMenu: { slideId: infoSlide.id, targetType: "slide", x: 42, y: 64 },
    slideIndex: infoSlide.index,
  });
  expect(contextHtml).toContain("data-presentation-context-menu");
  expect(contextHtml).toContain('data-presentation-context-action="text"');
  expect(contextHtml).toContain('data-presentation-context-action="image"');
  expect(contextHtml).toContain('data-presentation-context-action="video"');
  expect(contextHtml).toContain('data-presentation-context-action="shape:rect"');
  expect(contextHtml).toContain('data-presentation-context-action="symbol:');
  expect(renderer.render({ ...model, contextMenu: { slideId: infoSlide.id, targetType: "slide", x: 42, y: 64 }, presenting: true })).not.toContain(
    "data-presentation-context-menu"
  );
  const blockHtml = renderer.renderBlockSlide(model, blockSlide);
  expect(blockHtml).toContain("data-exercise-visual");
  expect(blockHtml).toContain('data-landscape="false"');
  expect(exerciseVisualCalls.at(-1)?.options).toMatchObject({ large: true });
  expect(exerciseVisualCalls.at(-1)?.options.landscape).toBeUndefined();
  expect(blockHtml).toContain("Block 1");
  expect(blockHtml).not.toContain("10%+");
  expect(blockHtml).toContain("In Possession (Build Up)");
  expect(blockHtml).toContain("Out of Possession (Block Defending)");
  expect(blockHtml).not.toContain("In Possession (Build Up), Out of Possession");
  const multiSubPhaseHtml = renderer.renderBlockSlide(model, {
    ...blockSlide,
    block: {
      ...blockSlide.block,
      phase: "In Possession, Out of Possession",
      subPhase: "Build Up, Creating Phase, Block Defending, High Press",
    },
  });
  expect(multiSubPhaseHtml).toContain("In Possession (Build Up, Creating Phase)");
  expect(multiSubPhaseHtml).toContain("Out of Possession (Block Defending, High Press)");
  expect(multiSubPhaseHtml).not.toContain("Out of Possession (Creating Phase");
  expect(blockHtml).not.toContain("In Possession, Out of Possession / Build Up, Block Defending");
  const repeatedPhaseHtml = renderer.renderBlockSlide(model, {
    ...blockSlide,
    block: {
      ...blockSlide.block,
      phase: "Offensive Transition, Defensive Transition",
      subPhase: "Offensive Transition, Defensive Transition",
    },
  });
  expect(repeatedPhaseHtml).toContain("Offensive Transition\nDefensive Transition");
  expect(repeatedPhaseHtml).not.toContain("Offensive Transition (Offensive Transition)");
  expect(repeatedPhaseHtml).not.toContain("Defensive Transition (Defensive Transition)");
  expect(blockHtml).not.toContain("0% / Unavailable");
  expect(blockHtml).toContain('data-presentation-text-field="block.title"');
  expect(blockHtml).toContain('data-presentation-text-field="detail.principles.body"');
  expect(blockHtml).toContain('data-presentation-text-field="players.notInBlock.p2.name"');
  expect(blockHtml).not.toContain("30 min");
  expect(blockHtml).not.toContain("presentation-player-rule");
  expect(blockHtml).not.toContain("Focus");
  expect(blockHtml).not.toContain("5v2");
  expect(blockHtml).toContain("Team Principles & MG Principles");
  expect(blockHtml).toContain("presentation-detail-text");
  expect(blockHtml).toContain("- Scan early\n\n- Play forward when open");
  expect(blockHtml).not.toContain("<ul");
  expect(blockHtml).not.toContain("Coaching Points");
  expect(blockHtml).not.toContain("In this block");
  expect(blockHtml).toContain("Not in this block");
  expect(blockHtml).toContain("(1 Player)");
  expect(blockHtml).not.toContain("Ada Keeper");
  expect(blockHtml).not.toContain("Coach");
  expect(blockHtml).toContain("Bea Mid");
  expect(blockHtml).not.toContain("Unavailable Guest");
  expect(storage.has(dashboardPresentationStorageKey)).toBe(false);

  controller.writeDeckForDate("2026-06-02", (deck) => ({
    ...deck,
    infoSlides: [{ ...deck.infoSlides[0], title: "Daily Info", body: "- Arrival" }],
  }));

  expect(storage.get(dashboardPresentationStorageKey).decks["2026-06-02"].infoSlides[0]).toMatchObject({
    title: "Daily Info",
    body: "- Arrival",
  });

  controller.writeDeckForDate("2026-06-02", (deck) => ({
    ...deck,
    slideOrder: ["cover", "overview", deck.infoSlides[0].id, "b1"],
  }));
  expect(controller.buildModel().slides.map((slide) => slide.type)).toEqual(["cover", "overview", "info", "block"]);
  expect(storage.get(dashboardPresentationStorageKey).decks["2026-06-02"].slideOrder).toEqual([
    "cover",
    "overview",
    "info-2026-06-02-main",
    "b1",
  ]);

  controller.writeDeckForDate("2026-06-02", (deck) => ({
    ...deck,
    slideStyles: {
      ...deck.slideStyles,
      cover: {
        theme: "matchday",
        accentColor: "#f59e0b",
        textColor: "#ffffff",
        backgroundColor: "#14110b",
        glowColor: "#d92d3f",
      },
    },
  }));
  const styledModel = controller.buildModel();
  expect(styledModel.slides[0].style).toMatchObject({
    theme: "matchday",
    accentColor: "#f59e0b",
    backgroundColor: "#14110b",
    glowColor: "#d92d3f",
  });
  expect(renderer.renderCoverSlide(styledModel)).toContain("is-theme-matchday");

  controller.writeDeckForDate("2026-06-02", (deck) => ({
    ...deck,
    textOverrides: {
      cover: {
        "cover.title": "Custom Briefing",
      },
      overview: {
        "overview.heading": "Daily Flow",
        "overview.phase.value": "Custom Phase",
        "medical.p1.name": "Display Keeper",
        "medical.p1.percentage": "0%",
      },
      b1: {
        "block.label": "Block 1 (10%+)",
        "block.title": "Custom Rondo",
        "detail.principles.body": "Play forward\n\nProtect center",
        "players.notInBlock.p2.name": "Display Mid",
        "players.notInBlock.p2.meta": "CM / 0% / Modified",
      },
    },
  }));
  const editableModel = controller.buildModel();
  const editableOverviewHtml = renderer.renderOverviewSlide(editableModel, editableModel.slides.find((slide) => slide.type === "overview"));
  expect(renderer.renderCoverSlide(editableModel)).toContain("Custom Briefing");
  expect(editableOverviewHtml).toContain("Daily Flow");
  expect(editableOverviewHtml).toContain("Custom Phase");
  expect(editableOverviewHtml).toContain("Display Keeper");
  expect(editableOverviewHtml).toContain(">100%");
  expect(editableOverviewHtml).not.toContain('data-presentation-text-field="medical.p1.percentage"');
  expect(renderer.renderBlockSlide(editableModel, editableModel.slides.find((slide) => slide.type === "block"))).toContain("Custom Rondo");
  expect(renderer.renderBlockSlide(editableModel, editableModel.slides.find((slide) => slide.type === "block"))).not.toContain("10%+");
  expect(renderer.renderBlockSlide(editableModel, editableModel.slides.find((slide) => slide.type === "block"))).toContain("Play forward");
  expect(renderer.renderBlockSlide(editableModel, editableModel.slides.find((slide) => slide.type === "block"))).toContain("Play forward\n\nProtect center");
  expect(renderer.renderBlockSlide(editableModel, editableModel.slides.find((slide) => slide.type === "block"))).toContain("Display Mid");
  expect(renderer.renderBlockSlide(editableModel, editableModel.slides.find((slide) => slide.type === "block"))).toContain("CM / Modified");
  expect(renderer.renderBlockSlide(editableModel, editableModel.slides.find((slide) => slide.type === "block"))).not.toContain("CM / 0% / Modified");
  const editableBlockSlide = editableModel.slides.find((slide) => slide.type === "block");
  const hiddenPrinciplesHtml = renderer.renderBlockSlide(editableModel, {
    ...editableBlockSlide,
    textOverrides: {
      ...editableBlockSlide.textOverrides,
      "detail.principles.body": "",
    },
  });
  expect(hiddenPrinciplesHtml).not.toContain("Team Principles & MG Principles");
  expect(hiddenPrinciplesHtml).not.toContain("Play forward");

  controller.writeDeckForDate("2026-06-02", (deck) => ({
    ...deck,
    textBoxes: {
      ...deck.textBoxes,
      cover: [
        { id: "note-1", text: "Free note", x: 50, y: 40, width: 30, fontSize: 32, textColor: "#ffffff" },
        { id: "symbol-1", kind: "symbol", text: "♥", x: 18, y: 18, width: 14, fontSize: 88, textColor: "#ffffff" },
        { id: "image-1", kind: "image", text: "session-board.png", mediaName: "session-board.png", x: 10, y: 50, width: 24, height: 20, fontSize: 24, textColor: "#ffffff" },
      ],
    },
    shapes: {
      ...deck.shapes,
      cover: [{ id: "shape-1", type: "circle", x: 18, y: 20, width: 10, height: 10, fillColor: "#f59e0b", opacity: 55, strokeColor: "#ffffff" }],
    },
    textFieldStyles: {
      ...deck.textFieldStyles,
      cover: {
        ...(deck.textFieldStyles?.cover || {}),
        "cover.title": { fontSize: 64, textColor: "#38bdf8" },
      },
    },
  }));
  const styledTextModel = controller.buildModel();
  styledTextModel.slides.find((slide) => slide.id === "cover").textBoxes.find((box) => box.id === "image-1").mediaSrc = "blob:session-board";
  const styledCoverHtml = renderer.renderCoverSlide(styledTextModel);
  expect(styledCoverHtml).toContain("presentation-free-text-box");
  expect(styledCoverHtml).toContain("presentation-shape-layer");
  expect(styledCoverHtml).toContain("presentation-slide-shape is-circle");
  expect(styledCoverHtml).toContain('data-presentation-shape-id="shape-1"');
  expect(styledCoverHtml).toContain('data-presentation-resize-shape="shape-1"');
  expect(styledCoverHtml.match(/data-presentation-resize-shape="shape-1"/g)).toHaveLength(8);
  expect(styledCoverHtml).toContain('data-presentation-resize-axis="nw"');
  expect(styledCoverHtml).toContain('data-presentation-resize-axis="se"');
  expect(styledCoverHtml).toContain("--presentation-shape-fill: #f59e0b");
  expect(styledCoverHtml).toContain("--presentation-shape-opacity: 0.55");
  expect(styledCoverHtml).toContain("presentation-free-text-box-shell");
  expect(styledCoverHtml).toContain("Free note");
  expect(styledCoverHtml).toContain('data-presentation-text-box-id="note-1"');
  expect(styledCoverHtml).toContain('data-presentation-drag-text-box="note-1"');
  expect(styledCoverHtml).toContain('data-presentation-resize-text-box="note-1"');
  expect(styledCoverHtml.match(/data-presentation-resize-text-box="note-1"/g)).toHaveLength(8);
  expect(styledCoverHtml).toContain('data-presentation-text-box-kind="text"');
  expect(styledCoverHtml).toContain('data-presentation-text-box-kind="symbol"');
  expect(styledCoverHtml).toContain('data-presentation-text-box-kind="image"');
  expect(styledCoverHtml).toContain("presentation-local-media-box is-image");
  expect(styledCoverHtml).toContain('src="blob:session-board"');
  expect(styledCoverHtml).toContain("session-board.png");
  expect(styledCoverHtml).toContain('data-presentation-text-box-id="symbol-1" data-presentation-drag-text-box="symbol-1"');
  expect(styledCoverHtml).toContain('data-presentation-resize-text-box="symbol-1"');
  expect(styledCoverHtml.match(/data-presentation-resize-text-box="symbol-1"/g)).toHaveLength(8);
  expect(styledCoverHtml).not.toContain("presentation-text-box-drag-handle");
  expect(styledCoverHtml).toContain("presentation-text-box-edge-handle is-top");
  expect(styledCoverHtml).toContain("presentation-text-box-edge-handle is-left");
  expect(styledCoverHtml).toContain('data-presentation-text-field="textbox.note-1.text"');
  expect(styledCoverHtml).toContain("left: 50%; top: 40%; width: 30%;");
  expect(styledCoverHtml).toContain("--presentation-editable-font-size: 4rem");
  expect(styledCoverHtml).toContain("--presentation-editable-font-size: 2rem");
  expect(styledCoverHtml).toContain("color: #38bdf8;");
  expect(styledCoverHtml).toContain("color: #ffffff;");
  const activeCoverTextHtml = renderer.renderCoverSlide({
    ...styledTextModel,
    activeTextTarget: { slideId: "cover", field: "cover.title" },
  });
  expect(activeCoverTextHtml).toContain('data-presentation-text-object="cover.title"');
  expect(activeCoverTextHtml).toContain('data-presentation-drag-text-field="cover.title"');
  expect(activeCoverTextHtml).toContain('data-presentation-resize-text-field="cover.title"');
  expect(activeCoverTextHtml.match(/data-presentation-resize-text-field="cover.title"/g)).toHaveLength(8);
  expect(renderer.renderCoverSlide({
    ...styledTextModel,
    activeShapeTarget: { slideId: "cover", shapeId: "shape-1" },
    activeTextTarget: { slideId: "cover", textBoxId: "note-1" },
  })).toContain("is-selected");

  expect(normalizePresentationSlideStyle({
    theme: "custom",
    backgroundColor: "#f8fafc",
    textColor: "#ffffff",
  }).textColor).toBe("#111827");
  expect(normalizePresentationSlideStyle({
    theme: "custom",
    backgroundColor: "#08120f",
    textColor: "#111827",
  }).textColor).toBe("#f8fafc");
  expect(isReadablePresentationTextColor("#f8fafc", "#111827")).toBe(true);

  controller.writeDeckForDate("2026-06-02", (deck) => ({
    ...deck,
    slideStyles: {
      ...deck.slideStyles,
      cover: {
        theme: "custom",
        accentColor: "#2563eb",
        textColor: "#ffffff",
        backgroundColor: "#f8fafc",
        glowColor: "#bfdbfe",
      },
    },
    textBoxes: {
      ...deck.textBoxes,
      cover: [{ id: "light-note", text: "Readable on light", x: 18, y: 22, width: 38, fontSize: 32, textColor: "#ffffff" }],
    },
    textFieldStyles: {
      ...deck.textFieldStyles,
      cover: {
        ...(deck.textFieldStyles?.cover || {}),
        "cover.title": { fontSize: 64, textColor: "#ffffff" },
      },
    },
  }));
  const lightThemeModel = controller.buildModel();
  const lightThemeHtml = renderer.renderCoverSlide(lightThemeModel);
  expect(lightThemeHtml).toContain("--presentation-slide-text: #111827;");
  expect(lightThemeHtml.match(/color: #111827;/g)?.length || 0).toBeGreaterThanOrEqual(2);

  controller.writeDeckForDate("2026-06-02", (deck) => ({
    ...deck,
    infoSlides: [],
  }));
  expect(storage.get(dashboardPresentationStorageKey).decks["2026-06-02"].infoSlides).toEqual([]);
  expect(controller.buildModel().slides.map((slide) => slide.type)).toEqual(["cover", "overview", "block"]);
});

test("Leaderboard layout reads the current standings and presents every scorer after the podium", () => {
  const dateValue = "2026-09-01";
  const storage = new Map([
    [dashboardPresentationStorageKey, {
      decks: {
        [dateValue]: {
          infoSlides: [{ id: "leaderboard-slide", layout: "leaderboard", title: "Leaderboard" }],
          slideOrder: ["cover", "leaderboard-slide", "overview"],
        },
      },
    }],
  ]);
  const harness = createDocumentHarness();
  const renderer = createPresentationModeRenderer();
  const standings = [
    { playerId: "p1", name: "Ada Forward", number: "9", position: "Forward", photoUrl: "/ada.jpg", points: 12, rank: 1 },
    { playerId: "p2", name: "Bea Midfielder", number: "8", position: "Midfielder", points: 12, rank: 1 },
    { playerId: "p3", name: "Cara Defender", number: "4", position: "Defender", points: 12, rank: 1 },
    { playerId: "p4", name: "Dana Keeper", number: "1", position: "Goalkeeper", points: 5, rank: 4 },
    { playerId: "p5", name: "Eli Winger", number: "11", position: "Forward", points: 3, rank: 5 },
  ];
  const controller = createPresentationModeController({
    documentRef: harness.documentRef,
    win: {},
    renderer,
    readJson: (key, fallback) => storage.get(key) || fallback,
    writeJson: (key, value) => storage.set(key, value),
    getTodayValue: () => dateValue,
    getSessionForDate: () => ({ title: "Team Meeting", blocks: [] }),
    canViewLeaderboard: () => true,
    getLeaderboardSnapshot: () => ({
      status: "ready",
      month: "2026-09",
      monthLabel: "September 2026",
      teamName: "North Carolina Courage",
      teamLogoUrl: "/ncc.png",
      requestError: "",
      standings,
    }),
  });

  controller.open(dateValue);
  const model = controller.buildModel();
  const slide = model.slides.find((item) => item.type === "leaderboard");
  const controls = renderer.renderControlBar(model);
  const markup = renderer.renderLeaderboardSlide({ ...model, slideIndex: slide.index }, slide);

  expect(model.canViewLeaderboard).toBe(true);
  expect(slide.leaderboard.standings).toEqual(standings);
  expect(availableSlideTemplates(model).map(item => item.value)).toContain('leaderboard');
  expect(markup).not.toContain("presentation-leaderboard-trophy");
  expect(markup).not.toContain("Monthly competition");
  expect(markup).toContain("presentation-leaderboard-podium");
  expect((markup.match(/presentation-leaderboard-rank is-tone-gold/g) || []).length).toBe(3);
  expect(markup).toContain('aria-label="Joint rank 1"');
  expect(markup).toContain('aria-label="Rank 4">4th</span>');
  expect(markup).toContain("presentation-leaderboard-standing-points");
  expect(markup).toContain("September 2026");
  expect(markup).toContain('data-presentation-text-field="leaderboard.title"');
  expect(markup).toContain('src="/ada.jpg"');
  standings.forEach((player) => expect(markup).toContain(player.name));
  expect(markup.indexOf("Ada Forward")).toBeLessThan(markup.indexOf("Dana Keeper"));
  expect(markup).toContain("presentation-leaderboard-standing-grid");

  const tieBreakStandings = [
    { playerId: "leader", name: "Leader Center", points: 8, rank: 1, lastScoredOn: "2026-09-17" },
    { playerId: "newer", name: "Newer Second", points: 7, rank: 2, lastScoredOn: "2026-09-18" },
    { playerId: "older", name: "Older Third", points: 7, rank: 2, lastScoredOn: "2026-09-16" },
  ];
  const tieBreakMarkup = renderer.renderLeaderboardSlide({
    ...model,
    slideIndex: slide.index,
  }, {
    ...slide,
    leaderboard: { ...slide.leaderboard, standings: tieBreakStandings },
  });
  expect(tieBreakMarkup.indexOf("Newer Second")).toBeLessThan(tieBreakMarkup.indexOf("Leader Center"));
  expect(tieBreakMarkup.indexOf("Leader Center")).toBeLessThan(tieBreakMarkup.indexOf("Older Third"));
  expect(tieBreakMarkup).toContain("is-podium-left");
  expect(tieBreakMarkup).toContain("is-podium-center");
  expect(tieBreakMarkup).toContain("is-podium-right");
});

test("Presentation Mode uses the shared warm-up and block thresholds", () => {
  const harness = createDocumentHarness();
  const blocks = [
    { id: "warm-up", label: "Warm Up", title: "Activation" },
    { id: "block-1", label: "Block 1", title: "Technical" },
    { id: "block-2", label: "Block 2", title: "Possession" },
    { id: "block-3", label: "Block 3", title: "Game preparation" },
    { id: "block-4", label: "Block 4", title: "Full training" },
  ];
  const controller = createPresentationModeController({
    documentRef: harness.documentRef,
    win: {},
    renderer: { render: () => "" },
    readJson: (_key, fallback) => fallback,
    writeJson: () => {},
    getTodayValue: () => "2026-06-02",
    getSessionForDate: () => ({ title: "Training", blocks }),
    getAvailabilityItems: () => [10, 25, 50, 75, 100].map((participation) => ({
      player: { id: `p-${participation}`, name: `Player ${participation}`, position: "Forward" },
      record: { id: `r-${participation}` },
      participation,
      status: { label: `${participation}%` },
    })),
  });

  const slides = controller.buildModel().slides.filter((slide) => slide.type === "block");
  const plannedNames = (index) => slides[index].playerSummary.plannedPlayers.map((item) => item.player.name);

  expect(slides.map((slide) => slide.playerSummary.rule)).toEqual([
    { blockNumber: 0, label: "Warm Up", valueLabel: "10%+", min: 10 },
    { blockNumber: 1, label: "Block 1", valueLabel: "25%+", min: 25 },
    { blockNumber: 2, label: "Block 2", valueLabel: "50%+", min: 50 },
    { blockNumber: 3, label: "Block 3", valueLabel: "75%+", min: 75 },
    { blockNumber: 4, label: "Block 4", valueLabel: "100%", min: 100 },
  ]);
  expect(plannedNames(0)).toContain("Player 10");
  expect(plannedNames(1)).not.toContain("Player 10");
  expect(plannedNames(1)).toContain("Player 25");
  expect(plannedNames(4)).toEqual(["Player 100"]);
});

test("Presentation Mode copies a complete custom slide to another date without changing either deck", () => {
  const sourceDeck = {
    infoSlides: [{ id: "source-slide", layout: "starting-xi", title: "Starting XI", formation: "4-3-3", lineup: { gk: "p1" } }],
    slideStyles: { "source-slide": { theme: "matchday", accentColor: "#22c55e" } },
    shapes: { "source-slide": [{ id: "shape-1", type: "rect", x: 10, y: 12 }] },
    textBoxes: { "source-slide": [{ id: "note-1", text: "Press high" }] },
    textFieldStyles: { "source-slide": { "info.title": { fontSize: 64 } } },
    textOverrides: { "source-slide": { "info.title": "Final XI" } },
    textOverrideUpdatedAt: { "source-slide": { "info.title": "2026-08-24T18:00:00.000Z" } },
  };
  const targetDeck = {
    infoSlides: [{ id: "target-info", layout: "bullets", title: "MD-1 notes" }],
    slideOrder: ["cover", "target-info", "overview"],
    slideStyles: { "target-info": { theme: "whiteboard" } },
  };
  const sourceSnapshot = structuredClone(sourceDeck);
  const targetSnapshot = structuredClone(targetDeck);

  const result = copyPresentationSlideToDeck({
    sourceDeck,
    targetDeck,
    sourceSlideId: "source-slide",
    targetDateValue: "2026-08-25",
    targetSlideOrder: targetDeck.slideOrder,
    timestamp: 1787594400000,
  });

  expect(result.copiedSlideId).toBe("info-2026-08-25-starting-xi-1787594400000");
  expect(sourceDeck).toEqual(sourceSnapshot);
  expect(targetDeck).toEqual(targetSnapshot);
  expect(result.deck.infoSlides.map((slide) => slide.id)).toEqual(["target-info", result.copiedSlideId]);
  expect(result.deck.slideOrder).toEqual(["cover", "target-info", "overview", result.copiedSlideId]);
  expect(result.deck.infoSlides[1]).toMatchObject({ layout: "starting-xi", title: "Starting XI", formation: "4-3-3" });
  expect(result.deck.slideStyles["target-info"]).toEqual({ theme: "whiteboard" });
  expect(result.deck.slideStyles[result.copiedSlideId]).toEqual(sourceDeck.slideStyles["source-slide"]);
  expect(result.deck.shapes[result.copiedSlideId]).toEqual(sourceDeck.shapes["source-slide"]);
  expect(result.deck.textBoxes[result.copiedSlideId]).toEqual(sourceDeck.textBoxes["source-slide"]);
  expect(result.deck.textFieldStyles[result.copiedSlideId]).toEqual(sourceDeck.textFieldStyles["source-slide"]);
  expect(result.deck.textOverrides[result.copiedSlideId]).toEqual(sourceDeck.textOverrides["source-slide"]);
  expect(result.deck.textOverrideUpdatedAt[result.copiedSlideId]).toEqual(sourceDeck.textOverrideUpdatedAt["source-slide"]);
});

test("Presentation Mode renders separate Match Squad and Starting XI custom slides", () => {
  const storage = new Map();
  const harness = createDocumentHarness();
  const renderer = createPresentationModeRenderer({
    escapeHtml: (value) => String(value ?? ""),
    renderExerciseVisual: () => "<div></div>",
  });
  storage.set(dashboardPresentationStorageKey, {
    schema: "footballscience-presentation-mode-v1",
    version: 1,
    decks: {
      "2026-06-03": {
        updatedAt: "2026-06-03T10:00:00.000Z",
        infoSlides: [
          {
            id: "qa-match-squad",
            layout: "match-squad",
            title: "Match Squad",
            matchSquadPlayerIds: ["p3", "p5", "p2", "p1", "p4"],
            accentColor: "#22c55e",
            textColor: "#f8fafc",
          },
          {
            id: "qa-starting-xi",
            layout: "starting-xi",
            title: "Starting XI",
            formation: "4-3-3",
            lineup: {
              gk: "p1",
              st: "p3",
              rw: "p4",
            },
            accentColor: "#22c55e",
            textColor: "#f8fafc",
          },
        ],
      },
    },
  });
  const controller = createPresentationModeController({
    documentRef: harness.documentRef,
    win: {},
    renderer,
    readJson: (key, fallback) => storage.get(key) || fallback,
    writeJson: (key, value) => storage.set(key, value),
    getTodayValue: () => "2026-06-03",
    getPasses: () => [],
    getSessionForDate: () => ({ title: "Matchday", blocks: [] }),
    getScheduleEventsForDate: (dateValue) =>
      dateValue === "2026-06-04"
        ? [{ date: "2026-06-04", title: "NCC vs Gotham", type: "match" }]
        : [],
    getPeriodizationDay: () => ({}),
    getAvailabilityItems: () => [
      { player: { id: "p1", name: "Ada Keeper", number: "1", position: "Goalkeeper", photoUrl: "https://example.com/keeper.jpg" }, participation: 100 },
      { player: { id: "p2", name: "Bea Defender", number: "4", position: "Defender", photoUrl: "https://example.com/defender.jpg" }, participation: 100 },
      { player: { id: "p3", name: "Zoe Striker", number: "9", position: "Forward", photoUrl: "https://example.com/striker.jpg" }, participation: 100 },
      { player: { id: "p4", name: "Cara Winger", number: "11", position: "Forward", photoUrl: "https://example.com/winger.jpg" }, participation: 100 },
      { player: { id: "p5", name: "Mia Eight", number: "8", position: "Midfielder", photoUrl: "https://example.com/midfielder.jpg" }, participation: 100 },
    ],
    getTeamName: () => "North Carolina Courage",
    getTeamLogoUrl: () => "assets/football-science-logo.png",
  });

  controller.open("2026-06-03");

  const model = controller.buildModel();
  expect(model.slides.map((slide) => slide.type)).toEqual(["cover", "match-squad", "lineup", "overview"]);
  const matchSquadSlide = model.slides.find((slide) => slide.type === "match-squad");
  const lineupSlide = model.slides.find((slide) => slide.type === "lineup");
  expect(matchSquadSlide.matchSquad.selectedPlayers.map((player) => player.name)).toEqual([
    "Ada Keeper",
    "Bea Defender",
    "Mia Eight",
    "Zoe Striker",
    "Cara Winger",
  ]);
  expect(lineupSlide.lineup.slots).toHaveLength(11);
  expect(lineupSlide.lineup.playerOptions.map((player) => player.id)).toEqual(["p1", "p2", "p5", "p3", "p4"]);
  expect(lineupSlide.lineup.sourceLabel).toBe("Match Squad");
  expect(lineupSlide.lineup.slots.find((slot) => slot.id === "gk").player.name).toBe("Ada Keeper");
  expect(lineupSlide.lineup.slots.find((slot) => slot.id === "st").player.number).toBe("9");

  const matchSquadHtml = renderer.renderMatchSquadSlide(model, matchSquadSlide);
  expect(matchSquadHtml).toContain("presentation-match-squad-layout");
  expect(matchSquadHtml).toContain("Roster vs Gotham");
  expect(matchSquadHtml).toContain("Thursday, 4 June 2026");
  expect(matchSquadHtml).toContain("data-presentation-print-match-squad");
  expect(matchSquadHtml).toContain("data-presentation-match-squad-player=\"p1\"");
  expect(matchSquadHtml).toContain("https://example.com/keeper.jpg");
  expect(matchSquadHtml).toContain("#1 Keeper");
  expect(matchSquadHtml).toContain("5 players selected");
  const presentingMatchSquadHtml = renderer.renderMatchSquadSlide({ ...model, presenting: true }, matchSquadSlide);
  expect(presentingMatchSquadHtml).not.toContain("presentation-match-squad-selector");
  expect(presentingMatchSquadHtml).not.toContain("data-presentation-print-match-squad");
  expect(presentingMatchSquadHtml).not.toContain("players selected");

  const lineupHtml = renderer.renderLineupSlide(model, lineupSlide);
  expect(lineupHtml).toContain("presentation-lineup-layout");
  expect(lineupHtml).toContain("Starting XI vs Gotham");
  expect(lineupHtml).toContain("Thursday, 4 June 2026");
  expect(lineupHtml).toContain("presentation-lineup-pitch");
  expect(lineupHtml).toContain("data-presentation-lineup-formation");
  expect(lineupHtml).toContain("data-presentation-lineup-player");
  expect(lineupHtml).not.toContain("4-3-3 / 11 players");
  expect(lineupHtml).not.toContain("Full squad");
  expect(lineupHtml).toContain("#9 Striker");
  expect(lineupHtml.match(/class="presentation-lineup-slot/g)).toHaveLength(11);
  expect(renderer.renderLineupSlide({ ...model, presenting: true }, lineupSlide)).not.toContain("data-presentation-lineup-player");
  expect(renderer.renderControlBar({ ...model, slideIndex: lineupSlide.index })).toContain('aria-label="Delete slide"');

  controller.open("2026-06-03", "team", { slideType: "starting-xi" });
  const targetedLineupModel = controller.buildModel();
  expect(targetedLineupModel.slides[targetedLineupModel.slideIndex]?.type).toBe("lineup");

  controller.open("2026-06-03", "team", { slideType: "match-squad" });
  const targetedSquadModel = controller.buildModel();
  expect(targetedSquadModel.slides[targetedSquadModel.slideIndex]?.type).toBe("match-squad");

  controller.open("2026-06-05", "team", { slideType: "starting-xi", createIfMissing: true });
  const createdLineupModel = controller.buildModel();
  expect(createdLineupModel.slides[createdLineupModel.slideIndex]?.type).toBe("lineup");
  expect(storage.get(dashboardPresentationStorageKey).decks["2026-06-05"].infoSlides.filter((slide) => slide.layout === "starting-xi")).toHaveLength(1);

  controller.open("2026-06-05", "team", { slideType: "starting-xi", createIfMissing: true });
  expect(storage.get(dashboardPresentationStorageKey).decks["2026-06-05"].infoSlides.filter((slide) => slide.layout === "starting-xi")).toHaveLength(1);
});

test("Presentation Mode keeps Technical Staff Meeting decks separate from Team Meeting", () => {
  const storage = new Map();
  const harness = createDocumentHarness();
  const renderer = createPresentationModeRenderer({
    escapeHtml: (value) => String(value ?? ""),
    renderExerciseVisual: () => "<div></div>",
  });
  const controller = createPresentationModeController({
    documentRef: harness.documentRef,
    win: {},
    renderer,
    readJson: (key, fallback) => storage.get(key) || fallback,
    writeJson: (key, value) => storage.set(key, value),
    getTodayValue: () => "2026-06-02",
    getPasses: () => [{ dateValue: "2026-06-02", dateLabel: "Tue 2 Jun", title: "Training", blockCount: 0, totalMinutes: 0 }],
    getSessionForDate: () => ({ title: "Training Session", blocks: [] }),
    getTeamName: () => "North Carolina Courage",
    getTeamLogoUrl: () => "assets/football-science-logo.png",
  });

  controller.open("2026-06-02", "technical");
  const technicalModel = controller.buildModel();
  expect(technicalModel.meetingType).toBe("technical");
  expect(technicalModel.meetingLabel).toBe("Technical Staff Meeting");
  expect(technicalModel.sessionTitle).toBe("Technical Staff Meeting");
  expect(technicalModel.trainingTitle).toBe("Training Session");
  expect(technicalModel.slides.find((slide) => slide.type === "info")?.infoSlide.title).toBe("Technical Notes");

  controller.writeDeckForDate("2026-06-02", (deck) => ({
    ...deck,
    infoSlides: [
      {
        ...deck.infoSlides[0],
        title: "Staff Agenda",
        body: "- Game model\n- Player decisions",
      },
    ],
  }));

  const storedTechnicalDeck = storage.get(dashboardPresentationStorageKey).meetingDecks.technical["2026-06-02"];
  expect(storedTechnicalDeck.infoSlides[0]).toMatchObject({
    title: "Staff Agenda",
    body: "- Game model\n- Player decisions",
  });
  expect(storage.get(dashboardPresentationStorageKey).decks["2026-06-02"]).toBeUndefined();

  controller.open("2026-06-02", "team");
  const teamModel = controller.buildModel();
  expect(teamModel.meetingType).toBe("team");
  expect(teamModel.sessionTitle).toBe("Training Session");
  expect(teamModel.passTypeLabel).toBe("Training briefing");
  expect(teamModel.slides.find((slide) => slide.type === "info")?.infoSlide.title).toBe("Team Information");
});

test("Presentation Mode central merge preserves newer blank text overrides", () => {
  const localValue = JSON.stringify({
    schema: "footballscience-presentation-mode-v1",
    version: 1,
    decks: {
      "2026-08-12": {
        updatedAt: "2026-08-12T10:04:00.000Z",
        infoSlides: [],
        textOverrides: {
          "block-1": {
            "detail.principles.body": "",
          },
        },
        textOverrideUpdatedAt: {
          "block-1": {
            "detail.principles.body": "2026-08-12T10:04:00.000Z",
          },
        },
      },
    },
  });
  const syncedValue = JSON.stringify({
    schema: "footballscience-presentation-mode-v1",
    version: 1,
    decks: {
      "2026-08-12": {
        updatedAt: "2026-08-12T10:05:00.000Z",
        infoSlides: [],
        textOverrides: {
          "block-1": {
            "detail.principles.body": "Coaching Points: Pressing player should force play wide.",
            "block.title": "Press-Cover Game",
          },
        },
        textOverrideUpdatedAt: {
          "block-1": {
            "block.title": "2026-08-12T10:05:00.000Z",
          },
        },
      },
    },
  });

  const merged = JSON.parse(mergeDashboardPresentationStatePreservingLocalEdits(localValue, syncedValue));

  expect(merged.decks["2026-08-12"].textOverrides["block-1"]["detail.principles.body"]).toBe("");
  expect(merged.decks["2026-08-12"].textOverrides["block-1"]["block.title"]).toBe("Press-Cover Game");
});

test("Presentation Mode central merge preserves newer blank info fields and local media references", () => {
  const localValue = JSON.stringify({
    schema: "footballscience-presentation-mode-v1",
    version: 1,
    decks: {
      "2026-08-12": {
        updatedAt: "2026-08-12T10:04:00.000Z",
        infoSlides: [
          {
            id: "info-main",
            layout: "media",
            title: "",
            body: "",
            mediaKind: "image",
            mediaId: "local-image-1",
            mediaLocal: true,
            mediaName: "board.png",
            fieldUpdatedAt: {
              title: "2026-08-12T10:04:00.000Z",
              body: "2026-08-12T10:04:00.000Z",
              layout: "2026-08-12T10:04:00.000Z",
              mediaKind: "2026-08-12T10:04:00.000Z",
              mediaId: "2026-08-12T10:04:00.000Z",
              mediaLocal: "2026-08-12T10:04:00.000Z",
              mediaName: "2026-08-12T10:04:00.000Z",
            },
          },
        ],
      },
    },
  });
  const syncedValue = JSON.stringify({
    schema: "footballscience-presentation-mode-v1",
    version: 1,
    decks: {
      "2026-08-12": {
        updatedAt: "2026-08-12T10:05:00.000Z",
        infoSlides: [
          {
            id: "info-main",
            layout: "bullets",
            title: "Team Information",
            body: "Old coaching text",
          },
        ],
      },
    },
  });

  const merged = JSON.parse(mergeDashboardPresentationStatePreservingLocalEdits(localValue, syncedValue));
  const slide = merged.decks["2026-08-12"].infoSlides[0];

  expect(slide.title).toBe("");
  expect(slide.body).toBe("");
  expect(slide.layout).toBe("media");
  expect(slide.mediaId).toBe("local-image-1");
  expect(slide.mediaLocal).toBe(true);
  expect(slide.mediaName).toBe("board.png");
});

test("Presentation Mode central merge preserves Technical Staff Meeting decks", () => {
  const localValue = JSON.stringify({
    schema: "footballscience-presentation-mode-v1",
    version: 1,
    meetingDecks: {
      technical: {
        "2026-08-12": {
          updatedAt: "2026-08-12T10:10:00.000Z",
          infoSlides: [
            {
              id: "technical-2026-08-12-main",
              title: "Staff Agenda",
              body: "- Local",
              layout: "bullets",
            },
          ],
          textOverrides: {
            overview: {
              "overview.video": "Local video note",
            },
          },
          textOverrideUpdatedAt: {
            overview: {
              "overview.video": "2026-08-12T10:10:00.000Z",
            },
          },
        },
      },
    },
  });
  const syncedValue = JSON.stringify({
    schema: "footballscience-presentation-mode-v1",
    version: 1,
    meetingDecks: {
      technical: {
        "2026-08-12": {
          updatedAt: "2026-08-12T10:00:00.000Z",
          infoSlides: [
            {
              id: "technical-2026-08-12-main",
              title: "Old Staff Agenda",
              body: "- Synced",
              layout: "bullets",
            },
          ],
          textOverrides: {
            overview: {
              "overview.video": "Synced video note",
            },
          },
        },
      },
    },
  });

  const merged = JSON.parse(mergeDashboardPresentationStatePreservingLocalEdits(localValue, syncedValue));

  expect(merged.meetingDecks.technical["2026-08-12"].infoSlides[0].title).toBe("Staff Agenda");
  expect(merged.meetingDecks.technical["2026-08-12"].textOverrides.overview["overview.video"]).toBe("Local video note");
});

test("Team Meeting links and deduplicates a live Set Pieces variant", () => {
  const play = createSetPiecePlay({
    title: "Near-post corner",
    restart: "corner",
    pitchView: "attacking-half",
    playerMarkerMode: "initials",
  });
  const variant = play.variants[0];
  variant.title = "Screen the keeper";
  variant.phases[0].elements.push({
    id: "slot-a",
    kind: "home-player",
    x: 82,
    y: 16,
    profileId: "player-a",
    label: "OLD",
    role: "Near post",
  });
  variant.phases[0].drawings.push({
    id: "run-a",
    type: "run",
    actorId: "slot-a",
    startX: 82,
    startY: 16,
    endX: 92,
    endY: 22,
  });
  const secondPhase = duplicateSetPiecePhase(variant.phases[0], 1);
  secondPhase.title = "Attack delivery";
  secondPhase.elements[0].x = 92;
  secondPhase.elements[0].y = 22;
  variant.phases.push(secondPhase);
  const setPiecesState = normalizeSetPiecesState({ activePlayId: play.id, plays: [play] });
  const storage = new Map();
  const harness = createDocumentHarness();
  const renderer = createPresentationModeRenderer();
  const controller = createPresentationModeController({
    documentRef: harness.documentRef,
    win: {},
    renderer,
    readJson: (key, fallback) => storage.get(key) || fallback,
    writeJson: (key, value) => storage.set(key, value),
    getTodayValue: () => "2026-08-16",
    getSetPiecesState: () => setPiecesState,
    getPlayerProfilesState: () => ({
      players: [{ id: "player-a", name: "Alex Morgan", position: "Forward", photoUrl: "https://images.example/alex.png" }],
    }),
  });

  const first = controller.addSetPieceVariantToTeamMeeting({
    dateValue: "2026-08-16",
    playId: play.id,
    variantId: variant.id,
  });
  const second = controller.addSetPieceVariantToTeamMeeting({
    dateValue: "2026-08-16",
    playId: play.id,
    variantId: variant.id,
  });
  const model = controller.buildModel();
  const linkedSlides = model.slides.filter((slide) => slide.type === "set-piece");

  expect(second).toEqual(first);
  expect(linkedSlides).toHaveLength(1);
  expect(linkedSlides[0].setPiece).toMatchObject({
    available: true,
    playId: play.id,
    variantId: variant.id,
    playTitle: "Near-post corner",
    variantTitle: "Screen the keeper",
    playerMarkerMode: "initials",
  });
  expect(linkedSlides[0].setPiece.phases[0].elements[0]).toMatchObject({ label: "AM", role: "Near post" });
  expect(harness.root.innerHTML).toContain("presentation-slide-set-piece");
  expect(harness.root.innerHTML).toContain("data-presentation-set-piece-play");
  expect(harness.root.innerHTML).toContain(`presentation-set-piece-${first.slideId}-arrow-run`);
  expect(harness.root.innerHTML).toContain('class="spr-home-avatar is-initials"');
  expect(harness.root.innerHTML).not.toContain('class="spr-home-avatar-photo"');
  expect(availableSlideTemplates(model).map(item => item.value)).toContain('set-piece');
  expect(availableSlideTemplates({ ...model, meetingType: 'technical' }).map(item => item.value)).not.toContain('set-piece');
  expect(controller.getSetPieceReferenceUsage({ playId: play.id })).toMatchObject({ count: 1, dates: ["2026-08-16"] });
  expect(controller.getSetPieceReferenceUsage({ playId: play.id, variantId: variant.id }).slideIds).toEqual([first.slideId]);
});

test("free image geometry survives saving and reopening beyond the old text-box boundaries", () => {
  const storage = new Map();
  const makeController = () => createPresentationModeController({
    documentRef: createDocumentHarness().documentRef, win: {},
    renderer: { render: () => "" },
    readJson: (key, fallback) => storage.has(key) ? JSON.parse(storage.get(key)) : fallback,
    writeJson: (key, value) => storage.set(key, JSON.stringify(value)),
    getTodayValue: () => "2026-11-04",
  });
  const controller = makeController();
  const image = { id: "photo", kind: "image", mediaId: "saved-image", mediaName: "photo.png", mediaLocal: true,
    x: -20, y: 0, width: 130, height: 160 };
  controller.writeDeckForDate("2026-11-04", (deck) => ({ ...deck, textBoxes: { cover: [image] } }));
  expect(makeController().getDeckForDate("2026-11-04").textBoxes.cover[0]).toMatchObject(image);
  controller.writeDeckForDate("2026-11-04", (deck) => ({ ...deck,
    textBoxes: { cover: [{ ...deck.textBoxes.cover[0], x: 0, y: 0, width: 4, height: 6 }] } }));
  expect(makeController().getDeckForDate("2026-11-04").textBoxes.cover[0]).toMatchObject({
    mediaId: image.mediaId, mediaName: image.mediaName, x: 0, y: 0, width: 4, height: 6,
  });
});
