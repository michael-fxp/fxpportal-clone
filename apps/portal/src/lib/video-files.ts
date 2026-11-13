/**
 * The player's own footage files (issue #88): what a photo or a clip upload may be, and the portal route that serves it. Pure: the browser and the Worker both use it, so the rules cannot drift.
 * A stored object is `videos/<contact id>/<32 hex>.<ext>`; its ID is `<32 hex>.<ext>` and its portal link `/api/player/video/files/<id>`. The player's file name is never part of either.
 */
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // the Workers request body limit
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export type FootageKind = "photo" | "clip";
type FootageType = { mime: string; ext: string; kind: FootageKind };
export const FOOTAGE_TYPES: readonly FootageType[] = [
  { mime: "image/jpeg", ext: "jpg", kind: "photo" },
  { mime: "image/png", ext: "png", kind: "photo" },
  { mime: "image/webp", ext: "webp", kind: "photo" },
  { mime: "video/mp4", ext: "mp4", kind: "clip" },
  { mime: "video/quicktime", ext: "mov", kind: "clip" },
  { mime: "video/webm", ext: "webm", kind: "clip" },
];
export const PHOTO_ACCEPT = FOOTAGE_TYPES.filter(type => type.kind === "photo").map(type => type.mime).join(",");
export const CLIP_ACCEPT = FOOTAGE_TYPES.filter(type => type.kind === "clip").map(type => type.mime).join(",");
export const PHOTO_TYPE_LABEL = "JPG, PNG or WebP image", CLIP_TYPE_LABEL = "MP4, MOV or WebM video file";
export const maxBytesOf = (kind: FootageKind) => (kind === "clip" ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES);

export const footageType = (mime: string) => FOOTAGE_TYPES.find(type => type.mime === mime.split(";")[0].trim().toLowerCase());

/** True when the file's first bytes show the declared type. JPEG `FF D8 FF`, PNG signature, WebP `RIFF....WEBP`, MP4/MOV `....ftyp` (older MOV files start with an atom such as `moov`), WebM EBML `1A 45 DF A3`. */
export function headMatches(type: FootageType, bytes: Uint8Array): boolean {
  const at = (offset: number, ...values: number[]) => values.every((value, index) => bytes[offset + index] === value);
  const atom = (offset: number, name: string) => at(offset, ...[...name].map(char => char.charCodeAt(0)));
  switch (type.ext) {
    case "jpg": return at(0, 0xff, 0xd8, 0xff);
    case "png": return at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "webp": return atom(0, "RIFF") && atom(8, "WEBP");
    case "mp4": return atom(4, "ftyp");
    case "mov": return ["ftyp", "moov", "mdat", "wide", "free", "skip"].some(name => atom(4, name));
    case "webm": return at(0, 0x1a, 0x45, 0xdf, 0xa3);
    default: return false;
  }
}

export const FOOTAGE_FILE_PATH = "/api/player/video/files/";
const ID = /^[0-9a-f]{32}\.(jpg|png|webp|mp4|mov|webm)$/;
export const isFootageId = (id: string) => ID.test(id);
export const footageUrl = (id: string) => FOOTAGE_FILE_PATH + id;
export const footageKey = (contactId: string, id: string) => `videos/${contactId}/${id}`;
/** The ID of a portal footage link, or undefined for any other text. */
export function footageIdOf(url: string): string | undefined {
  if (!url.startsWith(FOOTAGE_FILE_PATH)) return undefined;
  const id = url.slice(FOOTAGE_FILE_PATH.length);
  return isFootageId(id) ? id : undefined;
}
/** Whether an uploaded file's ID is a photo or a clip, from its extension. */
export const kindOfId = (id: string): FootageKind => (FOOTAGE_TYPES.find(type => id.endsWith(`.${type.ext}`))?.kind ?? "photo");

/** What the upload route answers. */
export type FootageUpload = { id: string; url: string; kind: FootageKind };

export const ONE_MINUTE = 60;
/** "1:05" for a clip's length. */
export const clipLength = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
