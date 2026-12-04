/** The Worker's bindings (wrangler.jsonc) and the settings it may also receive as bindings. Settings are read through env.ts. */
export type Env = {
  ROOMS: DurableObjectNamespace;
  /** "local" (or unset), "staging" or "production". Only a local run may use the development signing key. */
  APP_ENV?: string;
  /** The only Worker secret: the dotenvx private key that opens the encrypted values of the embedded .env.<environment>. */
  DOTENV_PRIVATE_KEY?: string;
  /** The HMAC key shared with the portal (apps/portal/.env.<environment>). Read through `setting`. */
  CHAT_SIGNING_KEY?: string;
};
