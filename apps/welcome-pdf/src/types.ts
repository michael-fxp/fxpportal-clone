/** The Worker's bindings (wrangler.jsonc). */
export interface Env {
  /** The public R2 bucket the PDFs are written to. Separate from the portal's private receipts bucket. */
  WELCOME_FILES: R2Bucket;
  /** The public address of that bucket (a custom domain in production). Empty until the owner has turned public access on: nothing is generated without it. */
  PUBLIC_BASE_URL?: string;
}

/** What the portal sends to POST /generate. */
export type WelcomeValues = {
  /** The sign-in address of the portal (https). */
  portalUrl: string;
  /** The player's login email. */
  playerEmail: string;
  /** The support text, for example an email and a phone number. */
  contact: string;
};
