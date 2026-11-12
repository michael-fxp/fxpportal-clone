import type { WelcomeValues } from "./types";

/**
 * Validation of POST /generate (plan 0067). Strict on purpose: the three values end up in a public file and in a PDF, so only the three known keys are accepted, each a short single-line
 * string. The portal address must be https, the email must look like one. Characters the PDF font cannot draw are caught later, in the renderer (`ValidationError`).
 */
export class ValidationError extends Error {
  constructor(message: string) { super(message); this.name = "ValidationError"; }
}

export const LIMITS = { recipientName: 120, portalUrl: 300, playerEmail: 254, contact: 300 } as const;
const EMAIL = /^[^\s@<>,;"'()[\]\\]+@[^\s@<>,;"'()[\]\\]+\.[^\s@<>,;"'()[\]\\]+$/;
const CONTROL = /[\u0000-\u001f\u007f\u2028\u2029]/;

const text = (value: unknown, name: string, max: number) => {
  if (typeof value !== "string") throw new ValidationError(`${name} must be text`);
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > max) throw new ValidationError(`${name} must be 1 to ${max} characters`);
  if (CONTROL.test(trimmed)) throw new ValidationError(`${name} must be one line`);
  return trimmed;
};

/** The three values, trimmed, or a ValidationError naming the field (never its value). */
export function parseWelcomeValues(input: unknown): WelcomeValues {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new ValidationError("body must be an object");
  const extra = Object.keys(input).filter(key => !(key in LIMITS));
  if (extra.length) throw new ValidationError("unknown field");
  const body = input as Record<string, unknown>;
  const portalUrl = text(body.portalUrl, "portalUrl", LIMITS.portalUrl);
  let url: URL;
  try { url = new URL(portalUrl); } catch { throw new ValidationError("portalUrl must be a web address"); }
  // https only, except a loopback address over http so a local run (APP_URL http://localhost:3000) can make the PDF. A real address is never accepted over http.
  const loopback = url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1");
  if ((url.protocol !== "https:" && !loopback) || !url.hostname || url.username || url.password) throw new ValidationError("portalUrl must be an https address");
  const playerEmail = text(body.playerEmail, "playerEmail", LIMITS.playerEmail);
  if (!EMAIL.test(playerEmail)) throw new ValidationError("playerEmail must be an email address");
  const contact = text(body.contact, "contact", LIMITS.contact);
  const recipientName = text(body.recipientName, "recipientName", LIMITS.recipientName);
  return { recipientName, portalUrl: url.href, playerEmail, contact };
}
