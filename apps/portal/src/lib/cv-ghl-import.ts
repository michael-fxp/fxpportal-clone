import { MAX_RECEIPT_BYTES, sniffReceipt } from "./receipt";

/*
 * Issue #488 (epic #474 W3): the rules of "Import approved CVs" and "Attach approved CV". Pure, so the browser and the tests share them.
 * Existing players' approved CV is the GHL "Approved CV Link" (`cvUrl` in the Players snapshot). The import fetches that PDF and stores it as the player's approved CV.
 */

/**
 * Where an approved CV link may be fetched from (issue #488; staging, 9 Dec 2026: 198 of 234 links are Google Drive files, 3 Google Docs, none on GHL file storage).
 * - GHL file storage, fetched as given.
 * - A Google Drive file (`/file/d/<ID>/…`, `/open?id=<ID>`, `/uc?id=<ID>…`), fetched as `https://drive.google.com/uc?export=download&id=<ID>`.
 * - A Google Doc (`docs.google.com/document/d/<ID>…`), fetched as its PDF export.
 * HTTPS only, no user name, password or port. Anything else (Discord, personal sites) is a failed link that staff attach by hand.
 */
export const CV_IMPORT_HOSTS: readonly { host: string; path?: string }[] = [
  { host: "storage.googleapis.com", path: "/msgsndr/" },
  { host: "msgsndr.storage.googleapis.com" },
  { host: "msgsndr-private.storage.googleapis.com" },
  { host: "assets.cdn.filesafe.space" },
];
/** A Google Drive or Docs file ID: letters, digits, "_" and "-", at least 10. Nothing else is ever put into a Google address. */
export const GOOGLE_FILE_ID = /^[A-Za-z0-9_-]{10,}$/;
/** The hosts a Google Drive or Docs fetch may be redirected to. */
const GOOGLE_HOSTS = ["drive.google.com", "drive.usercontent.google.com"];
const googleHost = (host: string, kind: "drive" | "docs") => GOOGLE_HOSTS.includes(host) || host.endsWith(".googleusercontent.com") || (kind === "docs" && host === "docs.google.com");

/** How one link is fetched: `url` is the first request; redirects must stay within the kind's hosts (`cvRedirectAllowed`). */
export type CvFetchPlan = { kind: "storage" | "drive" | "docs"; url: string; id?: string };

const secureUrl = (url: string) => {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return null; }
  return parsed.protocol === "https:" && !parsed.username && !parsed.password && !parsed.port ? parsed : null;
};

/** The fetch plan of a GHL "Approved CV Link", or null for a link the import does not fetch. */
export function cvFetchPlan(link: string): CvFetchPlan | null {
  const parsed = secureUrl(link.trim());
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (host === "drive.google.com") {
    const id = /^\/file\/d\/([^/]+)(?:\/[^/]*)?\/?$/.exec(parsed.pathname)?.[1] ?? (["/open", "/uc"].includes(parsed.pathname) ? parsed.searchParams.get("id") : null);
    return id && GOOGLE_FILE_ID.test(id) ? { kind: "drive", id, url: `https://drive.google.com/uc?export=download&id=${id}` } : null;
  }
  if (host === "docs.google.com") {
    const id = /^\/document\/d\/([^/]+)(?:\/.*)?$/.exec(parsed.pathname)?.[1];
    return id && GOOGLE_FILE_ID.test(id) ? { kind: "docs", id, url: `https://docs.google.com/document/d/${id}/export?format=pdf` } : null;
  }
  return CV_IMPORT_HOSTS.some(entry => host === entry.host && (!entry.path || parsed.pathname.startsWith(entry.path))) ? { kind: "storage", url: parsed.href } : null;
}

/** Is this link one the import may fetch? */
export const cvImportHostAllowed = (url: string) => cvFetchPlan(url) !== null;

