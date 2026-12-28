// Keep the order of previously saved links when editing an unrelated field.
function selected(fields, name, previous = []) {
  const current = new Set(fields.getAll(name));
  const retained = previous.filter((id) => current.delete(id));
  return retained.concat([...current]);
}

export function captureDraft(draft, form) {
  const fields = new FormData(form);
  const value = (key) => String(fields.get(key) ?? "");
  const shared = {
    ...draft,
    title: value("title"),
    positionIds: selected(fields, "positionIds", draft.positionIds),
  };
  if (draft.kind === "technical-skill") return {
    ...shared,
    category: value("category"),
    definition: value("definition"),
    coachingPoints: value("coachingPoints"),
    whatGoodLooksLike: value("whatGoodLooksLike"),
    qualityIds: selected(fields, "qualityIds", draft.qualityIds),
    variationIds: selected(fields, "variationIds", draft.variationIds),
  };
  const actionLinks = draft.kind === "individual-action" ? {
    relatedPrincipleId: form.elements.namedItem("relatedPrincipleId")?.value || null,
    technicalSkillIds: selected(fields, "technicalSkillIds", draft.technicalSkillIds),
  } : {};
  return { ...shared, ...actionLinks, when: value("when"), detail: value("detail") };
}

export function validateDraft(draft) {
  if (!draft.title.trim()) return "Enter a title.";
  if (draft.kind === "individual-action") {
    if (!draft.positionIds.length) return "Choose at least one position.";
    if (!draft.when.trim()) return "Enter when the action applies.";
    if (!draft.detail.trim()) return "Enter the coaching detail.";
  }
  if (draft.kind === "technical-skill") {
    if (!draft.core && !draft.positionIds.length) return "Choose at least one position priority.";
    if (!draft.definition.trim()) return "Enter the skill definition.";
    if (!draft.coachingPoints.trim()) return "Enter the coaching points.";
    if (!draft.whatGoodLooksLike.trim()) return "Describe what good looks like.";
  }
  return "";
}

export function draftPayload(draft) {
  const { id, kind, subPhaseId, title, when, detail, positionIds, relatedPrincipleId, technicalSkillIds, archived, revision } = draft;
  if (kind === "technical-skill") return {
    id, revision: revision ?? 0, title: title.trim(), positionIds,
    category: draft.category, definition: draft.definition.trim(), coachingPoints: draft.coachingPoints.trim(),
    whatGoodLooksLike: draft.whatGoodLooksLike.trim(), qualityIds: draft.qualityIds, variationIds: draft.variationIds,
  };
  const links = kind === "individual-action" ? { relatedPrincipleId, technicalSkillIds } : {};
  return { id, kind, subPhaseId, title: title.trim(), when: when.trim(), detail: detail.trim(), positionIds, archived, revision, ...links };
}
