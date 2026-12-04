import { localVideoIdentifierForFile } from "./localVideoBridgeService.js";

export const reuseLocalPlayerClipSource = "reuse-clip-export-source";

const sourcesBySession = new WeakMap();
const registrationTails = new Map();
const retainedSourceLimit = 4;
const sourceIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function waitForPlayerClipRequest(promise, signal) {
  if (!signal) return promise;
  let cancel;
  const cancelled = new Promise((resolve, reject) => {
    cancel = () => reject(signal.reason);
    if (signal.aborted) cancel();
    else signal.addEventListener("abort", cancel, { once: true });
  });
  return Promise.race([promise, cancelled]).finally(() => signal.removeEventListener("abort", cancel));
}

export async function verifyLocalPlayerClipSource(file, reference, expectedIdentifier = reference?.localVideoIdentifier) {
  const identifier = await localVideoIdentifierForFile(file);
  if (identifier !== reference?.localVideoIdentifier || identifier !== expectedIdentifier) {
    throw new Error("This file does not match the clip’s original video. Choose the original file.");
  }
  return identifier;
}

function sourceCache(session) {
  let sources = sourcesBySession.get(session);
  if (!sources) {
    sources = new Map();
    sourcesBySession.set(session, sources);
  }
  return sources;
}

async function registerSource(connection, file, identifier, fileName, signal) {
  const response = await connection.fetcher(`${connection.baseUrl}/sources/clip-export`, {
    method: "POST",
    headers: {
      "content-type": file.type || "application/octet-stream",
      "x-football-science-session": connection.session.sessionToken,
      "x-football-science-file-name": fileName,
      "x-football-science-source-identifier": identifier,
    },
    body: file,
    signal,
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || typeof payload?.sourceId !== "string" || !sourceIdPattern.test(payload.sourceId)) {
    throw new Error(payload?.error || "The local video app could not prepare the original video.");
  }
  return { id: payload.sourceId };
}

function startRegistration(sources, connection, file, identifier, fileName) {
  const controller = new AbortController();
  const entry = { controller, waiting: 0, source: null };
  const previous = registrationTails.get(connection.baseUrl) || Promise.resolve();
  entry.promise = previous.then(() => {
    controller.signal.throwIfAborted();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180_000)]);
    return registerSource(connection, file, identifier, fileName, signal);
  })
    .then((source) => {
      entry.source = source;
      return source;
    })
    .catch((error) => {
      if (sources.get(identifier) === entry) sources.delete(identifier);
      throw error;
    });
  const tail = entry.promise.catch(() => {});
  registrationTails.set(connection.baseUrl, tail);
  void tail.then(() => {
    if (registrationTails.get(connection.baseUrl) === tail) registrationTails.delete(connection.baseUrl);
  });
  sources.set(identifier, entry);
  return entry;
}

export async function localPlayerClipSource(connection, { file, identifier, fileName, signal, onProgress }, staleSource) {
  signal?.throwIfAborted();
  const sources = sourceCache(connection.session);
  let entry = sources.get(identifier);
  if (staleSource && entry?.source === staleSource) {
    sources.delete(identifier);
    entry = null;
  }
  if (entry) {
    sources.delete(identifier);
    sources.set(identifier, entry);
  } else {
    if (sources.size >= retainedSourceLimit) {
      const reusableEntry = [...sources].find(([, source]) => source.source);
      if (!reusableEntry) throw new Error("The local video app is already preparing other original videos. Try again shortly.");
      sources.delete(reusableEntry[0]);
    }
    entry = startRegistration(sources, connection, file, identifier, fileName);
  }

  if (entry.source) return entry.source;
  entry.waiting++;
  try {
    onProgress?.({ stage: "preparing-source", ratio: 0 });
    return await waitForPlayerClipRequest(entry.promise, signal);
  } finally {
    entry.waiting--;
    if (!entry.waiting && !entry.source && sources.get(identifier) === entry) {
      sources.delete(identifier);
      entry.controller.abort();
    }
  }
}
