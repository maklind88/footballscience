import { bindBuildUpDrag, buildUpLabels, updateBuildUp } from "./presentation-build-up.mjs";
import { createCoachNotes } from "./presentation-coach-notes.mjs";
import { createPresenterDisplay } from "./presentation-display.mjs";
import { createSlideTransitions } from "./presentation-transition-playback.mjs";
import { openSessionCheck, sessionCheck, skipVideo } from "./presentation-session-check.mjs";

const last = buildUpLabels.length - 1;
const defaults = { pitch: "#174940", paths: true, names: true };

export function createPresentationSession({ win, documentRef, getScope, read, render, renderSlide, motion, go, start, saveBuildUp, onEditStep, weekSchedule }) {
  const notes = createCoachNotes({ win, getScope });
  let display;
  let model, root, review, detach;
  let presenter = false, step = 0, key = "", missing = new Set(), settings = defaults;
  const slide = () => model?.slides[model.slideIndex];
  const tactical = () => slide()?.infoSlide?.layout === "build-up";
  const transitions = createSlideTransitions(win, () => {
    if (model?.presenting && root?.isConnected) advance(1);
  });

  function reset() {
    transitions.reset();
    display?.reset();
    display = null;
    detach?.();
    detach = null;
    review?.close();
    review = null;
    notes.beforeRender(root);
    root = model = null;
    presenter = false;
    missing = new Set();
    settings = defaults;
    key = "";
  }

  function beforeRender(currentRoot, next) {
    detach?.();
    detach = null;
    notes.beforeRender(currentRoot);
    if (!next.presenting) {
      display?.reset();
      display = null;
      presenter = false;
      missing.clear();
    }
    const current = next.slides[next.slideIndex];
    const id = JSON.stringify([next.dateValue, next.meetingType, current?.id, next.presenting]);
    transitions.beforeRender(next, key !== id);
    if (key !== id) step = 0;
    key = id;
    next.presenter = presenter;
    next.dualDisplay = Boolean(display);
    next.buildStep = step;
    if (missing.size && current?.textBoxes) {
      current.textBoxes = current.textBoxes.filter(box => box.kind !== "video" || box.mediaSrc || !missing.has(box.mediaId));
    }
  }

  function findSlide(direction, index = model.slideIndex + direction) {
    while (index >= 0 && index < model.slides.length) {
      if (!skipVideo(model.slides[index], missing)) return index;
      index += direction;
    }
    return -1;
  }

  // Reordering only replaces the footer. Keep the mounted pitch and its edit baseline.
  function syncOrder(next) {
    const current = slide();
    model = { ...next, slides: next.slides.map(item => item.id === current.id ? current : item) };
  }

  function boundary(direction) {
    const index = findSlide(direction, direction === 1 ? 0 : model.slides.length - 1);
    if (index >= 0) go(index);
  }

  function sync(timed = false) {
    if (!model?.presenting) return;
    const { cursor, total, group, groups, startedAt, endsAt, pending, automatic } = motion.status();
    display?.sync(step, cursor, startedAt);
    const build = tactical();
    const more = build && step < last;
    const next = model.slides[findSlide(1)];
    transitions.sync(slide(), Boolean(next) && !more && !model.scheduleWeek?.focus && cursor === total, endsAt,
      build && !more ? root.querySelector("[data-presentation-stage] .presentation-build-up") : null);
    const nextTitle = next?.infoSlide?.layout === "build-up" ? "Build-up · " + buildUpLabels[0] : next?.infoSlide?.title || next?.label;
    const nextLabel = more ? buildUpLabels[step + 1] : pending ? "Automatic · Step " + (cursor + 1)
      : group < groups ? "Click " + (group + 1 - Number(automatic && group > 0)) : nextTitle;
    const progress = root.querySelector("[data-session-progress]");
    if (progress) progress.textContent = build ? `${buildUpLabels[step]} · ${step + 1}/${last + 1}` : "";
    const replay = root.querySelector("[data-session-replay]");
    if (replay) replay.hidden = !build || step === 0;
    const prev = root.querySelector("[data-presentation-prev]");
    const forward = root.querySelector("[data-presentation-next]");
    if (prev) prev.disabled = !group && !step && findSlide(-1) < 0;
    if (forward) forward.disabled = !more && cursor === total && !next;
    if (build && forward) forward.title = more ? "Next click · " + nextLabel : "Next slide";
    if (build && prev) prev.title = step > 0 ? "Previous step" : "Previous slide";
    if (model.scheduleWeek) weekSchedule?.syncButtons(prev, forward);
    // A timed step belongs to the current click. Keep the coach's note
    // and its focus intact when the next member starts.
    if (timed) {
      const label = root.querySelector("[data-coach-note-next]");
      if (label) label.textContent = nextLabel || "End of meeting";
      return;
    }
    if (presenter) notes.mount(root, {
      dateValue: model.dateValue, meetingType: model.meetingType, slideId: slide()?.id,
      step: group ? `${step}.click-${group}` : step, next: nextLabel,
    });
  }

  function mount(currentRoot, currentModel) {
    root = currentRoot;
    model = currentModel;
    if (review?.dialog.isConnected) review.refresh();
    const current = slide();
    if (model.presenting && (tactical() || current?.textBoxes?.some(box => box.kind === "lineup"))) {
      const shell = root.querySelector("[data-presentation-mode-shell]");
      shell.style.setProperty("--session-pitch", settings.pitch);
      shell.classList.toggle("is-names-hidden", !settings.names);
      shell.classList.toggle("is-paths-hidden", !settings.paths);
    }
    if (tactical() && !model.presenting && !current.readOnly && !model.shapeDrawTool) {
      detach = bindBuildUpDrag({
        root, step, data: current.infoSlide.buildUp,
        onChange(data) {
          try {
            if (saveBuildUp(current.id, current.infoSlide.buildUp, data)) {
              current.infoSlide.buildUp = data;
              return true;
            }
          } catch { /* The pitch restores its previous coordinates on failure. */ }
          const warning = documentRef.createElement("div");
          warning.className = "presentation-lineup-notice";
          warning.setAttribute("role", "alert");
          warning.textContent = "Move not saved. Check this slide and try again.";
          root.append(warning);
          win.setTimeout(() => warning.remove(), 5000);
          return false;
        },
      });
    }
    const transition = transitions.mount(root);
    display?.mount(root, model, settings, findSlide(1), step, motion.status().cursor, motion.status().startedAt, transition);
    sync();
  }

  function setStep(index) {
    if (!tactical() || !Number.isInteger(index) || index < 0 || index > last) return false;
    const from = step;
    model.buildStep = step = index;
    if (!model.presenting) onEditStep?.(step);
    updateBuildUp(root, { step, from, presenting: model.presenting, data: slide().infoSlide.buildUp });
    sync();
    return true;
  }

  function advance(direction, keyboard = false) {
    if ((keyboard || model.presenting) && weekSchedule?.advance(direction)) return;
    if (model.presenting && direction < 0 && motion.step(-1)) return sync();
    if (model.presenting && direction > 0 && motion.status().pending && motion.step()) return sync();
    if ((model.presenting || keyboard) && setStep(step + direction)) return;
    if (model.presenting && direction > 0 && motion.step()) return sync();
    const next = findSlide(direction);
    if (next >= 0) {
      if (model.presenting) transitions.prepare(root, slide(), model.slides[next], direction);
      go(next);
      if (direction < 0 && model.presenting && tactical()) setStep(last);
    }
  }

  function click(event) {
    const target = event.target;
    if (display && target.closest("[data-display-reconnect]")) { display.connect(); return true; }
    if (target.closest("[data-display-desk]")) return true;
    if (target.closest("[data-coach-notes]")) return true;
    if (model.presenting && target.closest("[data-session-switch]")) {
      presenter = !presenter;
      render();
      return true;
    }
    if (model.presenting && target.closest("[data-session-replay]")) {
      motion.stop();
      motion.mount(root, model);
      return setStep(0);
    }
    const action = target.closest("[data-build-step]")?.dataset.buildStep;
    if (!action || model.presenting) return false;
    return setStep(action === "back" ? step - 1 : action === "next" ? step + 1 : action === "replay" ? 0 : Number(action));
  }

  function begin(dualDisplay = false) {
    const report = sessionCheck(read());
    if (!dualDisplay && !report.special && !report.missing.size && !report.pending.size) return start();
    review = openSessionCheck({
      documentRef, read, settings, dualDisplay,
      onStart(showNotes, skipped, options) {
        review = null;
        if (skipVideo(slide(), skipped)) {
          const index = model.slides.findIndex(item => !skipVideo(item, skipped));
          if (index < 0) return;
          go(index);
        }
        presenter = dualDisplay || showNotes;
        missing = skipped;
        settings = options;
        if (dualDisplay) {
          display = createPresenterDisplay({ win, renderSlide, onAdvance: advance });
          display.connect();
        }
        start(dualDisplay);
      },
    });
  }

  function refreshWeek() {
    display?.refreshWeek(root, model, settings, findSlide(1));
    if (model?.presenting && root?.querySelector("[data-presentation-stage] .presentation-week")) sync(true);
  }

  return { reset, beforeRender, mount, syncOrder, click, begin, advance, boundary, refreshWeek, syncTiming: () => sync(true), readyAt: transitions.readyAt };
}
