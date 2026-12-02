// Navigation groups only: clinical content and return criteria stay in the guide.
export const medicalRtpBodyGroups = Object.freeze([
  { id: "knee", label: "Knee", pattern: /knee|patell/i },
  { id: "ankle-foot", label: "Ankle & foot", pattern: /ankle|foot|heel|achilles|toe|mtp/i },
  { id: "thigh", label: "Thigh & hamstring", pattern: /thigh|hamstring/i },
  { id: "hip-groin", label: "Hip & groin", pattern: /hip|groin|pelvi|pubic|adductor/i },
  { id: "lower-leg", label: "Calf & lower leg", pattern: /calf|lower leg|tibia|fibula/i },
  { id: "back-trunk", label: "Back & trunk", pattern: /lumbar|thorac|trunk|rib|abdomin|sacrum|coccyx/i },
  { id: "upper-limb", label: "Shoulder, arm & hand", pattern: /shoulder|arm|elbow|hand|wrist|finger|clavicle|scapul/i },
  { id: "head-neck", label: "Head & neck", pattern: /head|brain|neck|cervical|face|dental/i },
  { id: "other", label: "Other & general health" },
]);

export function getMedicalRtpBodyGroups(bodyArea = "") {
  const groups = medicalRtpBodyGroups.filter(group => group.pattern?.test(String(bodyArea)));
  return groups.length ? groups.map(group => group.id) : ["other"];
}
