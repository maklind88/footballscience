import { retentionCommand } from "./retention.mjs";
import { reflectionBody } from "./leadership.mjs";
import { listFields } from "./library.mjs";
const lines = value => value.split("\n").map(s => s.trim()).filter(Boolean);

export function buildCommand(form, dialog, complete = false) {
  const { type, ref, row } = dialog;
  const fd = new FormData(form);
  const input = Object.fromEntries(fd);
  delete input.attachment;
  delete input.staffSelector;
  if (type === "template") return {
    ...input, id: ref, type: "library", kind: "templates", questions: lines(input.questions),
    duration: Number(input.duration), interval: Number(input.interval),
  };
  if (type === "taxonomy") return { ...input, type: "library" };
  if (type === "competencyEdit") return {
    ...input, type: "library", kind: "competencies", id: ref, departments: fd.getAll("departments"),
    ...Object.fromEntries(Object.keys(listFields).map(key => [key, lines(input[key])])),
  };
  if (type === "leadershipFocus") return { type: "private", kind: "leadershipFocus", body: input.body, review: input.review, month: ref };
  if (type === "reflection") return { type: "private", kind: "reflection", meetingId: ref, body: reflectionBody(input) };
  if (type === "experiment" || type === "observation") {
    const trial = row.plan.experiments.find(item => item.id === ref);
    if (type === "experiment") {
      if (!trial && !input.behaviour?.trim()) input.behaviour = input.title;
      return { type, ...input, id: trial?.id, areaId: trial?.areaId || ref };
    }
    return trial ? { type, ...input, areaId: trial.areaId, experimentId: trial.id } : { type, ...input };
  }
  if (type === "retention") return retentionCommand(row, ref, input);
  if (type === "reviewExperiment") return { type, ...input, id: ref, cancel: fd.has("cancel") };
  if (type === "area") {
    const item = row.areas.find(a => a.id === ref);
    return { type, ...input, slot: item?.slot || ref, id: item?.id, strength: fd.has("strength") };
  }
  if (type === "meeting" || type === "prepare") {
    const commitments = [...form.querySelectorAll("[data-commitment]")].map(node => {
      const item = {};
      for (const field of node.querySelectorAll("[name]")) {
        item[field.name.split(".")[1]] = field.value;
        delete input[field.name];
      }
      return item;
    });
    if (!complete || !input.nextDate) delete input.nextTime;
    const cancelled = fd.has("cancelMeeting");
    if (cancelled && complete) throw new Error("Clear the cancellation box to complete this conversation.");
    if (!complete && (commitments.length || input.theirStep?.trim() || input.myStep?.trim() || fd.has("approveUpdate"))) throw new Error("Complete the meeting to save commitments and plan changes.");
    const approvePreparation = fd.has("approvePreparation");
    if (!approvePreparation) delete input.preparation;
    return {
      ...input, type: "meeting", id: ref === "new" ? "" : ref, status: cancelled ? "cancelled" : complete ? "completed" : "scheduled",
      duration: Number(input.duration),
      ...(complete && dialog.clock ? { measured: true, time: dialog.clock.time, duration: dialog.clock.minutes } : {}),
      commitments, approveUpdate: fd.has("approveUpdate"), approvePreparation,
      nextDate: complete ? input.nextDate : "",
    };
  }
  return { type, id: ref, ...input };
}
