import { addDaysToDateValue } from "./presentation-deck-defaults.mjs";
import { markTextOverrideUpdatedAt } from "./presentation-deck-normalization.mjs";
import { renderPresentationToolIcon as icon } from "./presentation-toolbar-icons.mjs";

// Versioned like slide.name, so a rename, reorder or concurrent text edit
// cannot detach a week. No event content goes into the deck or its history.
const field = "slide.weekStart";
// Day identities outlive events, calendar refreshes and changes of week.
export const weekDayFields = Array.from({ length: 7 }, (_, i) => "week.day" + (i + 1));

export function withoutDaySteps(styles = {}) {
  const next = { ...styles };
  for (const key of weekDayFields) delete next[key];
  return next;
}

export function monday(date, upcoming = false) {
  if (!/^20\d\d-\d\d-\d\d$/.test(date) || addDaysToDateValue(date, 0) !== date) return "";
  const day = new Date(date + "T00:00:00Z").getUTCDay();
  const start = addDaysToDateValue(date, day === 0 && upcoming ? 1 : -((day + 6) % 7));
  return start.startsWith("20") && addDaysToDateValue(start, 6).startsWith("20") ? start : "";
}

function eligible(model, slide) {
  return model?.meetingType === "technical" && slide?.infoSlide?.layout === "blank" && slide.infoSlide.canvasOnly;
}

export function linkedWeek(model, slide) {
  const start = slide?.textOverrides?.[field];
  return eligible(model, slide) && start && monday(start) === start ? start : "";
}

export function weekActions(model, slide) {
  if (!eligible(model, slide) || model.presenting || model.viewOnly || slide.readOnly) return "";
  const start = linkedWeek(model, slide);
  return `<section class="presentation-slide-copy presentation-week-actions" aria-label="Weekly schedule">
    <h3>${icon("calendar")}Weekly schedule</h3>
    <div class="presentation-slide-copy-fields">
      <label>Week starting Monday
        <input type="date" required aria-label="Week starting Monday" data-week-date value="${start || monday(model.dateValue, true)}" />
      </label>
      <button type="button" data-link-week>${start ? "Update week" : "Link week"}</button>
    </div>
    ${start ? '<button type="button" data-unlink-week>Unlink schedule</button>' : ""}
  </section>`;
}

export function changeLinkedWeek(editor, button) {
  const { state, view, decks } = editor;
  const model = view.renderedModel;
  const slide = model.slides[state.slideIndex];
  if (state.presenting || model.viewOnly || !eligible(model, slide) || slide.readOnly) return;
  const date = button.closest(".presentation-week-actions").querySelector("[data-week-date]").value;
  const unlink = button.hasAttribute("data-unlink-week");
  if (!unlink && (!date || monday(date) !== date)) return { error: "Select a Monday to start the week." };
  const deck = decks.getDeckForDate();
  const current = deck.infoSlides.find(info => info.id === slide.id);
  if (!decks.canWrite(deck) || !eligible(model, { infoSlide: current }) ||
      (deck.textOverrides?.[slide.id]?.[field] || "") !== (slide.textOverrides?.[field] || "")) {
    return { error: "This slide has changed. Reopen it and try again." };
  }
  const value = unlink ? "" : date;
  if (value === (deck.textOverrides?.[slide.id]?.[field] || "")) return editor.stage.render();
  // Unlinking removes the seven day steps in the same undo entry.
  decks.writeDeckForDate(state.dateValue, current => ({
    ...current,
    textOverrides: { ...current.textOverrides, [slide.id]: { ...current.textOverrides?.[slide.id], [field]: value } },
    textOverrideUpdatedAt: markTextOverrideUpdatedAt(current, slide.id, field),
    ...(unlink && { textFieldStyles: {
      ...current.textFieldStyles, [slide.id]: withoutDaySteps(current.textFieldStyles?.[slide.id]),
    } }),
  }));
  if (decks.getDeckForDate().textOverrides?.[slide.id]?.[field] !== value) {
    return { error: "Could not save the weekly schedule. Try again." };
  }
  editor.stage.render();
}
