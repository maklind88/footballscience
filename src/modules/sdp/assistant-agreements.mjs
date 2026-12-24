import { later } from "./retention.mjs";

const monthPairs = ["january januari", "february februari", "march mars", "april", "may maj", "june juni",
  "july juli", "august augusti", "september", "october oktober", "november", "december"];
const weekdays = ["sunday söndag", "monday måndag", "tuesday tisdag", "wednesday onsdag", "thursday torsdag",
  "friday fredag", "saturday lördag"];
const pad = n => String(n).padStart(2, "0");
const speechText = line => line.trim().normalize("NFC").toLowerCase().replace(/’/g, "'").replace(/\s+/g, " ");
const tentative = /(?:^|\s)(?:suggest(?:ed|ion|ing)?|propos(?:e|ed|al)|should|let's|imagine|consider|probably|cancel(?:led|ed)?|föreslår|föreslog|borde|vore|troligen|ej|ingen|inget|inga|om jag|om ni|avbryter|ställer in)\b/iu;
const noDecision = /(?:^|\s)(?:not|no|never|cannot|can't|won't|would|might|maybe|perhaps|could|if|possibly|instead|unless|inte|nej|aldrig|kanske|om vi|om du|skulle|förslag|eventuellt|istället|avbryt|inställt)\b|n['’]t\b/iu;
const proposals = /(?:^|\s)(?:we agreed|we have agreed|we decided|we've decided|we both|agreed|promise|commit to|next step|action point|will|i'll|we'll|going to|vi bestämde|vi har bestämt|vi är överens|överens om|överenskommelse|kom överens|nästa steg|ska|lovar|ansvarar för|tar ansvar för|kommer att|jag skickar|jag bokar|jag tar fram|jag följer upp)\b/iu;
const booking = /(?:next (?:meeting|conversation|check[- ]?in)|meet again|we meet|see you (?:on|at|next)|nästa (?:möte|samtal|avstämning)|vi (?:ses|träffas)|vi bokar (?:in )?(?:ett )?(?:möte|samtal))/iu;
const decision = /(?:we (?:have )?(?:agreed|decided)|vi (?:är överens|bestämde|kom överens|har bestämt)|beslut(?:ade)? att)/iu;

// Compare wording without rewriting what was actually said. Keep numbers
// separate so 1.5, 15 and 1:50 cannot acquire the same comparison key.
export function actionKey(text) {
  return text.normalize("NFC").toLowerCase().replace(/['’]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

function spokenDay(text, today) {
  if (/\b(?:or|eller|day after tomorrow|after tomorrow|före i ?morgon|efter i ?morgon)\b/u.test(text)) return "";
  const values = [];
  const named = part => monthPairs.findIndex(pair => pair.split(" ").includes(part)) + 1;
  for (const match of text.matchAll(/\b(\d{4})-(\d\d)-(\d\d)\b/g)) values.push(match[0]);
  const names = monthPairs.join(" ").split(" ").join("|");
  const dates = new RegExp("\\b(?:(\\d{1,2})(?:st|nd|rd|th|:a|:e)?\\s+(" + names +
    ")|(" + names + ")\\s+(\\d{1,2})(?:st|nd|rd|th)?)(?:,?\\s+(\\d{4}))?\\b", "g");
  for (const match of text.matchAll(dates)) {
    const month = named(match[2] || match[3]);
    const day = Number(match[1] || match[4]);
    const year = match[5] || today.slice(0, 4);
    const date = [year, pad(month), pad(day)].join("-");
    values.push(date);
  }
  if (/(?:tomorrow|i ?morgon)\b/.test(text)) values.push(later(today, 1));
  if (/\b(?:today|i ?dag)\b/.test(text)) values.push(today);
  for (const m of text.matchAll(/\b(?:in|om) (\d{1,2}) (days?|dag(?:ar)?|weeks?|veck(?:a|or))\b/g)) {
    values.push(later(today, Number(m[1]) * (/^(w|v)/.test(m[2]) ? 7 : 1)));
  }
  const days = weekdays.flatMap((names, index) => names.split(" ").some(name =>
    text.split(/[^\p{L}]+/u).includes(name)) ? [index] : []);
  if (days.length > 1) return "";
  const weekday = date => new Date(date + "T12:00:00Z").getUTCDay();
  if (!values.length && days.length && !/\b(?:next|nästa|last|förra)\b|\d/.test(text.replace(/\d\d?:\d\d/g, ""))) {
    const distance = (days[0] + 7 - weekday(today)) % 7;
    if (distance) values.push(later(today, distance));
  }
  const [date] = new Set(values);
  if (!date || new Set(values).size !== 1 || date < today || (days.length && weekday(date) !== days[0])) return "";
  const checked = new Date(date + "T12:00:00Z");
  return Number.isFinite(+checked) && checked.toISOString().startsWith(date) ? date : "";
}

function clock(text) {
  const times = [...text.matchAll(/\b(\d{1,2})(?:[:.](\d\d)\s*(am|pm)?|\s*(am|pm))\b/g)];
  if (times.length !== 1) return "";
  const [, hour, minute = "00", a, b] = times[0];
  const suffix = a || b;
  if (Number(minute) >= 60 || Number(hour) > 23 || (suffix && (!Number(hour) || Number(hour) > 12))) return "";
  return pad(suffix ? Number(hour) % 12 + (suffix === "pm" ? 12 : 0) : hour) + ":" + minute;
}

// Split two promises, but never split a compound subject ("Alex and Robin will …").
function actionClauses(quote) {
  const boundary = /\s+(?:and|och)\s+(?=(?:[\p{L}'’-]+(?:\s+[\p{L}'’-]+){0,2}\s+(?:will|ska|lovar|ansvarar)|i['’]ll|we['’]ll)\s)/giu;
  const clauses = [];
  let start = 0;
  for (const match of quote.matchAll(boundary)) {
    const before = quote.slice(start, match.index);
    if (!/\b(?:will|ska|lovar|ansvarar|kommer att|i['’]ll|we['’]ll)\s/iu.test(before)) continue;
    clauses.push(before);
    start = match.index + match[0].length;
  }
  clauses.push(quote.slice(start));
  return clauses;
}

function actor(text, staff, manager) {
  // A microphone does not establish identity. Never map “I” or “you” to a participant.
  const subject = text.replace(/^.*?(?:agreed that|decided that|överens om att|bestämde att|bestämt att)\s+/u, "").replace(/^(?:yes|ja|ok)[, ]+/, "");
  if (/^(?:we both|we will|we'll|vi ska|vi kommer att|vi båda)\s/u.test(subject)) return "shared";
  const startsWith = name => {
    if (!name) return false;
    const normalized = name.trim().normalize("NFC").toLowerCase().replace(/\s+/g, " ");
    return [normalized, normalized.split(" ")[0]].some(value => subject.startsWith(value + " ") &&
      /^(?:will|ska|lovar|ansvarar för|kommer att|tar ansvar för|is going to|promises? to|commits? to)\s/u.test(subject.slice(value.length + 1)));
  };
  const theirs = startsWith(staff), mine = startsWith(manager);
  if (theirs === mine || /^(?:i|jag|du|you)\b/.test(subject)) return "";
  return theirs ? "staff" : "manager";
}

export function agreements(statements, { today, staff, manager }) {
  const actions = [], decisions = [], bookings = [];
  const seen = new Set(), discussion = [];
  function repeated(line) {
    const key = actionKey(line);
    if (seen.has(key)) return true;
    seen.add(key);
    return false;
  }
  for (const quote of statements) {
    const text = speechText(quote);
    if (text.includes("?")) continue;
    if (noDecision.test(text) || tentative.test(text) || (!booking.test(text) && !proposals.test(text) && !decision.test(text))) {
      discussion.push(quote);
      continue;
    }
    if (booking.test(text)) {
      if (repeated(text)) continue;
      bookings.push({ quote, date: spokenDay(text, today), time: clock(text) });
      continue;
    }
    if (decision.test(text) && !/(?:will|ska|ansvarar|kommer att|lovar|promise|jag |we both|i'll)/iu.test(text)) {
      if (!repeated(text)) decisions.push(quote);
      continue;
    }
    for (const line of actionClauses(quote)) {
      const phrase = speechText(line);
      if (!proposals.test(phrase) || repeated(phrase)) continue;
      actions.push({ quote: line, owner: actor(phrase, staff, manager), dueDate: spokenDay(phrase, today) });
    }
  }
  return { actions, decisions, bookings, discussion };
}
