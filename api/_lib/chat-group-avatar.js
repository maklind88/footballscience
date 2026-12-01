const MAX_AVATAR_LENGTH = 8192;
const MAX_AVATAR_DIMENSION = 512;
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function pngDimensions(bytes) {
  if (
    bytes.length < 45 || !bytes.subarray(0, 8).equals(PNG_SIGNATURE) ||
    bytes.readUInt32BE(8) !== 13 || bytes.toString("latin1", 12, 16) !== "IHDR"
  ) return null;

  let hasImageData = false;
  for (let offset = 33; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("latin1", offset + 4, offset + 8);
    offset += 12 + length;
    if (offset > bytes.length || type === "acTL") return null;
    if (type === "IDAT" && length) hasImageData = true;
    if (type === "IEND" && length === 0 && offset === bytes.length && hasImageData) {
      return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
    }
  }
  return null;
}

function jpegDimensions(bytes) {
  if (bytes.length < 16 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return null;

  let dimensions = null;
  for (let offset = 2; offset + 4 < bytes.length;) {
    if (bytes[offset++] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length) return null;
    const length = bytes.readUInt16BE(offset);
    if (length < 2 || offset + length > bytes.length - 2) return null;
    if (marker === 0xda) {
      return length >= 8 && length === 6 + bytes[offset + 2] * 2 && offset + length < bytes.length - 2 ? dimensions : null;
    }
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (dimensions || length < 11 || length !== 8 + bytes[offset + 7] * 3) return null;
      dimensions = [bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3)];
    }
    offset += length;
  }
  return null;
}

function webpFrameDimensions(bytes, type, offset, length) {
  if (type === "VP8L" && length > 5 && bytes[offset] === 0x2f) {
    const bits = bytes.readUInt32LE(offset + 1);
    if (bits >>> 29) return null;
    return [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
  }
  if (
    type === "VP8 " && length > 10 && (bytes[offset] & 1) === 0 &&
    bytes[offset + 3] === 0x9d && bytes[offset + 4] === 0x01 && bytes[offset + 5] === 0x2a
  ) return [bytes.readUInt16LE(offset + 6) & 0x3fff, bytes.readUInt16LE(offset + 8) & 0x3fff];
  return null;
}

function webpDimensions(bytes) {
  if (
    bytes.length < 26 || bytes.toString("latin1", 0, 4) !== "RIFF" ||
    bytes.readUInt32LE(4) !== bytes.length - 8 || bytes.toString("latin1", 8, 12) !== "WEBP"
  ) return null;

  let dimensions = null;
  let canvas = null;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString("latin1", offset, offset + 4);
    const length = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    offset = start + length + (length % 2);
    if (offset > bytes.length || type === "ANIM" || type === "ANMF") return null;
    if (type === "VP8X") {
      if (canvas || length !== 10 || (bytes[start] & 0x02)) return null;
      canvas = [bytes.readUIntLE(start + 4, 3) + 1, bytes.readUIntLE(start + 7, 3) + 1];
    }
    if (type === "VP8 " || type === "VP8L") {
      if (dimensions) return null;
      dimensions = webpFrameDimensions(bytes, type, start, length);
      if (!dimensions) return null;
    }
  }
  return offset === bytes.length && (!canvas || dimensions?.every((value, index) => value === canvas[index]))
    ? dimensions
    : null;
}

const imageDimensions = {
  jpeg: jpegDimensions,
  png: pngDimensions,
  webp: webpDimensions,
};

function validateChatGroupAvatarImage(value, threadType) {
  if (value === undefined) return { ok: true, avatarImage: "" };
  if (threadType !== "group") return { ok: false, status: 400, reason: "Only group chats can have a group photo." };

  const match = typeof value === "string" && value.length <= MAX_AVATAR_LENGTH
    && /^data:image\/(jpeg|png|webp);base64,([a-zA-Z0-9+/]+={0,2})$/.exec(value);
  if (match) {
    const bytes = Buffer.from(match[2], "base64");
    const dimensions = bytes.toString("base64") === match[2] && imageDimensions[match[1]](bytes);
    if (dimensions && dimensions.every((value) => value > 0 && value <= MAX_AVATAR_DIMENSION)) {
      return { ok: true, avatarImage: value };
    }
  }
  return { ok: false, status: 400, reason: "Choose a smaller, valid JPEG, PNG or WebP group photo." };
}

module.exports = { validateChatGroupAvatarImage };
