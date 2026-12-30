// Extractive notes. Rank original sentences by shared, distinctive vocabulary,
// retaining their order and wording. No transcript or speaker profile leaves the device.
const stopWords = new Set(("these those their there about could would should will have been this that from they them then when what were with your just really also " +
  "eller inte också från våra deras finns skulle kommer detta blev efter hade bara till lite mycket något själv alla vill göra").split(" "));

const insight = /^(?:det viktigaste|viktigast|min viktigaste lärdom|the most important|the (?:main|key) takeaway|what matters most)\s/iu;
const generic = /^(?:det (?:blev|gick|var) (?:bra|fint)|bra|fint|it went well|very well|good|that was good)[.!]*$/iu;

export function summary(lines) {
  const candidates = [...new Set(lines.filter(line => line.length >= 12 && line.length <= 650))];
  const rows = candidates.filter(line => !generic.test(line));
  if (!rows.length && candidates.length) return candidates.slice(0, 1);
  rows.sort((a, b) => Number(insight.test(b)) - Number(insight.test(a)));
  if (rows.length <= 3) return rows.length ? rows : lines.slice(0, 1).map(line => line.slice(0, 650));
  const words = rows.map(line => new Set((line.toLowerCase().match(/[\p{L}]{4,}/gu) || []).filter(w => !stopWords.has(w))));
  const byWord = new Map();
  words.forEach((terms, i) => {
    for (const term of terms) {
      if (!byWord.has(term)) byWord.set(term, []);
      byWord.get(term).push(i);
    }
  });
  // Bound each term's neighbours even for long meetings with repeated phrases.
  const edges = words.map((terms, i) => {
    const links = new Map();
    for (const term of terms) {
      const hits = byWord.get(term);
      if (hits.length > 32) continue;
      for (const j of hits) if (i !== j) {
        const similarity = 1 / Math.sqrt(terms.size * words[j].size);
        links.set(j, (links.get(j) || 0) + similarity);
      }
    }
    const sum = [...links.values()].reduce((a,b) => a+b, 0);
    return [...links].map(([j, weight]) => [j, weight / sum]);
  });
  let scores = rows.map(() => 1);
  for (let iteration = 0; iteration < 10; iteration++) {
    const next = rows.map(() => .15);
    edges.forEach((links, i) => {
      for (const [j, weight] of links) next[j] += .85 * scores[i] * weight;
    });
    scores = next;
  }
  const selected = [];
  for (const index of rows.map((_, i) => i).sort((a, b) => Number(insight.test(rows[b])) - Number(insight.test(rows[a])) || scores[b] - scores[a])) {
    const duplicate = selected.some(j => [...words[index]].filter(w => words[j].has(w)).length >
      .7 * Math.max(words[index].size, words[j].size));
    if (!duplicate) selected.push(index);
    if (selected.length === 3) break;
  }
  return selected.sort((a,b) => a-b).map(i => rows[i]);
}

const asking = /^(?:what|why|when|where|who|which|how|whose|vad|varför|vilka|vilken|vilket|hur|när|vem|varifrån|vart|vadå|(?:can|could|should|would|will|did|do|are|have|shall) (?:you|i|we|they)|(?:kan|ska|skulle|vill|har|tycker|tror|känner|behöver|är|kommer|får|gjorde|tänker) (?:du|vi|jag|ni)|var (?:är|ska|har|blev))\s/iu;

export function readConversation(transcript, language) {
  const locale = language === "sv-SE" ? "sv" : "en";
  const segmenter = typeof Intl.Segmenter === "function" && new Intl.Segmenter(locale, { granularity: "sentence" });
  const lines = [];
  for (const part of transcript.split(/\n+/)) {
    const text = part.replace(/\s+/g, " ").trim();
    if (!text) continue;
    // Swedish "kl. 15" belongs to the same sentence. Mask the full stop
    // for segmentation only and slice the original text at the same offsets.
    const marked = text.replace(/\bkl\.(?=\s*\d{1,2}\b)/giu, "kl ");
    const segments = segmenter ? Array.from(segmenter.segment(marked),
      s => text.slice(s.index, s.index + s.segment.length).trim()) : [text];
    for (const line of segments) lines.push(...line.split(/(?<=[?!])\s+/u));
  }
  const questions = [], statements = [], turns = [];
  let pending;
  for (const line of lines) {
    const spoken = line.replace(/^(?:speaker [12]|talare [12]|coach|manager|staff|ledare|medarbetare):\s*/iu, "");
    if (spoken.includes("?") || (!/[.!]$/.test(spoken) && asking.test(spoken))) {
      pending = { question: line, reply: "" };
      questions.push(pending);
      turns.push(null);
    } else {
      statements.push(line);
      turns.push(line);
      if (pending?.reply) {
        if (insight.test(line) || (line.length >= 12 && !generic.test(line) &&
            !/^(?:nej|no|vi stryker|stryk|scratch|talare |speaker |coach:|ledare:|manager:|staff:|medarbetare:)/iu.test(line))) {
          pending.reply += " " + line;
        }
        pending = null;
      } else if (pending) {
        pending.reply = line;
        if (!generic.test(line)) pending = null;
      }
    }
  }
  return { questions, statements, turns };
}
