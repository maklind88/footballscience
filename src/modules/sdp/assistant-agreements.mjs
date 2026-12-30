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
const booking = /(?:next (?:meeting|conversation|check[- ]?in)|meet again|we (?:will )?meet\b|we'll meet\b|see you (?:on|at|next)|nästa (?:möte|samtal|avstämning)|vi (?:ska |kommer att )?(?:ses|träffas)\b|vi bokar (?:in )?(?:ett )?(?:möte|samtal))/iu;
const decision = /(?:we (?:have )?(?:agreed|decided)|vi (?:är överens|bestämde|kom överens|har bestämt)|beslut(?:ade)? att)/iu;

// Compare wording without rewriting what was actually said. Keep numbers
// separate so 1.5, 15 and 1:50 cannot acquire the same comparison key.
export function actionKey(text) {
  return text.normalize("NFC").toLowerCase().replace(/['’]/g, "")
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
}

const counts = new Map([["ett", 1]]);
for (const list of ["en två tre fyra fem sex sju åtta nio tio elva tolv", "one two three four five six seven eight nine ten eleven twelve"]) {
  list.split(" ").forEach((word, i) => counts.set(word, i + 1));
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
  for (const m of text.matchAll(/\b(?:in|om) (\d{1,2}|\p{L}+) (days?|dag(?:ar)?|weeks?|veck(?:a|or))\b/gu)) {
    const count = counts.get(m[1]) || Number(m[1]);
    if (!count) return "";
    values.push(later(today, count * (/^(w|v)/.test(m[2]) ? 7 : 1)));
  }
  const days = weekdays.flatMap((names, index) => names.split(" ").some(name =>
    text.split(/[^\p{L}]+/u).includes(name)) ? [index] : []);
  if (days.length > 1) return "";
  const weekday = date => new Date(date + "T12:00:00Z").getUTCDay();
  // A validated time can accompany a weekday. Other numbers may denote
  // a different date, so they must still block the weekday shortcut.
  const dateWords = days.length && clock(text)
    ? markHours(text).replace(/\b\d{1,2}(?:[:.]\d\d\s*(?:am|pm)?|\s*(?:am|pm))\b/gu, "")
    : text;
  if (!values.length && days.length && !/\b(?:next|nästa|last|förra)\b|\d/.test(dateWords)) {
    const distance = (days[0] + 7 - weekday(today)) % 7;
    if (distance) values.push(later(today, distance));
  }
  const [date] = new Set(values);
  if (!date || new Set(values).size !== 1 || date < today || (days.length && weekday(date) !== days[0])) return "";
  const checked = new Date(date + "T12:00:00Z");
  return Number.isFinite(+checked) && checked.toISOString().startsWith(date) ? date : "";
}

function markHours(text) {
  // Only fill in minutes with an explicit clock marker. Bare numbers
  // can be dates, counts or durations. Leave ambiguous English hours open.
  return text.replace(/\bkl\.(?=\d)/gu, "kl. ").replace(/\b(klockan|kl\.?|at)\s+(\d{1,2})\b(?![:.]\d|\s*(?:am|pm)\b|\s+\d|\s+(?:min|minutes?|minuter|hours?|timmar)\b)/gu,
    (all, marker, hour) => marker === "at" && Number(hour) <= 12 ? all : all + ":00");
}

function clock(text) {
  if (/\b(?:eller|or|mellan|between)\b|\d\s*[-–]\s*\d{1,2}\b(?!-)/u.test(text.replace(/\b\d{4}-\d\d-\d\d\b/g, ""))) return "";
  const marked = markHours(text);
  const times = [...marked.matchAll(/\b(\d{1,2})(?:[:.](\d\d)\s*(am|pm)?|\s*(am|pm))\b/g)];
  if (times.length !== 1) return "";
  const [, hour, minute = "00", a, b] = times[0];
  const suffix = a || b;
  if (Number(minute) >= 60 || Number(hour) > 23 || (suffix && (!Number(hour) || Number(hour) > 12))) return "";
  return pad(suffix ? Number(hour) % 12 + (suffix === "pm" ? 12 : 0) : hour) + ":" + minute;
}

// Split two promises, but never split a compound subject ("Alex and Robin will …").
function actionClauses(quote) {
  const boundary = /\s+(?:and|och)\s+(?=(?:[\p{L}'’-]+(?:\s+[\p{L}'’-]+){0,2}\s+(?:will|ska|lovar|ansvarar|kommer att)|i['’]ll|we['’]ll|vi (?:ska |kommer att )?(?:ses|träffas|bokar)|we (?:will )?meet|see you|next (?:meeting|conversation)|nästa (?:möte|samtal)|jag (?:skickar|bokar|tar fram|följer upp))\s)/giu;
  const clauses = [];
  let start = 0;
  for (const match of quote.matchAll(boundary)) {
    const before = quote.slice(start, match.index);
    if (!proposals.test(speechText(before)) && !booking.test(before)) continue;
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

const withdrawn = /^(?:(?:nej|no)[, ]+)?(?:vi stryker det|stryk det|glöm det|vi tar tillbaka det|jag tar tillbaka det|scratch that|cancel that|forget that|i take that back)[.!…]*$/u;
const specific = /^(?:(?:nej|no)[, ]+)?(?:(?:vi stryker|stryk|vi tar bort|ta bort|vi tar tillbaka) (?:den |det )?(uppgiften|åtagandet|beslutet|mötet|bokningen|samtalet)|(?:cancel|scratch|drop) (?:that|the) (task|action|decision|booking|meeting))[.!…]*$/u;
const acknowledgement = /^(?:bra|ja|okej|ok|fint|precis|absolut|japp|mm|yes|good|okay|right|great|sure|sounds good)[.!…]*$/u;
const revision = /^(?:(?:nej|no)(?:[ ,]+|[.!…]*$)|rättelse\b|correction\b|vi (?:ändrar|stryker|avbokar|flyttar|ställer in)\b|(?:reschedule|cancel|change) (?:the|that)\b)|\b(?:istället|i stället|instead)\b/u;

export function agreements(statements, { today, staff, manager }) {
  const actions = [], decisions = [], bookings = [], discussion = [], corrections = [];
  const seen = new Set(), flagged = new Map(), separate = [];
  let previous = [], replies = 0;
  for (let index = 0; index < statements.length; index++) {
    let quote = statements[index];
    let text = quote ? speechText(quote) : "";
    // Only brief acknowledgements may sit between a proposal and its
    // correction. Never search earlier topics for an assumed target.
    if (previous.length && replies < 2 && acknowledgement.test(text)) {
      replies++;
      continue;
    }
    // Dictation may put a sentence boundary after "Nej" or "No".
    const following = statements[index + 1];
    if (previous.length && /^(?:nej|no)[.!…]*$/u.test(text) && following &&
        (revision.test(speechText(following)) || specific.test(speechText(following)) || withdrawn.test(speechText(following)))) {
      quote += " " + following;
      text = speechText(following);
      index++;
    }
    const prior = previous;
    previous = [];
    replies = 0;
    if (!quote || quote.includes("?")) continue;
    const match = specific.exec(text);
    const noun = match && (match[1] || match[2]);
    const target = !noun ? null : /beslutet|decision/.test(noun) ? decisions :
      /mötet|bokningen|samtalet|booking|meeting/.test(noun) ? bookings : actions;
    const retract = Boolean(target) || withdrawn.test(text);
    if (retract || (prior.length && revision.test(text))) {
      // Only an unambiguous withdrawal can remove a suggestion. A question
      // or another statement breaks adjacency. Never edit a saved record.
      const candidates = prior.filter(item => !target || item.list === target);
      const words = [...candidates.map(item => item.line), quote].join(" ");
      corrections.push(words);
      if (retract && candidates.length === 1) {
        const [{ list, key }] = candidates;
        list.pop(); // The sole match is the last entry of this kind.
        seen.delete(key);
        separate.push(words);
      } else if (!candidates.length) {
        separate.push(words);
      } else {
        for (const item of candidates) flagged.set(item.line, quote);
      }
      continue;
    }
    if (noDecision.test(text) || tentative.test(text) || (!booking.test(text) && !proposals.test(text) && !decision.test(text))) {
      discussion.push(quote);
      continue;
    }
    const parts = actionClauses(quote);
    for (const line of parts) {
      const phrase = speechText(line);
      const key = actionKey(phrase);
      if (seen.has(key)) continue;
      let list;
      if (booking.test(phrase)) {
        list = bookings;
        list.push({ quote: line, date: spokenDay(phrase, today), time: clock(phrase) });
      } else if (decision.test(phrase) && !/(?:will|ska|ansvarar|kommer att|lovar|promise|jag |we both|i'll)/iu.test(phrase)) {
        list = decisions;
        list.push(line);
      } else if (proposals.test(phrase)) {
        list = actions;
        list.push({ quote: line, owner: actor(phrase, staff, manager), dueDate: spokenDay(phrase, today) });
      } else continue;
      seen.add(key);
      previous.push({ list, key, line });
    }
  }
  return { actions, decisions, bookings, discussion, corrections, flagged, separate };
}
