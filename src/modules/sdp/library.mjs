import { competencies, departments } from "./catalog.mjs";
import { templates } from "./templates.mjs";

export const statuses = ["Identified", "Working on it", "Progressing", "Established"];
export const owners = { staff: "Staff member", manager: "Manager", shared: "Shared responsibility" };
export const profileFields = {
  responsibilities: "Role and responsibilities", ambitions: "Professional ambitions", strengths: "Super strengths",
  opportunities: "Development opportunities", support: "Support needed",
};
export const areaFields = {
  current: "Current state", desired: "Desired state", why: "Why is this important?",
  actions: "Development actions", evidence: "Evidence of development", support: "Support needed",
};
export const listFields = {
  behaviours: "Observable behaviours", questions: "Development questions",
  opportunities: "Development opportunities", evidence: "Evidence of development",
};
export const meetingFields = {
  reflections: "Key reflections", discovery: "What did the staff member discover?",
  decisions: "Development decisions", actions: "Agreed actions",
};
const merge = (defaults, values = []) => [...new Map([...defaults, ...values].map(item => [item.id, item])).values()];

export function resolveLibrary(library = {}) {
  return {
    version: library.version || 0,
    departments: [...new Set([...departments, ...(library.departments || [])])],
    roles: library.roles || [],
    competencies: merge(competencies, library.competencies),
    templates: merge(templates, library.templates),
  };
}

export function asPlan(doc) {
  return { version: 0, managerId: "", profile: {}, areas: [], experiments: [], meetings: [], observations: [], commitments: [], history: [], ...doc };
}
