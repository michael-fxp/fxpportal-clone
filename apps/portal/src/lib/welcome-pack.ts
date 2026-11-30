/**
 * Issue #307 (plan 0114): the Welcome Pack, one PDF an admin uploads in Settings (versions in `welcome_pack_versions`, migration 0076). Every welcome email to a player and a
 * parent carries the current version as an attachment. Pure: the names, the limits and the upload checks, shared by the server, the Settings card and the tests.
 */

/** The attachment's name in every email that carries the pack. */
export const WELCOME_PACK_FILE_NAME = "FUTXPERFORM-Welcome-Pack.pdf";
/** The R2 prefix of the uploaded versions. Not `welcome/` (the public pack links of the old generator), so the public /welcome/ route can never serve these. */
export const WELCOME_PACK_PREFIX = "welcome-pack/";
export const welcomePackKey = (versionId: string) => `${WELCOME_PACK_PREFIX}${versionId}.pdf`;
export const WELCOME_PACK_MAX_BYTES = 10 * 1024 * 1024;
export const WELCOME_PACK_LABEL_MAX = 40;
/**
 * A welcome whose pack cannot be read (the R2 read failed) waits this long after Funds received, retried by the 15-minute `welcomes` job without counting toward its attempts;
 * then the emails go without it. With no version uploaded at all the emails go at once without it (owner decision D2), and admins are told either way.
 */
export const PACK_WAIT_MS = 60 * 60_000;

/** The PDF's first bytes. */
export const isPdfBytes = (bytes: Uint8Array) => bytes.length >= 5 && String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-";

/** The version label as stored (trimmed, single spaces), or the reason it is refused. */
export function checkLabel(value: unknown): { label: string } | { error: string } {
  const label = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!label) return { error: "Enter a version label, for example 1.0." };
  if (label.length > WELCOME_PACK_LABEL_MAX) return { error: `Keep the version label to ${WELCOME_PACK_LABEL_MAX} characters or fewer.` };
  return { label };
}

/** The upload's file, or the reason it is refused: a PDF (type and `%PDF-` first bytes), not empty, at most 10 MB. */
export function checkPackFile(file: { name: string; type: string; size: number }, bytes: Uint8Array): { error: string } | null {
  if (!file.size || !bytes.length) return { error: "Choose a PDF file that is not empty." };
  if (file.size > WELCOME_PACK_MAX_BYTES || bytes.length > WELCOME_PACK_MAX_BYTES) return { error: "Choose a PDF of 10 MB or less." };
  if (file.type !== "application/pdf" || !isPdfBytes(bytes)) return { error: "Choose a PDF file." };
  return null;
}

/** A stored file name, safe for a header: the uploaded name's last part, plain characters only, ending in .pdf. */
export function packFileName(name: string): string {
  const base = (name.split(/[\\/]/).pop() ?? "").replace(/[^A-Za-z0-9 ._()-]/g, "").replace(/\s+/g, " ").trim().slice(0, 120);
  if (!base || base === ".pdf") return WELCOME_PACK_FILE_NAME;
  return /\.pdf$/i.test(base) ? base : `${base}.pdf`;
}

/** One version as Settings shows it. `uploadedBy` is the uploader's name, or null (no uploader recorded). */
export type WelcomePackVersion = { id: string; fileName: string; label: string; sizeBytes: number; uploadedAt: string; uploadedBy: string | null };
/** The no-version notice (Settings and the review page). */
export const NO_PACK_TITLE = "No Welcome Pack uploaded";
export const NO_PACK_TEXT = "Welcome emails go without the Welcome Pack until a version is uploaded here. Admins are told for each player who did not get it; use Resend Welcome Pack on the registration afterwards.";
