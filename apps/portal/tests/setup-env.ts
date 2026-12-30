/**
 * Loaded before every portal test (`--import`, see package.json). The shared default password that staff accounts started with before issue #900 is a secret read from the
 * environment (`DEFAULT_INVITE_PASSWORD`, see `server/default-password.ts`); the tests use this made-up value, for an account invited before then and to show that no new
 * account holds it. It is not the value of any real environment.
 */
process.env.DEFAULT_INVITE_PASSWORD ??= "Test-only-invite-password-1";
