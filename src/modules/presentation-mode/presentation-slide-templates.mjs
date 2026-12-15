export const slideTemplateOptions = [
  {
    value: "title",
    label: "Title",
    description: "Large headline",
    preview: ["wide"],
  },
  {
    value: "title-subtitle",
    label: "Title + Subtitle",
    description: "Headline and support line",
    preview: ["wide", "short"],
  },
  {
    value: "text",
    label: "Text",
    description: "Open writing area",
    preview: ["line", "line", "line"],
  },
  {
    value: "bullets",
    label: "Bullets",
    description: "Meeting points",
    preview: ["wide", "line", "line"],
  },
  {
    value: "media",
    label: "Image",
    description: "Local image with notes",
    preview: ["media", "short"],
  },
  {
    value: "split",
    label: "Text + Image",
    description: "Text and visual",
    preview: ["split", "line"],
  },
  {
    value: "video",
    label: "Video",
    description: "Local clip with controls",
    preview: ["screen", "line", "line"],
  },
  {
    value: "match-squad",
    label: "Match Squad",
    description: "Select squad players",
    preview: ["cards", "cards", "cards"],
  },
  {
    value: "starting-xi",
    label: "Starting XI",
    description: "Formation with 11 players",
    preview: ["pitch", "cards"],
  },
  {
    value: "lineups",
    label: "Lineups",
    description: "Two teams side by side",
    preview: ["pitch", "pitch"],
  },
  {
    value: "build-up",
    label: "Build-up",
    description: "Three editable tactical steps",
    preview: ["pitch"],
  },
  {
    value: "set-piece",
    label: "Set Piece",
    description: "Linked tactical routine",
    preview: ["pitch", "line"],
  },
  {
    value: "leaderboard",
    label: "Leaderboard",
    description: "Current monthly standings",
    preview: ["trophy", "podium"],
  },
  {
    value: "blank",
    label: "Blank",
    description: "Free canvas",
    preview: [],
  },
];

export function getSlideTemplateDefaults(template = "bullets") {
  template = String(template || "").trim();
  const layout = slideTemplateOptions.some(option => option.value === template) ? template : "bullets";
  const defaults = {
    title: { title: "Title", body: "", fontSize: "72", accentColor: "#38bdf8" },
    "title-subtitle": { title: "Title", body: "Subtitle", fontSize: "60", accentColor: "#38bdf8" },
    text: { title: "Text", body: "Write your notes here", fontSize: "48", accentColor: "#38bdf8" },
    bullets: { title: "Information", body: "- First point\n- Second point\n- Third point", fontSize: "56", accentColor: "#38bdf8" },
    media: { title: "Image", body: "", fontSize: "44", accentColor: "#38bdf8", mediaKind: "image" },
    split: { title: "Text + Image", body: "Supporting text", fontSize: "44", accentColor: "#38bdf8" },
    video: { title: "Video Analysis", body: "- Clip focus\n- Player cues\n- Team principles", fontSize: "44", accentColor: "#facc15", mediaKind: "video" },
    "match-squad": { title: "Match Squad", body: "", fontSize: "48", accentColor: "#22c55e" },
    "starting-xi": { title: "Starting XI", body: "", fontSize: "56", accentColor: "#22c55e" },
    lineups: { title: "Lineups", body: "", fontSize: "48", accentColor: "#22c55e" },
    "build-up": { title: "Play through the press", body: "", fontSize: "48", accentColor: "#22c55e" },
    "set-piece": { title: "Set Piece", body: "", fontSize: "56", accentColor: "#22c55e" },
    leaderboard: { title: "Leaderboard", body: "", fontSize: "56", accentColor: "#22c55e" },
    blank: { title: "Blank", body: "", fontSize: "56", accentColor: "#38bdf8" },
  };
  return {
    layout,
    canvasOnly: layout === "blank",
    title: defaults[layout].title,
    body: defaults[layout].body,
    fontSize: defaults[layout].fontSize,
    accentColor: defaults[layout].accentColor,
    textColor: "#f8fafc",
    mediaKind: defaults[layout].mediaKind || "",
  };
}

export function availableSlideTemplates({ meetingType, canViewLeaderboard }) {
  return slideTemplateOptions.filter(({value}) => (value !== "set-piece" || meetingType === "team") && (value !== "leaderboard" || canViewLeaderboard));
}
