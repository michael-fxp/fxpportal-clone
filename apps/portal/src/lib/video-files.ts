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
const ID = /^[0-9a-f]{32}\.(jpg|png|webp|mp4|mov|webm|zip)$/;
export const isFootageId = (id: string) => ID.test(id);
export const footageUrl = (id: string) => FOOTAGE_FILE_PATH + id;
export const footageKey = (contactId: string, id: string) => `videos/${contactId}/${id}`;
/** The ID of a portal footage link, or undefined for any other text. */
export function footageIdOf(url: string): string | undefined {
  if (!url.startsWith(FOOTAGE_FILE_PATH)) return undefined;
  const id = url.slice(FOOTAGE_FILE_PATH.length);
  return isFootageId(id) ? id : undefined;
}
/** Whether an uploaded file's ID is a photo, a clip (a final video has a clip's types) or a CapCut zip, from its extension. */
export const kindOfId = (id: string): FootageKind | "capcut" => (id.endsWith(".zip") ? "capcut" : FOOTAGE_TYPES.find(type => id.endsWith(`.${type.ext}`))?.kind ?? "photo");

/** What the upload route answers. */
export type FootageUpload = { id: string; url: string; kind: FootageKind };

export const ONE_MINUTE = 60;
/** "1:05" for a clip's length. */
export const clipLength = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/**
 * The editor's files (plan 0094): the final video (MP4, MOV or WebM up to 2 GB) and the CapCut project as a zip (up to 500 MB), sent in 50 MB parts through R2 multipart,
 * because a Workers request body stops at 100 MB. They live under `videos/<contact id>/edits/`, outside the player's own folder, and share the footage file route.
 */
export type EditKind = "final" | "capcut";
export const MAX_FINAL_BYTES = 2 * 1024 ** 3, MAX_CAPCUT_BYTES = 500 * 1024 ** 2;
export const PART_BYTES = 50 * 1024 ** 2;
export const ZIP_TYPE = { mime: "application/zip", ext: "zip" } as const;
export const maxEditBytes = (kind: EditKind) => (kind === "final" ? MAX_FINAL_BYTES : MAX_CAPCUT_BYTES);
export const maxParts = (kind: EditKind) => Math.ceil(maxEditBytes(kind) / PART_BYTES);
export const partCount = (size: number) => Math.max(1, Math.ceil(size / PART_BYTES));
export const FINAL_ACCEPT = CLIP_ACCEPT + ",.mp4,.mov,.webm", CAPCUT_ACCEPT = "application/zip,application/x-zip-compressed,.zip";
export const FINAL_TYPE_LABEL = CLIP_TYPE_LABEL, CAPCUT_TYPE_LABEL = "ZIP file";
/** The type of an editor's file from its name's extension, or undefined when the kind does not take it. */
export function editType(kind: EditKind, name: string): { mime: string; ext: string } | undefined {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (kind === "capcut") return ext === "zip" ? ZIP_TYPE : undefined;
  return FOOTAGE_TYPES.find(type => type.kind === "clip" && type.ext === ext);
}
/** A zip starts with a local file header, `PK 03 04`. */
export const zipMatches = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
export const editKey = (contactId: string, id: string) => `videos/${contactId}/edits/${id}`;
/** The type an object is served with, by its stored type: footage, or a CapCut zip (always as a download). */
export const servedType = (mime: string) => footageType(mime) ?? (mime.split(";")[0].trim().toLowerCase() === ZIP_TYPE.mime ? ZIP_TYPE : undefined);

/** What the chunked routes answer: the started upload, then the finished file. */
export type EditUploadStart = { id: string; uploadId: string; partSize: number };
export type EditUpload = { id: string; url: string; kind: EditKind };
