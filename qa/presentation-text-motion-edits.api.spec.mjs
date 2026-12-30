import { test, expect } from "@playwright/test";
import { textEdit } from "../src/modules/presentation-mode/presentation-text-runs.mjs";
import { shiftTextMotion } from "../src/modules/presentation-mode/presentation-text-motion-edits.mjs";
import { mergeDashboardPresentationStatePreservingLocalEdits as merge } from "../src/modules/presentation-mode/presentation-deck-merge.mjs";
import { createPresentationFieldUpdates } from "../src/modules/presentation-mode/presentation-field-updates.mjs";

const step = (start, end, order, effect = "fade-in") => ({ effect, order, range: { start, end } });
const move = { effect: "move", order: 2, x: 10, y: 15 };

test("a prefix moves both entrance and exit, edits inside expand the target, boundary inserts stay outside", () => {
  const steps = [step(0, 2, 1), move, step(0, 2, 3, "fade-out")];
  const changes = [
    textEdit("go", "go go", { start: 0, end: 0 }),
    textEdit("go go", "go goal", { start: 5, end: 5 }),
    textEdit("go goal", "go g⚽️oal", { start: 4, end: 4 }),
  ];
  const result = shiftTextMotion(steps, "go", "go g⚽️oal", changes);
  expect(result).toEqual([step(3, 7, 1), move, step(3, 7, 3, "fade-out")]);
  expect(steps[0].range).toEqual({ start: 0, end: 2 });
});

test("Backspace and Delete on repeated letters affect the intended character", () => {
  const steps = [step(0, 1, 1), step(1, 2, 2), step(2, 3, 3)];
  for (const [inputType, offset] of [["deleteContentBackward", 2], ["deleteContentForward", 1]]) {
    const edit = textEdit("aaa", "aa", { start: offset, end: offset, inputType });
    expect(shiftTextMotion(steps, "aaa", "aa", [edit])).toEqual([step(0, 1, 1), step(1, 2, 3)]);
  }
});

test("a cut removes the original clicks even when the extracted word is pasted elsewhere", () => {
  const steps = [step(0, 2, 1), move, step(0, 2, 3, "fade-out"), step(3, 7, 4)];
  const edits = [textEdit("go home", "home", { start: 0, end: 3 }), textEdit("home", "home go")];
  expect(shiftTextMotion(steps, "go home", "home go", edits)).toEqual([move, step(0, 4, 4)]);
  expect(shiftTextMotion(steps, "go home", "new words", [textEdit("go home", "new words", { start: 0, end: 7 })])).toEqual([move]);
});

test("title normalization keeps builds and formatting aligned with the stored text", () => {
  const field = "info.title";
  let deck = { infoSlides: [{ id: "note", title: "Go now" }], textFieldStyles: {
    note: { [field]: { motion: [step(3, 6, 1)] } },
  } };
  const fields = createPresentationFieldUpdates({
    state: { dateValue: "2027-01-03", meetingType: "team" },
    decks: { writeDeckForDate: (_, update) => { deck = update(deck); } },
  });
  fields.updateInfoSlideField("note", "title", "  Go now", {
    slideId: "note", field, baseValue: "Go now", runs: [{ start: 5, end: 8, fontWeight: "700" }],
  });
  expect(deck.infoSlides[0].title).toBe("Go now");
  expect(deck.textFieldStyles.note[field].motion).toMatchObject([step(3, 6, 1)]);
  expect(deck.textFieldStyles.note[field].runs).toEqual([{ start: 3, end: 6, fontWeight: "700" }]);
});

test("merging keeps builds attached to winning text and the newest whole-object movement", () => {
  const date = "2027-01-03", old = date + "T09:00:00Z", edited = date + "T09:01:00Z", later = date + "T09:02:00Z";
  const box = "textbox.id.text";
  const store = (updatedAt, time, title, text, builds) => ({ decks: { [date]: {
    updatedAt, infoSlides: [{ id: "note", title, body: "same", fieldUpdatedAt: { title: time, body: time } }],
    textOverrides: { note: { [box]: text } }, textOverrideUpdatedAt: { note: { [box]: time } },
    textFieldStyles: { note: builds },
  } } });
  const draft = store(edited, edited, "Go now", "Changed", {
    "info.title": { motion: [step(3, 6, 1), { ...move, x: 1 }] },
  });
  const synced = store(later, old, "Soon", "Prior", {
    "info.title": { motion: [step(0, 4, 1), move] },
    "info.body": { motion: [step(0, 4, 3)] },
    [box]: { motion: [step(2, 4, 4)], fontWeight: "700" },
  });
  for (const [first, second] of [[draft, synced], [synced, draft]]) {
    const styles = JSON.parse(merge(first, second)).decks[date].textFieldStyles.note;
    expect(styles["info.title"].motion).toHaveLength(2);
    expect(styles["info.title"].motion).toEqual(expect.arrayContaining([
      expect.objectContaining(step(3, 6, 1)), expect.objectContaining(move),
    ]));
    expect(styles["info.body"].motion).toMatchObject([step(0, 4, 3)]);
    expect(styles[box]).toEqual({ fontWeight: "700" });
  }
});
