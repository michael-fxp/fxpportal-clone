import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadRootEnv } from "./env";

loadRootEnv();

export type Role = "admin" | "closer" | "editor" | "player" | "partner";
export const AUTH_DIR = resolve(process.cwd(), "e2e/.auth");
export const statePath = (role: Role | "actor") => resolve(AUTH_DIR, `${role}.json`);

/** Sign-in details from the root .env: the admin pair every portal task uses, and the test closer's pair (added once its default password is changed). */
export const credentials: Record<Role, { email?: string; password?: string }> = {
  admin: { email: process.env.FUTXPERFORM_PORTAL_EMAIL, password: process.env.FUTXPERFORM_PORTAL_PASSWORD },
  closer: { email: process.env.FUTXPERFORM_CLOSER_EMAIL, password: process.env.FUTXPERFORM_CLOSER_PASSWORD },
  // Issue #139, local only: a seeded staff account with the Highlight Editors hub, and a player past the payment gate with the Video step unlocked (`pnpm video:player`).
  editor: { email: process.env.FUTXPERFORM_EDITOR_EMAIL, password: process.env.FUTXPERFORM_EDITOR_PASSWORD },
  player: { email: process.env.FUTXPERFORM_PLAYER_EMAIL, password: process.env.FUTXPERFORM_PLAYER_PASSWORD },
  // Issue #398, local only: a seeded partner login (active, password set) for the partner portal cases.
  partner: { email: process.env.FUTXPERFORM_PARTNER_EMAIL, password: process.env.FUTXPERFORM_PARTNER_PASSWORD },
};

/** Issue #139: the local-only cases and their sign-ins run only against a loopback portal, so no session for them is ever made against a deployed one. */
export const loopback = () => { try { return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(process.env.FUTXPERFORM_PORTAL_URL ?? "").hostname); } catch { return false; } };
export const has = (role: Role) => Boolean(credentials[role].email && credentials[role].password);

/** A role is usable once its sign-in worked and the account really has that role (auth.setup.ts writes the session only then). Read at run time, not at load. */
export const ready = (role: Role) => existsSync(statePath(role));

/**
 * Who fills in the registration form: the test closer when it signed in as a closer, otherwise the admin (the form is open to both).
 * auth.setup.ts records the choice next to the session, and the specs use the session `actor.json`.
 */
export const actorRole = (): Role => (existsSync(resolve(AUTH_DIR, "actor.role")) && readFileSync(resolve(AUTH_DIR, "actor.role"), "utf8").trim() === "closer" ? "closer" : "admin");
