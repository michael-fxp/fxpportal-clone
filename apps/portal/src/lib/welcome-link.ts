/**
 * The Welcome PDF link (plan 0067). The PDF lives in the portal's own PRIVATE R2 bucket (PORTAL_FILES, which also holds payment receipts) under the key `welcome/<id>.pdf`, written by the
 * welcome-pdf Worker, and the portal itself serves it at `/welcome/<id>.pdf` (src/app/welcome/[file]/route.ts): public, no sign-in, GET only, nothing but welcome/ keys. The id is 128
 * random bits as 32 hex characters. Receipts are `submissions/<submission id>/<random>.<ext>`, so a receipt key can never start with `welcome/`. Pure: shared by the route, the client of the
 * Worker and the tests.
 */
export const WELCOME_PREFIX = "welcome/";
/** The only file name the route answers: 32 lowercase hex characters and `.pdf`. */
export const WELCOME_FILE = /^[0-9a-f]{32}\.pdf$/;
/** The id the Worker answers. */
export const WELCOME_ID = /^[0-9a-f]{32}$/;
/** The link dies this long after the object was written, whether or not the bucket's lifecycle rule has removed it yet. */
export const WELCOME_DAYS = 30;
export const WELCOME_MAX_AGE_MS = WELCOME_DAYS * 24 * 60 * 60 * 1000;
/** The name the player's browser shows. */
export const WELCOME_DOWNLOAD_NAME = "FUTXPERFORM-Welcome-Guide.pdf";

/** The bucket key of a file name from the address, or undefined for anything that is not exactly `<32 hex>.pdf` (so no other key, path or receipt can be reached). */
export const welcomeKey = (file: string): string | undefined => (WELCOME_FILE.test(file) ? `${WELCOME_PREFIX}${file}` : undefined);

/** The public address of a Welcome PDF: the portal's own address plus /welcome/<id>.pdf. */
export const welcomeUrl = (baseUrl: string, id: string) => new URL(`/welcome/${id}.pdf`, baseUrl).href;
