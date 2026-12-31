/**
 * The player's own footage files (issue #88): what a photo or a clip upload may be, and the portal route that serves it. Pure: the browser and the Worker both use it, so the rules cannot drift.
 * A stored object is `videos/<contact id>/<32 hex>.<ext>`; its ID is `<32 hex>.<ext>` and its portal link `/api/player/video/files/<id>`. The player's file name is never part of either.
 */
export const MAX_VIDEO_BYTES = 100 * 1024 * 1024; // the Workers request body limit
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

export type FootageKind = "photo" | "clip";
export type FootageType = { mime: string; ext: string; kind: FootageKind };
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

/** What a player's photo upload is refused with: the CV photo (issue #164) and the profile photo (issue #906). */
export const PHOTO_MESSAGES = {
  type: "Choose a JPG, PNG or WebP photo.", content: "This file's content does not match its type. Choose a valid photo.", empty: "Choose a photo that is not empty.",
  tooLarge: "Choose a photo up to 10 MB.", length: "The request needs a length.", unavailable: "Photos cannot be uploaded right now. Try again later.",
} as const;
/** Why this file cannot be a photo, before it is sent, or "". The server checks the same, and the content. */
export const photoProblem = (file: { type: string; size: number }): string =>
  footageType(file.type)?.kind !== "photo" ? PHOTO_MESSAGES.type : file.size > MAX_IMAGE_BYTES ? PHOTO_MESSAGES.tooLarge : file.size === 0 ? PHOTO_MESSAGES.empty : "";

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

/**
 * The editor's files (plan 0094, issue #699): five items, each sent in 50 MB parts through R2 multipart, because a Workers request body stops at 100 MB. They live under
 * `videos/<contact id>/edits/`, outside the player's own folder, and share the footage file route. `EDIT_RULES` is the one table of what each item takes: its types and its size limit.
 * WebM is no longer taken for a new final video (issue #699); a WebM final uploaded before stays valid.
 */
