/**
 * The payment receipt file rules (plan 0067, rebuilt from the design of plan 0063): the ONE place that decides what a receipt may be. The player's page (`/pay/<token>`, in the browser and on the server)
 * and every other path that stores a receipt use `checkReceiptFile`, so the checks (type, size, first bytes) cannot drift apart. Pure: no React, no server APIs
 * (it reads a `Blob`, which both the browser and the Worker have).
 */

/** One receipt file, at most this big. The rules below are the same in the browser and on the server (which also checks the file's first bytes). */
export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
/** The whole multipart upload of the player's page: the receipt plus a little room for the consent part and multipart framing. */
export const MAX_UPLOAD_BYTES = MAX_RECEIPT_BYTES + 64 * 1024;

export type ReceiptKind = "pdf" | "png" | "jpeg" | "webp";
/** What a receipt may be. The extension, the declared MIME type and the file's first bytes must all say the same thing. `ext` is what the stored object is named. */
export const RECEIPT_TYPES: readonly { kind: ReceiptKind; label: string; mime: string; extensions: readonly string[]; ext: string }[] = [
  { kind: "pdf", label: "PDF", mime: "application/pdf", extensions: ["pdf"], ext: "pdf" },
  { kind: "png", label: "PNG", mime: "image/png", extensions: ["png"], ext: "png" },
  { kind: "jpeg", label: "JPEG", mime: "image/jpeg", extensions: ["jpg", "jpeg"], ext: "jpg" },
  { kind: "webp", label: "WebP", mime: "image/webp", extensions: ["webp"], ext: "webp" },
];
/** For the `accept` attribute of the file input and `UploadDropzone`. MIME types only, so the browser's idea of the type has to be one of these. */
export const RECEIPT_ACCEPT = RECEIPT_TYPES.map(type => type.mime).join(",");
export const RECEIPT_TYPE_LABEL = "PDF, PNG, JPG or WebP file";
export const RECEIPT_HELP = "Sending a receipt starts a review. The payment still needs to be confirmed.";

export type ReceiptCheck = { ok: true; kind: ReceiptKind } | { ok: false; status: 400 | 413 | 415; message: string };
const receiptProblem = (status: 400 | 413 | 415, message: string): ReceiptCheck => ({ ok: false, status, message });
export const RECEIPT_MESSAGES = {
  missing: "Attach the payment receipt.",
  empty: `Choose a ${RECEIPT_TYPE_LABEL} that is not empty.`,
  tooLarge: `Choose a file up to ${MAX_RECEIPT_BYTES / 1024 / 1024} MB.`,
  type: `Choose a valid ${RECEIPT_TYPE_LABEL}.`,
  content: `This file's content does not match its type. Choose a valid ${RECEIPT_TYPE_LABEL}.`,
} as const;

/** The file type that a file's first bytes show, or undefined. PDF `%PDF`, PNG signature, JPEG `FF D8 FF`, WebP `RIFF....WEBP`. */
export function sniffReceipt(bytes: Uint8Array): ReceiptKind | undefined {
  const at = (offset: number, ...values: number[]) => values.every((value, index) => bytes[offset + index] === value);
  if (at(0, 0x25, 0x50, 0x44, 0x46)) return "pdf";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "png";
  if (at(0, 0xff, 0xd8, 0xff)) return "jpeg";
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return "webp";
  return undefined;
}

/** Name, declared type and size only (no bytes): used by the browser at selection and submit, and by the server before it reads the file. */
export function checkReceiptMeta(file: { name: string; type: string; size: number }): ReceiptCheck {
  if (!file.size) return receiptProblem(400, RECEIPT_MESSAGES.empty);
  if (file.size > MAX_RECEIPT_BYTES) return receiptProblem(413, RECEIPT_MESSAGES.tooLarge);
  const extension = file.name.includes(".") ? file.name.slice(file.name.lastIndexOf(".") + 1).toLowerCase() : "";
  const type = RECEIPT_TYPES.find(item => item.mime === file.type.toLowerCase() && item.extensions.includes(extension));
  return type ? { ok: true, kind: type.kind } : receiptProblem(415, RECEIPT_MESSAGES.type);
}

/** The full check: name, declared type and size, then the file's first bytes must show the same type. */
export function checkReceipt(file: { name: string; type: string; size: number }, head: Uint8Array): ReceiptCheck {
  const meta = checkReceiptMeta(file);
  if (!meta.ok) return meta;
  return sniffReceipt(head) === meta.kind ? { ok: true, kind: meta.kind } : receiptProblem(415, RECEIPT_MESSAGES.content);
}

/** The entry of RECEIPT_TYPES for a verified kind. */
export const receiptType = (kind: ReceiptKind) => RECEIPT_TYPES.find(item => item.kind === kind)!;

export const formatBytes = (bytes: number) => (bytes < 1024 * 1024 ? Math.max(1, Math.round(bytes / 1024)) + " KB" : (bytes / 1024 / 1024).toFixed(1) + " MB");

/** What is recorded in `files_json` for the stored receipt: the private R2 key, the player's file name, the size and the verified type. */
export type StoredReceipt = { key: string; name: string; size: number; type: string };

/** The file name as shown to the team: no path, no control characters, at most 120 characters. It is never part of the storage key. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  return base.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(-120) || "receipt";
}

/** The whole check on a real file: name, declared type and size, then its first bytes. Used in the browser before the upload and again on the server. */
export async function checkReceiptFile(file: { name: string; type: string; size: number; slice: (start: number, end: number) => { arrayBuffer: () => Promise<ArrayBuffer> } }): Promise<ReceiptCheck> {
  const meta = checkReceiptMeta(file);
  if (!meta.ok) return meta;
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer().catch(() => new ArrayBuffer(0)));
  return checkReceipt(file, head);
}
