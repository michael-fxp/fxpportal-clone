/**
 * Loaded before every portal test (`--import`, see package.json). The default invite password is a secret read from the environment (`DEFAULT_INVITE_PASSWORD`, see
 * `server/default-password.ts`); the tests use this made-up value. It is not the value of any real environment.
 */
process.env.DEFAULT_INVITE_PASSWORD ??= "Test-only-invite-password-1";
