import { phaseForSubPhase } from "./footballLanguageService.js";

// One decision for both the preview and the write. The source code remains the reimport key.
export function eventDestination(event, { destinations, phases, tagPhase }) {
  const choice = destinations?.get(event.code);
  const kind = choice?.kind || event.kind;
  if (kind === "subPhase") {
    const code = choice?.code || event.matchedCode;
    return { kind, code, phase: phaseForSubPhase(code) };
  }
  const originalPhase = event.kind === "phase" ? event.matchedCode :
    event.kind === "subPhase" ? phaseForSubPhase(event.matchedCode) : "";
  const phase = phases?.get(event.code) ?? (originalPhase || tagPhase || "");
  return { kind, code: kind === "phase" ? phase : event.code, phase };
}
