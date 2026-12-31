/*
 * Issue #906: whether a file is a whole picture, from its structure alone (nothing is decoded). The first bytes only show the type, so a cut-off file passes that check. Pure.
 */
const u32 = (bytes: Uint8Array, at: number) => ((bytes[at] << 24) | (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]) >>> 0;
const u32le = (bytes: Uint8Array, at: number) => ((bytes[at + 3] << 24) | (bytes[at + 2] << 16) | (bytes[at + 1] << 8) | bytes[at]) >>> 0;
const name = (bytes: Uint8Array, at: number) => String.fromCharCode(...bytes.subarray(at, at + 4));

/** SOI, a frame header (SOF), at least one scan, then EOI. Bytes after EOI are allowed: phones put a second picture or a clip there. A thumbnail's own markers are inside a segment, which is skipped. */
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
    const length = (bytes[at] << 8) | bytes[at + 1];
    if (length < 2 || at + length > bytes.length) return false;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) frame = length >= 11;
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

/** The signature, IHDR first, image data, then IEND, each chunk inside the file. */
function completePng(bytes: Uint8Array): boolean {
  if (u32(bytes, 0) !== 0x89504e47 || u32(bytes, 4) !== 0x0d0a1a0a || u32(bytes, 8) !== 13 || name(bytes, 12) !== "IHDR") return false;
  for (let at = 8, data = false; at + 12 <= bytes.length;) {
    const type = name(bytes, at + 4), end = at + 12 + u32(bytes, at);
    if (end > bytes.length) return false;
    if (type === "IEND") return data;
    if (type === "IDAT") data = true;
    at = end;
  }
  return false;
}

/** A RIFF size that is the file's, a VP8, VP8L or VP8X chunk first, and an image in it (VP8X only describes one). */
function completeWebp(bytes: Uint8Array): boolean {
  if (name(bytes, 0) !== "RIFF" || name(bytes, 8) !== "WEBP" || u32le(bytes, 4) + 8 !== bytes.length || !["VP8 ", "VP8L", "VP8X"].includes(name(bytes, 12))) return false;
  let image = false;
  for (let at = 12; at < bytes.length;) {
    const size = u32le(bytes, at + 4), end = at + 8 + size;
    if (at + 8 > bytes.length || end > bytes.length) return false;
    if (size > 0 && ["VP8 ", "VP8L", "ANMF"].includes(name(bytes, at))) image = true;
    at = end + (size % 2);
  }
  return image;
}

/** `ext`: the type the first bytes already showed. Any other type is not a picture. */
export function isCompleteImage(ext: string, bytes: Uint8Array): boolean {
  return ext === "jpg" ? completeJpeg(bytes) : ext === "png" ? completePng(bytes) : ext === "webp" ? completeWebp(bytes) : false;
}
