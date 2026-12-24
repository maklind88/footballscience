// Prefer plausible football vocabulary during recognition. Never put a list
// of example words into the transcript or replace arbitrary Swedish text.
const terms = [
  "rest defence", "rest defense", "pressing trigger", "pressing triggers",
  "mid block", "mid-block", "low block", "high press", "counterpressing", "counter-pressing",
  "half-space", "half-spaces", "half space", "half spaces", "build-up", "build up",
  "final third", "defensive third", "middle third", "playing out from the back",
  "switch of play", "third man run", "second ball", "overlap", "underlap",
  "double pivot", "back line", "wing-back", "cutback", "set piece", "set pieces",
  "defensive transition", "attacking transition", "positional play", "overload",
];

export function footballVocabulary(tokenizer, { swedish = false } = {}) {
  // English technical phrases compete with Swedish homophones in the
  // Swedish model. A prefix is stronger evidence than a first token.
  const firstBoost = swedish ? 1.1 : .55;
  const nextBoost = swedish ? 2.6 : 1.6;
  const starters = new Set();
  const continuations = [];
  for (const term of terms) {
    for (const spelling of [term, term[0].toUpperCase() + term.slice(1)]) {
      const ids = tokenizer.encode(" " + spelling, { add_special_tokens: false });
      starters.add(ids[0]);
      for (let n = 1; n < ids.length; n++) {
        continuations.push({ prefix: ids.slice(0, n), next: ids[n] });
      }
    }
  }
  return ([tokens], scores) => {
    if (tokens.length < 4) return scores; // language, task and timestamp controls
    // An ambiguous first word gets a small nudge. A matched phrase prefix
    // gives stronger evidence. Shared prefixes and spellings never stack.
    const likely = new Set();
    for (const { prefix, next } of continuations) {
      const start = tokens.length - prefix.length;
      if (start >= 4 && prefix.every((id, i) => id === Number(tokens[start + i]))) likely.add(next);
    }
    const logits = scores.data;
    const end = logits[tokenizer.eos_token_id];
    for (const id of starters) {
      if (!likely.has(id) && logits[id] > end) logits[id] += firstBoost;
    }
    for (const id of likely) if (logits[id] > end) logits[id] += nextBoost;
    return scores;
  };
}

// Only join known spellings. Keep ordinary verbs like "we build up" intact.
export function footballSpelling(text, accurate = true) {
  if (accurate) text = text
    .replace(/\[BLANK_AUDIO\]/gi, "").trim()
    .replace(/\b(final|middle|defensive|attacking) therd\b/gi, "$1 third")
    .replace(/\b(höger|vänster|högra|vänstra) hak[ -](spaces?)\b/gi, "$1 half-$2")
    .replace(/\b(vår|vårt|våra|deras|en|i) (?:bild|build)-?up\b/gi, "$1 build-up")
    .replace(/\b(vårt|våra) (build) up\b/gi, "$1 $2-up");
  return text
    .replace(/\b(counter)[ -]pressing\b/gi, "$1pressing")
    .replace(/\b(half)[ -]?(spaces?)\b/gi, (_, half, space) => half + "-" + space.toLowerCase())
    .replace(/\b(mid)-?block\b/gi, "$1 block")
    .replace(/\b(rest) defense\b/gi, "$1 defence")
    .replace(/\b(our|the|vår|deras) (build) up\b/gi, "$1 $2-up")
    .replace(/(^|[.?!,]\s+)(build) up(?=$|[.?!,])/gi, "$1$2-up");
}
