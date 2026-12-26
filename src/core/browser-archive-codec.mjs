import { digest, unpack, maxPlainBytes } from "./snapshot-compact-codec.mjs";
import { pack, serialize } from "./snapshot-compact-write-codec.mjs";

const encoder = new TextEncoder();
const prefix = "!fs-block-v1:";
export const isArchived = row => row?.archiveFormat === "history-v1";
export const isArchiveBlock = row => row?.archiveFormat === "block-v1" && typeof row.id === "string" && row.id.startsWith(prefix);
const ensure = value => { if (!value) throw new Error("Local archive integrity check failed"); };
const hash = text => digest(encoder.encode(text));
const blockId = (owner, kind, key) => prefix + owner + ":" + kind + ":" + key;

// Extract image URLs verbatim, even inside escaped module JSON. Record insertion
// offsets in UTF-16 code units, not tokens that could collide with actual user text.
function splitImages(text) {
  const images = [], pieces = [];
  let from = 0, offset = 0;
  for (const match of text.matchAll(/data:image\/[^"\\\s]+/gi)) {
    const piece = text.slice(from, match.index);
    pieces.push(piece);
    offset += piece.length;
    images.push({ offset, value: match[0] });
    from = match.index + match[0].length;
  }
  pieces.push(text.slice(from));
  return { body: pieces.join(""), images };
}

// Split at large module boundaries so editing one module doesn't copy all
// others. Segments are opaque substrings. Joining restores the original JSON.
function splitDrafts(body) {
  const pieces = [];
  let start = 0;
  for (const match of body.matchAll(/"football-[\w-]{1,100}":/g)) {
    if (match.index - start < 16384) continue;
    pieces.push(body.slice(start, match.index));
    start = match.index;
  }
  pieces.push(body.slice(start));
  return pieces;
}

// Keep a sizeable module independent of the neighbours, timestamps and
// recovery information. Slice the original JSON, including escaped strings,
// without parsing, reordering or normalizing any module's contents.
function splitEnvelope(row, text) {
  if (Object.values(row.storage).some(value => typeof value === "string" && value.length >= 1024)) {
    const images = [], values = [];
    let position = 1, start = 0, offset = 0;
    const append = end => {
      const part = splitImages(text.slice(start, end));
      for (const image of part.images) images.push({ offset: offset + image.offset, value: image.value });
      if (part.body) values.push(part.body);
      offset += part.body.length;
      start = end;
    };
    for (const [name, field] of Object.entries(row)) {
      position += JSON.stringify(name).length + 1;
      if (name === "storage") break;
      position += JSON.stringify(field).length + 1;
    }
    position++; // Opening brace of storage.
    for (const [key, value] of Object.entries(row.storage)) {
      position += JSON.stringify(key).length + 1;
      const end = position + JSON.stringify(value).length;
      if (typeof value === "string" && value.length >= 1024) {
        append(position);
        append(end);
      }
      position = end + 1;
    }
    append(text.length);
    if (values.length + images.length <= 1024) return { values, images };
  }
  // Preserve the old layout for tiny envelopes or too many references.
  const { body, images } = splitImages(text);
  return { values: splitDrafts(body), images };
}

// A per-run FIFO avoids recompressing the very same image hundreds of times.
// This is only a performance hint. A transaction compares every referenced block.
export function createArchiveEncoder(scope) {
  const owner = hash(scope);
  const cache = new Map();
  let budget = 0;
  async function packet(kind, value) {
    const key = await hash(value);
    const id = blockId(await owner, kind, key);
    const previous = cache.get(id);
    if (previous && previous.value === value) return previous.block;
    const data = await pack(value);
    ensure(data.plainDigest === key && await unpack(data) === value);
    const block = { id, archiveFormat: "block-v1", ...data, bytes: data.bytes.buffer };
    const cost = value.length * 2 + block.bytes.byteLength + 512;
    while (cache.size && budget + cost > 24 * 1048576) {
      const [first, item] = cache.entries().next().value;
      cache.delete(first);
      budget -= item.cost;
    }
    cache.set(id, { cost, block, value });
    budget += cost;
    return block;
  }
  return async row => {
    const text = serialize(row);
    ensure(scope && row.saveContext.scope === scope);
    const { values, images } = splitEnvelope(row, text);
    ensure(images.length + values.length <= 1024);
    const blocks = new Map();
    async function reference(kind, value) {
      const block = await packet(kind, value);
      blocks.set(block.id, block);
      return block.plainDigest;
    }
    const draftRefs = [], imageRefs = [];
    for (const value of values) draftRefs.push(await reference("draft", value));
    for (const image of images) imageRefs.push([image.offset, await reference("image", image.value)]);
    const manifest = { archiveFormat: "history-v1", id: row.id, createdAt: row.createdAt, scope,
      rawBytes: encoder.encode(text).length, originalDigest: await hash(text), draftRefs, imageRefs };
    return { text, manifest, blocks };
  };
}

export async function assembleArchive(row, fetchBlocks) {
  ensure(isArchived(row) && typeof row.scope === "string" && row.scope && row.scope.length <= 1024 &&
    Number.isSafeInteger(row.rawBytes) && row.rawBytes > 0 && row.rawBytes <= maxPlainBytes &&
    Array.isArray(row.imageRefs) && Array.isArray(row.draftRefs) &&
    row.draftRefs.length > 0 && row.imageRefs.length + row.draftRefs.length <= 1024);
  const owner = await hash(row.scope);
  const reference = (kind, key) => {
    ensure(typeof key === "string" && /^[a-f0-9]{64}$/.test(key));
    return blockId(owner, kind, key);
  };
  const drafts = row.draftRefs.map(key => reference("draft", key));
  const images = row.imageRefs.map(([offset, key]) => ({ offset, id: reference("image", key) }));
  const ids = drafts.concat(images.map(image => image.id));
  const blocks = await fetchBlocks(new Set(ids));
  let bytes = 0;
  for (const id of ids) {
    const block = blocks.get(id);
    ensure(isArchiveBlock(block) && block.id === id && id.endsWith(":" + block.plainDigest) &&
      block.bytes instanceof ArrayBuffer && Number.isSafeInteger(block.rawLength) && block.rawLength > 0);
    bytes += block.rawLength;
    ensure(bytes <= row.rawBytes);
  }
  ensure(bytes === row.rawBytes);
  const values = new Map();
  for (const [id, block] of blocks) {
    values.set(id, await unpack({ ...block, bytes: new Uint8Array(block.bytes) }));
  }
  const body = drafts.map(id => values.get(id)).join("");
  const pieces = [];
  let previous = 0;
  for (const { id, offset } of images) {
    ensure(Number.isSafeInteger(offset) && offset >= previous && offset <= body.length);
    pieces.push(body.slice(previous, offset), values.get(id));
    previous = offset;
  }
  pieces.push(body.slice(previous));
  const text = pieces.join("");
  ensure(await hash(text) === row.originalDigest);
  const source = JSON.parse(text);
  ensure(source.id === row.id && source.saveContext?.scope === row.scope && source.createdAt === row.createdAt &&
    source.schema === "football-science-backup-v1" && source.app === "Football Science");
  return source;
}

export function decodeArchived(db, row, storeName = "snapshots", retain = null) {
  return assembleArchive(row, ids => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName), blocks = new Map();
    let bytes = 0;
    tx.oncomplete = () => {
      if (retain) retain.blocks = blocks;
      resolve(blocks);
    };
    tx.onabort = () => reject(new Error("Cannot verify archived contents"));
    for (const id of ids) {
      const request = store.get(id);
      request.onsuccess = () => {
        bytes += request.result?.bytes?.byteLength ?? Infinity;
        if (bytes > maxPlainBytes) { tx.abort(); return; }
        blocks.set(id, request.result);
      };
    }
  }));
}
