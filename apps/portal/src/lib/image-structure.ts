/*
 * Issue #906: whether a file is a whole picture, from its structure alone (nothing is decoded). The first bytes only show the type, so a cut-off file passes that check. Pure.
 */
const u32 = (bytes: Uint8Array, at: number) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
const u16 = (bytes: Uint8Array, at: number) => (bytes[at] << 8) | bytes[at + 1];
const u32le = (bytes: Uint8Array, at: number) => ((bytes[at + 3] << 24) | (bytes[at + 2] << 16) | (bytes[at + 1] << 8) | bytes[at]) >>> 0;
const name = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** SOI, a frame header (SOF0, 1 or 2: the kinds browsers show) with a height and a width, at least one scan, then EOI. Bytes after EOI are allowed: phones put a second picture or a clip there. A thumbnail's own markers are inside a segment, which is skipped. */
function completeJpeg(bytes: Uint8Array): boolean {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return false;
  let at = 2, frame = false, scan = false;
  while (at < bytes.length) {
    if (bytes[at] !== 0xff) return false;
    while (bytes[at] === 0xff) at++;
    const marker = bytes[at++];
    if (marker === 0xd9) return frame && scan;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (at + 2 > bytes.length || marker < 0xc0 || marker === 0xd8) return false;
    const length = u16(bytes, at);
    if (length < 2 || at + length > bytes.length) return false;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (marker > 0xc2 || length < 11 || !u16(bytes, at + 3) || !u16(bytes, at + 5)) return false;
      frame = true;
    }
    at += length;
    if (marker !== 0xda) continue;
    if (!frame) return false;
    scan = true;
    // The scan's data runs to the next real marker: not a stuffed FF 00, a restart marker or a fill byte.
    for (at = bytes.indexOf(0xff, at); at >= 0 && (bytes[at + 1] === 0 || bytes[at + 1] === 0xff || (bytes[at + 1] >= 0xd0 && bytes[at + 1] <= 0xd7)); ) at = bytes.indexOf(0xff, at + 1);
    if (at < 0) return false;
  }
  return false;
}

/** The signature, IHDR first with a width and a height, image data, then IEND, each chunk inside the file. */
function completePng(bytes: Uint8Array): boolean {
  if (u32(bytes, 0) !== 0x89504e47 || u32(bytes, 4) !== 0x0d0a1a0a || u32(bytes, 8) !== 13 || name(bytes, 12) !== "IHDR" || !u32(bytes, 16) || !u32(bytes, 20)) return false;
  for (let at = 8, data = false; at + 12 <= bytes.length;) {
    const type = name(bytes, at + 4), end = at + 12 + u32(bytes, at);
    if (end > bytes.length) return false;
    if (type === "IEND") return data;
    if (type === "IDAT" && end > at + 12) data = true;
    at = end;
  }
  return false;
}

/** A VP8 key frame: its start code, a width and a height (14 bits each), and its first partition inside the chunk. */
const vp8Frame = (chunk: Uint8Array) => chunk.length > 10 && (chunk[0] & 1) === 0 && chunk[3] === 0x9d && chunk[4] === 0x01 && chunk[5] === 0x2a && !!(u32le(chunk, 6) & 0x3fff) && !!(u32le(chunk, 6) & 0x3fff0000)
  && 10 + (((chunk[2] << 16) | (chunk[1] << 8) | chunk[0]) >> 5) <= chunk.length;
/** A VP8L picture: its signature, then the size (stored as one less, so never zero), version 0 and image data. */
const vp8lPicture = (chunk: Uint8Array) => chunk.length > 5 && chunk[0] === 0x2f && chunk[4] >> 5 === 0;

/** The chunks from `at` to the end: whole ones only, every picture among them sound, and at least one. An animation's frame (ANMF) has 16 bytes of its own, then its chunks, with no frame in them. */
function webpPictures(bytes: Uint8Array, at: number, inFrame = false): boolean {
  let image = false;
  while (at < bytes.length) {
    const size = u32le(bytes, at + 4), end = at + 8 + size, type = name(bytes, at);
    if (at + 8 > bytes.length || end > bytes.length) return false;
    const chunk = bytes.subarray(at + 8, end);
    if (type === "VP8 " || type === "VP8L" || type === "ANMF") {
      if (!(type === "VP8 " ? vp8Frame(chunk) : type === "VP8L" ? vp8lPicture(chunk) : !inFrame && webpPictures(chunk, 16, true))) return false;
      image = true;
    }
    at = end + (size % 2);
  }
  return image;
}

/** A RIFF size that is the file's, then a VP8 or VP8L picture, or VP8X with its canvas size (stored as one less, so never zero) and the pictures it describes. */
function completeWebp(bytes: Uint8Array): boolean {
  if (name(bytes, 0) !== "RIFF" || name(bytes, 8) !== "WEBP" || u32le(bytes, 4) + 8 !== bytes.length) return false;
  const first = name(bytes, 12);
  return (first === "VP8 " || first === "VP8L" || (first === "VP8X" && u32le(bytes, 16) >= 10)) && webpPictures(bytes, 12);
}

/** `ext`: the type the first bytes already showed. Any other type is not a picture. */
export function isCompleteImage(ext: string, bytes: Uint8Array): boolean {
  return ext === "jpg" ? completeJpeg(bytes) : ext === "png" ? completePng(bytes) : ext === "webp" ? completeWebp(bytes) : false;
}
