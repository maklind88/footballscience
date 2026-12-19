import { expect, test } from "@playwright/test";
import { buildCodingButtonAction, createDefaultCodingTemplate } from "../src/modules/video-analysis/services/codingTemplateService.js";
import { buildClipPayload, toApiClipPayload } from "../src/modules/video-analysis/services/clipInstanceService.js";
import { clipEditorSubPhases } from "../src/modules/video-analysis/timeline/timeline.clip-classification.js";
import { getAllTimelineLaneValues } from "../src/modules/video-analysis/timeline/timeline.selectors.js";

for (const name of ["Offensive Transition", "Defensive Transition"]) {
  test(`${name} saves from standard and existing custom panels and keeps the two timeline lanes distinct`, () => {
    const template = createDefaultCodingTemplate();
    const matching = template.buttons.filter(button => button.value === name);
    expect(matching).toHaveLength(1);
    expect(clipEditorSubPhases(name)).toEqual([name]);
    const state = {
      template, match: { id: "match" }, video: { id: "video" },
      draft: { phase: "In Possession", subPhase: "Build Up", outcome: "Neutral", visibility: "team" },
    };
    const custom = { ...matching[0], type: "custom", buttonType: "custom", targetField: "subPhase" };
    for (const button of [matching[0], custom]) {
      const action = buildCodingButtonAction(state, button, 7000);
      expect(action.shouldCreateClip).toBe(true);
      const clip = toApiClipPayload(buildClipPayload({
        ...state, codingSession: action.nextSession,
        draft: { ...action.nextDraft, metadata: { clipKind: "subPhase", momentKey: "moment" } },
      }));
      expect(clip).toMatchObject({
        phase: name, subPhase: name, startMs: 7000, endMs: 22000, visibility: "team",
        metadata: { clipKind: "subPhase", momentKey: "moment" },
      });
      expect(getAllTimelineLaneValues(clip)).toEqual([`Sub-phase / ${name}`]);
      expect(getAllTimelineLaneValues({ ...clip, metadata: { clipKind: "phase" } })).toEqual([`Phase / ${name}`]);
    }
    expect(getAllTimelineLaneValues({ phase: name, sub_phase: name })).toEqual([`Phase / ${name}`]);
  });
}