/** May a fetch of this plan follow a redirect (or a download form) to `url`? HTTPS, no credentials or port, and the plan's hosts only. */
export function cvRedirectAllowed(plan: CvFetchPlan, url: string): boolean {
  const parsed = secureUrl(url);
  if (!parsed) return false;
  if (plan.kind === "storage") return CV_IMPORT_HOSTS.some(entry => parsed.hostname === entry.host && (!entry.path || parsed.pathname.startsWith(entry.path)));
  return googleHost(parsed.hostname.toLowerCase(), plan.kind);
}

/** A redirect to Google's sign-in: the file is not shared publicly. */
export const isGoogleSignIn = (url: string) => { try { const host = new URL(url).hostname.toLowerCase(); return host === "accounts.google.com" || host.endsWith(".accounts.google.com"); } catch { return false; } };

const decodeHtml = (text: string) => text.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&#x3d;|&#61;/gi, "=");

/**
 * Google Drive's "virus scan warning" page for a large file: the address its download form (or its old `confirm=` link) leads to, or null. Followed once, and only when
 * `cvRedirectAllowed` passes. `base` is the page's own address, `id` the plan's file ID.
 */
export function driveConfirmUrl(html: string, base: string, id?: string): string | null {
  const form = /<form\b[^>]*\bid=["']download-form["'][^>]*>([\s\S]*?)<\/form>/i.exec(html) ?? /<form\b[^>]*\baction=["'][^"']*(?:download|uc)[^"']*["'][^>]*>([\s\S]*?)<\/form>/i.exec(html);
  if (form) {
    const action = /\baction=["']([^"']+)["']/i.exec(form[0])?.[1];
    if (action) {
      try {
        const url = new URL(decodeHtml(action), base);
        for (const input of form[1].matchAll(/<input\b[^>]*>/gi)) {
          const name = /\bname=["']([^"']+)["']/i.exec(input[0])?.[1], value = /\bvalue=["']([^"']*)["']/i.exec(input[0])?.[1];
          if (name && value !== undefined && /\btype=["']hidden["']/i.test(input[0])) url.searchParams.set(decodeHtml(name), decodeHtml(value));
        }
        return url.href;
      } catch { return null; }
    }
  }
  const href = /href=["']([^"']*[?&](?:amp;)?confirm=[^"']*)["']/i.exec(html)?.[1];
  if (href) { try { return new URL(decodeHtml(href), base).href; } catch { return null; } }
  const token = /[?&]confirm=([0-9A-Za-z_-]+)/.exec(html)?.[1];
  return token && id ? `https://drive.google.com/uc?export=download&confirm=${token}&id=${id}` : null;
}

/** An HTML answer that asks for a sign-in or for access: the file is not shared publicly. */
export const looksPrivate = (html: string) => /accounts\.google\.com|ServiceLogin|You need access|Request access|need permission/i.test(html);

/** How long one fetch may take, the whole body included. */
export const CV_IMPORT_TIMEOUT_MS = 5_000;
/** The largest PDF the import accepts, the same 10 MB as an upload. */
export const CV_IMPORT_MAX_BYTES = MAX_RECEIPT_BYTES;
/** Contacts fetched per press. */
export const CV_IMPORT_BATCH = 25;
/** The most redirects followed, each to an allowed host only. */
export const CV_IMPORT_MAX_REDIRECTS = 3;

/** The event notes staff read in the CV history. */
export const CV_IMPORTED_NOTE = "Imported from GHL";
export const CV_ATTACHED_NOTE = "Attached by staff";
/** Issue #742: attached together with a blacked-out partner copy. Never `CV_ATTACHED_NOTE`, so the hosted link cannot show the CV itself, whatever happens to the copy. */
export const CV_ATTACHED_WITH_COPY_NOTE = "Attached by staff with a partner copy";

/** The host of a link, or "" when it is not a web address. For the counts of hosts outside the allow-list (Check counts); never logged. */
export function linkHost(url: string): string {
  try { return new URL(url).hostname.toLowerCase(); } catch { return ""; }
}

const ENCRYPT = new TextEncoder().encode("/Encrypt");
/** True when the bytes hold an `/Encrypt` entry: a password-protected (encrypted) PDF, which partners and the redaction cannot read. */
export function pdfEncrypted(bytes: Uint8Array): boolean {
  outer: for (let at = 0; at <= bytes.length - ENCRYPT.length; at += 1) {
    for (let index = 0; index < ENCRYPT.length; index += 1) if (bytes[at + index] !== ENCRYPT[index]) continue outer;
    return true;
  }
  return false;
}

/** Why one PDF was refused. */
export type CvPdfProblem = "empty" | "too_large" | "not_pdf" | "protected";
/** Checks the bytes of an approved CV: not empty, at most 10 MB, starts as a PDF, not password protected. */
export function checkApprovedPdf(bytes: Uint8Array): CvPdfProblem | null {
  if (!bytes.length) return "empty";
  if (bytes.length > CV_IMPORT_MAX_BYTES) return "too_large";
  if (sniffReceipt(bytes.subarray(0, 16)) !== "pdf") return "not_pdf";
  if (pdfEncrypted(bytes)) return "protected";
  return null;
}

/** Why one contact's import failed. Stored per contact, so a later press moves on to the next contacts. */
export const CV_IMPORT_FAILURES = ["host", "status", "timeout", "fetch", "redirect", "too_large", "empty", "not_pdf", "protected", "storage", "private"] as const;
export type CvImportFailure = typeof CV_IMPORT_FAILURES[number];
export const CV_IMPORT_FAILURE_LABEL: Record<CvImportFailure, string> = {
  host: "Link is not on Google Drive, Google Docs or GHL file storage", status: "Link did not answer with a file", timeout: "Link took too long", fetch: "Link could not be reached", redirect: "Link redirects to another site",
  too_large: "PDF is over 10 MB", empty: "File is empty", not_pdf: "File is not a PDF", protected: "PDF is password protected", storage: "PDF could not be stored", private: "Link is not shared publicly (attach it by hand)",
};

/** Check counts: what a press would do, with nothing fetched and nothing written. `otherHosts` counts the links outside the allow-list by host (no links, no contacts). */
export type CvImportCounts = { wouldImport: number; noLink: number; badLink: number; hasCv: number; noAccount: number; failedBefore: number; /** New-flow players whose payment is not confirmed: no CV is approved before. */ waiting: number; otherHosts: Record<string, number> };
/** One contact whose import failed, for the report's list with a link to Player Detail. */
export type CvImportFailed = { contactId: string; name: string; reason: CvImportFailure };
/** A press of Import approved CVs: imported, failed, skipped (no link, already has a CV, no login, failed before) and how many still wait. */
export type CvImportRun = { imported: number; failed: number; skipped: number; remaining: number; failures: CvImportFailed[] };
export type CvImportReport = { dryRun: true; counts: CvImportCounts; failures: CvImportFailed[] } | ({ dryRun: false; counts: CvImportCounts } & CvImportRun);

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The Check counts sentence. */
export function cvCountsText(counts: CvImportCounts): string {
  const hosts = Object.entries(counts.otherHosts).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([host, n]) => `${host || "not a web address"} (${n})`);
  return `Check only, nothing changed: ${plural(counts.wouldImport, "CV")} would be imported. No link: ${counts.noLink}. Link not on Google Drive, Google Docs or GHL file storage: ${counts.badLink}${hosts.length ? ` (${hosts.join(", ")})` : ""}. Already has a CV: ${counts.hasCv}. No portal login yet: ${counts.noAccount}. Waiting for payment: ${counts.waiting}. Failed before: ${counts.failedBefore}.`;
}

/** The Import approved CVs sentence. No email is ever sent, so the sentence says so. */
export function cvRunText(run: CvImportRun): string {
  return `CVs imported: ${run.imported}. Failed: ${run.failed}. Skipped: ${run.skipped}. No email sent. Remaining: ${run.remaining}${run.remaining ? ", press again to import the next batch" : ""}.`;
}