export type EditKind = "final" | "capcut" | "ig_reel" | "ig_thumbnail" | "yt_cover";
export const EDIT_KINDS: readonly EditKind[] = ["final", "capcut", "ig_reel", "ig_thumbnail", "yt_cover"];
export const isEditKind = (value: unknown): value is EditKind => EDIT_KINDS.some(kind => kind === value);
type EditRule = { exts: readonly string[]; max: number; /** Plain words for a refusal: "Choose a final video up to 2 GB." */ noun: string; typeMessage: string };
export const MAX_FINAL_BYTES = 2 * 1024 ** 3, MAX_CAPCUT_BYTES = 500 * 1024 ** 2, MAX_REEL_BYTES = 1024 ** 3, MAX_IMAGE_ITEM_BYTES = 20 * 1024 ** 2;
const EDIT_RULES: Record<EditKind, EditRule> = {
  final: { exts: ["mp4", "mov"], max: MAX_FINAL_BYTES, noun: "a final video", typeMessage: "Choose an MP4 or MOV video. WebM is not accepted for a new final video." },
  capcut: { exts: ["zip"], max: MAX_CAPCUT_BYTES, noun: "a CapCut ZIP file", typeMessage: "Choose a ZIP file of the CapCut project, or paste its link." },
  ig_reel: { exts: ["mp4", "mov"], max: MAX_REEL_BYTES, noun: "an IG Reel", typeMessage: "Choose an MP4 or MOV video." },
  ig_thumbnail: { exts: ["png", "jpg"], max: MAX_IMAGE_ITEM_BYTES, noun: "an IG Thumbnail", typeMessage: "Choose a PNG or JPG image." },
  yt_cover: { exts: ["png", "jpg"], max: MAX_IMAGE_ITEM_BYTES, noun: "a YouTube Cover", typeMessage: "Choose a PNG or JPG image." },
};
export const PART_BYTES = 50 * 1024 ** 2;
export const ZIP_TYPE = { mime: "application/zip", ext: "zip" } as const;
export const maxEditBytes = (kind: EditKind) => EDIT_RULES[kind].max;
export const maxParts = (kind: EditKind) => Math.ceil(maxEditBytes(kind) / PART_BYTES);
export const partCount = (size: number) => Math.max(1, Math.ceil(size / PART_BYTES));
/** The extensions an item takes, such as ["mp4", "mov"]. */
export const editExts = (kind: EditKind): readonly string[] => EDIT_RULES[kind].exts;
/** A size limit in words: "2 GB", "500 MB", "20 MB". */
export const sizeLimitText = (bytes: number) => (bytes >= 1024 ** 3 ? `${bytes / 1024 ** 3} GB` : `${Math.round(bytes / 1024 ** 2)} MB`);
const EXT_MIME: Record<string, string> = { mp4: "video/mp4", mov: "video/quicktime", zip: ZIP_TYPE.mime, png: "image/png", jpg: "image/jpeg" };
const EXT_ACCEPT: Record<string, string> = { mp4: "video/mp4,.mp4", mov: "video/quicktime,.mov", zip: "application/zip,application/x-zip-compressed,.zip", png: "image/png,.png", jpg: "image/jpeg,.jpg,.jpeg" };
/** The `accept` list of a file input for this item. */
export const editAccept = (kind: EditKind) => EDIT_RULES[kind].exts.map(ext => EXT_ACCEPT[ext]).join(",");
export const FINAL_ACCEPT = editAccept("final"), CAPCUT_ACCEPT = editAccept("capcut");
export const FINAL_TYPE_LABEL = "MP4 or MOV video file", CAPCUT_TYPE_LABEL = "ZIP file";
/** The type of an editor's file from its name's extension (`.jpeg` is a JPG), or undefined when the item does not take it. */
export function editType(kind: EditKind, name: string): { mime: string; ext: string } | undefined {
  const raw = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1], ext = raw === "jpeg" ? "jpg" : raw;
  return ext && EDIT_RULES[kind].exts.includes(ext) ? { mime: EXT_MIME[ext], ext } : undefined;
}
/** "Choose a final video up to 2 GB." */
export const editTooLarge = (kind: EditKind) => `Choose ${EDIT_RULES[kind].noun} up to ${sizeLimitText(EDIT_RULES[kind].max)}.`;
/** Why this file may not be sent for this item, before anything is stored: a wrong type (415) or over the limit (413); null when it fits. The browser and the server share it, so the words cannot drift. */
export function editRefusal(kind: EditKind, file: { name: string; size: number }): { status: 415 | 413; message: string } | null {
  const rule = EDIT_RULES[kind];
  if (!editType(kind, file.name)) return { status: 415, message: rule.typeMessage };
  if (file.size > rule.max) return { status: 413, message: editTooLarge(kind) };
  return null;
}
/** The items an uploaded file's extension can belong to: a .zip is the CapCut project, an MP4 or MOV the final video or the IG Reel, a PNG or JPG a thumbnail or a cover. WebM and WebP take none. */
export const editKindsOfId = (id: string): readonly EditKind[] => { const ext = id.split(".").pop() ?? ""; return EDIT_KINDS.filter(kind => EDIT_RULES[kind].exts.includes(ext)); };
/** A zip starts with a local file header, `PK 03 04`. */
export const zipMatches = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
export const editKey = (contactId: string, id: string) => `videos/${contactId}/edits/${id}`;
/** The type an object is served with, by its stored type: footage, or a CapCut zip (always as a download). */
export const servedType = (mime: string) => footageType(mime) ?? (mime.split(";")[0].trim().toLowerCase() === ZIP_TYPE.mime ? ZIP_TYPE : undefined);

/** What the chunked routes answer: the started upload, then the finished file. */
export type EditUploadStart = { id: string; uploadId: string; partSize: number };
export type EditUpload = { id: string; url: string; kind: EditKind };
