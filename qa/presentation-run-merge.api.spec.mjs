import { expect, test } from "@playwright/test";
import { mergeDashboardPresentationStatePreservingLocalEdits as merge } from "../src/modules/presentation-mode/presentation-deck-merge.mjs";

const date = "2027-01-03";
const old = date + "T10:00:00Z";
const edited = date + "T10:01:00Z";
const latest = date + "T10:02:00Z";
const blue = [{ start: 1, end: 4, textColor: "#2563eb" }];
const bold = [{ start: 0, end: 2, fontWeight: "700" }];
const box = "textbox.id.text";

test("merged text carries its own ranges but keeps the newer deck's layout and unrelated formatting", () => {
  const local = { decks: { [date]: {
    updatedAt: edited,
    infoSlides: [{ id: "note", title: "New title", body: "Revised notes", fieldUpdatedAt: { title: edited, body: edited } }],
    textOverrides: { note: { [box]: "New box" } },
    textOverrideUpdatedAt: { note: { [box]: edited } },
    textFieldStyles: { note: {
      "info.title": { runs: bold, textAlign: "left" },
      "info.body": { runs: blue },
      [box]: { runs: bold, fontSize: "56" },
    } },
  } } };
  const synced = { decks: { [date]: {
    updatedAt: latest,
    infoSlides: [{ id: "note", title: "Old title", body: "Old notes", fieldUpdatedAt: { title: old, body: old } }],
    textOverrides: { note: { [box]: "Old box" } },
    textOverrideUpdatedAt: { note: { [box]: old } },
    textFieldStyles: { note: {
      "info.title": { runs: blue, textAlign: "right" },
      [box]: { fontSize: "36", runs: blue },
      "footer.teamName": { runs: blue },
    } },
  } } };
  for (const [a, b] of [[local, synced], [synced, local]]) {
    const deck = JSON.parse(merge(a, b)).decks[date];
    expect(deck.infoSlides[0]).toMatchObject({ title: "New title", body: "Revised notes" });
    expect(deck.textOverrides.note[box]).toBe("New box");
    expect(deck.textFieldStyles.note).toEqual({
      "info.title": { runs: bold, textAlign: "right" },
      "info.body": { runs: blue },
      [box]: { fontSize: "36", runs: bold },
      "footer.teamName": { runs: blue },
    });
  }
});

test("cleared or plain fields drop obsolete ranges, while identical text keeps the latest color change", () => {
  const staff = deck => ({ meetingDecks: { technical: { [date]: deck } } });
  const local = staff({
    updatedAt: edited,
    infoSlides: [{ id: "note", title: "Same", body: "", fieldUpdatedAt: { title: edited, body: edited } }],
    textOverrides: { note: { [box]: "Plain" } },
    textOverrideUpdatedAt: { note: { [box]: edited } },
    textFieldStyles: { note: { "info.title": { runs: bold } } },
  });
  const synced = staff({
    updatedAt: latest,
    infoSlides: [{ id: "note", title: "Same", body: "Old text", fieldUpdatedAt: { title: old, body: old } }],
    textOverrides: { note: { [box]: "Other" } },
    textOverrideUpdatedAt: { note: { [box]: old } },
    textFieldStyles: { note: {
      "info.title": { runs: blue },
      "info.body": { runs: blue, fontWeight: "400" },
      [box]: { runs: blue },
    } },
  });
  const deck = JSON.parse(merge(local, synced)).meetingDecks.technical[date];
  expect(deck.infoSlides[0].body).toBe("");
  expect(deck.textOverrides.note[box]).toBe("Plain");
  expect(deck.textFieldStyles.note).toEqual({
    "info.title": { runs: blue },
    "info.body": { fontWeight: "400" },
  });
});
