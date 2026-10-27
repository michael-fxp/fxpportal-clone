import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadRootEnv } from "./env";

loadRootEnv();

export type Role = "admin" | "closer";
export const AUTH_DIR = resolve(process.cwd(), "e2e/.auth");
export const statePath = (role: Role | "actor") => resolve(AUTH_DIR, `${role}.json`);

/** Sign-in details from the root .env: the admin pair every portal task uses, and the test closer's pair (added once its default password is changed). */
export const credentials: Record<Role, { email?: string; password?: string }> = {
  admin: { email: process.env.FUTXPERFORM_PORTAL_EMAIL, password: process.env.FUTXPERFORM_PORTAL_PASSWORD },
  closer: { email: process.env.FUTXPERFORM_CLOSER_EMAIL, password: process.env.FUTXPERFORM_CLOSER_PASSWORD },
};
export const has = (role: Role) => Boolean(credentials[role].email && credentials[role].password);

/** A role is usable once its sign-in worked and the account really has that role (auth.setup.ts writes the session only then). Read at run time, not at load. */
export const ready = (role: Role) => existsSync(statePath(role));

/**
 * Who fills in the registration form: the test closer when it signed in as a closer, otherwise the admin (the form is open to both).
 * auth.setup.ts records the choice next to the session, and the specs use the session `actor.json`.
 */
export const actorRole = (): Role => (existsSync(resolve(AUTH_DIR, "actor.role")) && readFileSync(resolve(AUTH_DIR, "actor.role"), "utf8").trim() === "closer" ? "closer" : "admin");
