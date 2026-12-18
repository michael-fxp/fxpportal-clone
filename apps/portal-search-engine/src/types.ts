/** The Worker's bindings (wrangler.jsonc) and the settings it may also receive as bindings. Settings are read through env.ts. */
export type Env = {
  DB: D1Database;
  QUEUE: Queue<IndexMessage>;
  /** The only Worker secret: the dotenvx private key that opens the encrypted values of the embedded .env. */
  DOTENV_PRIVATE_KEY?: string;
  SEARCH_ENGINE_TOKEN?: string;
  GHL_PRIVATE_TOKEN?: string;
  GHL_LOCATION_ID?: string;
  REQUIRED_CONTACT_TYPE?: string;
  GHL_PAGE_LIMIT?: string;
  /** Testing only: a loopback address that replaces the GHL API address. */
  GHL_API_BASE?: string;
};

/**
 * One step of a run. `cursor` is the number of the next GHL page to load (null starts at the first page); `finalize` closes the run once every page is in.
 * Loading a page twice is harmless, so a message that is delivered again does no damage.
 */
/** GHL's `searchAfter` of the last contact on a page: the next page starts after it (page numbers stop at 10,000 results). */
export type SearchAfter = (string | number)[];

export type IndexMessage = { runId: string; cursor: number | null; after?: SearchAfter; finalize?: undefined } | { runId: string; finalize: true; cursor?: undefined };

/** A contact as the suggest search answers it: nothing else about the contact is kept or returned. */
export type Contact = { id: string; email: string; firstName: string; lastName: string };
