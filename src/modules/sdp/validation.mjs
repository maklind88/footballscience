import { listFields, resolveLibrary } from "./library.mjs";

export function check(valid, message = "Check the form and try again.") {
  if (!valid) throw Object.assign(new Error(message), { status: 400 });
}

export function text(value = "", max = 4000, required = false) {
  check(typeof value === "string" && !value.includes("\u0000"), "Enter plain text.");
  const result = value.trim();
  check(result.length <= max, `Use at most ${max} characters in this field.`);
  check(!required || result, "Complete all required fields.");
  return result;
}
export function fields(input, schema) {
  return Object.fromEntries(Object.keys(schema).map(key => [key, text(input[key])]));
}
export function date(value) {
  const d = new Date(value + "T00:00:00Z");
  check(typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(d.getTime()) && d.toISOString().startsWith(value), "Choose a valid date.");
  return value;
}
export function oneOf(value, options) {
  check(options.includes(value), "Select one of the available options.");
  return value;
}
export function minutes(value, minimum = 5) {
  check(Number.isInteger(value) && value >= minimum && value <= 480, `Choose a duration from ${minimum} to 480 minutes.`);
  return value;
}
export function upsert(items = [], item) {
  return [...items.filter(other => other.id !== item.id), item];
}
export function existing(items, id) {
  const item = items.find(other => other.id === id);
  check(item, "This record is no longer available.");
  return item;
}
function lines(values) {
  check(Array.isArray(values) && values.length > 0 && values.length <= 40, "Add between 1 and 40 lines.");
  return [...new Set(values.map(item => text(item, 600, true)))];
}
function unique(name, list) {
  check(!list.some(other => other.toLowerCase() === name.toLowerCase()), "That name already exists.");
}

export function updateLibrary(doc, input) {
  const library = resolveLibrary(doc);
  const kind = oneOf(input.kind, ["departments", "roles", "competencies", "templates"]);
  const name = text(input.name, 120, true);
  if (["departments", "roles"].includes(kind)) {
    unique(name, library[kind]);
    return { ...doc, [kind]: [...(doc[kind] || []), name] };
  }
  const id = input.id ? existing(library[kind], input.id).id : crypto.randomUUID();
  unique(name, library[kind].filter(item => item.id !== id).map(item => item.name));
  const item = { id, name };
  if (kind === "templates") {
    check(input.id && Number.isInteger(input.interval) && input.interval >= (id === "initial" ? 0 : 1) &&
      input.interval <= 36, "Choose a valid interval in months.");
    Object.assign(item, {
      frequency: text(input.frequency, 120, true), interval: input.interval, duration: minutes(input.duration),
      questions: lines(input.questions),
    });
  } else {
    item.category = oneOf(input.category, ["Core", "Professional"]);
    item.definition = text(input.definition, 1500, true);
    item.departments = item.category === "Core" ? [] : lines(input.departments).map(d => oneOf(d, library.departments));
    for (const key of Object.keys(listFields)) item[key] = lines(input[key]);
  }
  return { ...doc, [kind]: upsert(doc[kind], item) };
}
