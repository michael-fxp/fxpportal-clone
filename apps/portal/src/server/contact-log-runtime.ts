import { getAuth } from "./auth";
import { db } from "./db";
import type { ContactLogDeps } from "./contact-log";

/** The Worker's database and the session, for the contact log handlers (issue #181). */
export async function contactLogDeps(): Promise<ContactLogDeps> {
  return {
    database: await db(),
    session: async request => (await (await getAuth()).api.getSession({ headers: request.headers }))?.user ?? null,
  };
}
