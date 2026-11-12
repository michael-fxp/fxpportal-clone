/** The Worker's bindings (wrangler.jsonc). */
export interface Env {
  /**
   * The portal's own R2 bucket (the same one the portal binds as PORTAL_FILES: portal-files, portal-files-staging, portal-files-production). It is PRIVATE and holds payment receipts, so this Worker
   * writes only under the key prefix `welcome/` and never reads or lists. The portal serves the PDFs itself at /welcome/<id>.pdf.
   */
  WELCOME_FILES: R2Bucket;
}

/** What the portal sends to POST /generate. */
export type WelcomeValues = {
  /** The greeting name: the player's, or the parent's when a guardian filled in the form. */
  recipientName: string;
  /** The sign-in address of the portal (https). */
  portalUrl: string;
  /** The player's login email. */
  playerEmail: string;
  /** The support text, for example an email and a phone number. */
  contact: string;
};
