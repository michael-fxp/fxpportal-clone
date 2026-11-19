import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import type { BetterAuthPlugin } from "better-auth";
import { loadDash, loadSentinel, DASH_BLOCKED_PATHS } from "./better-auth-dash";
import { hashPassword, randomToken, verifyPassword } from "./password";
import { recordSignIn } from "./sign-in-sessions";
import type { SignInCfMetadata } from "./sign-in-sessions";
import type { AppEnvironment } from "@/lib/version";

/**
 * The Better Auth instance (plan 0081). It owns sign-in, sign-out and session rows; the portal's rules stay in account-auth.ts, which is the only caller and the only route to it.
 * `user` maps to the `account` table and `account` to `credential`. Sign-up off, no role or status as input, cookie cache off (a disabled account must lose access on its very next request),
 * no sliding renewal, the library's own rate limiter and telemetry off (the portal's throttles stay).
 */
const DAY = 86400;
export const SESSION_SECONDS = 7 * DAY;
export const INVALID_SIGN_IN = "Invalid email or password";
export const TOO_MANY_ATTEMPTS = "Too many attempts. Try again later.";
/** The setting's name, for logs and errors. Never its value. */
export const SECRET_NAME = "BETTER_AUTH_SECRET";
/** Set on the error a missing secret throws. A name, not a class: the bundler copies this module into several chunks, so instanceof would not hold across them. */
export const MISSING_SECRET = "MissingAuthSecret";
export const isMissingSecret = (error: unknown) => error instanceof Error && error.name === MISSING_SECRET;
/**
 * Used only on a local development or test run with no secret: random, one per process, never fixed, so sessions end when the process does.
 * Held on globalThis, not in a module constant: the bundler copies this module into each route's chunks, and a constant would give each copy its own secret (plan 0081, retro round 1).
 */
const LOCAL_SECRET = Symbol.for("fxp.betterAuth.localSecret");
const localSecret = () => { const global = globalThis as unknown as Record<symbol, string | undefined>; return global[LOCAL_SECRET] ??= randomToken(); };
/** The random fallback needs a local environment and a development or test process. A built Worker has NODE_ENV production, and an unset one counts as deployed. */
export const localFallbackAllowed = (environment: AppEnvironment, nodeEnv: string | undefined) => environment === "local" && (nodeEnv === "development" || nodeEnv === "test");

export type LibraryConfig = {
  database: D1Database;
  baseURL: string;
  secret?: string;
  environment: AppEnvironment;
  dashKey?: string;
  /** BETTER_AUTH_SENTINEL: Sentinel runs only when this is "on", on staging or production with the key (plans 0082 and 0090). */
  sentinel?: string;
  cf?: SignInCfMetadata;
  validateSchema?: boolean;
  /** The SQL rule for who may hold a session, for the refusal at session creation. */
  mayStartSession: (userId: string) => Promise<boolean>;
  throttle: (key: string, limit: number) => Promise<void>;
  /**
   * Keeps work that runs after the response alive: on Workers, `ctx.waitUntil` (plan 0081, retro round 2). Without it the library fires and forgets, and workerd cancels the dashboard plugin's
   * event sends when the response ends. With it set, the library's runInBackgroundOrAwait no longer awaits either. On staging that now carries the `lastActiveAt` writes (activity tracking) and
   * Sentinel's failed-attempt reports (plan 0082); nothing the portal reads in the same request depends on them. Library mail callbacks and its rate limiter stay off.
   */
  background?: (work: Promise<unknown>) => void;
};

export function librarySecret(environment: AppEnvironment, secret: string | undefined, nodeEnv: string | undefined = process.env.NODE_ENV) {
  if (secret) return secret;
  if (localFallbackAllowed(environment, nodeEnv)) return localSecret();
  throw Object.assign(new Error(`${SECRET_NAME} is not set.`), { name: MISSING_SECRET });
}

/** The library hashes on a miss, so a miss costs the same as a wrong password. Its hash must not throw on a password too short to store: nothing here ever stores this hash. */
const hashForLibrary = (password: string) => hashPassword(password.length < 8 ? password.padEnd(8, "\0") : password);

export async function createLibrary(config: LibraryConfig) {
  const { database, cf } = config;
  const dash = await loadDash({ appEnv: config.environment, key: config.dashKey });
  const sentinel = await loadSentinel({ appEnv: config.environment, key: config.dashKey, setting: config.sentinel });
  return betterAuth({
    appName: "FUTXPERFORM Portal",
    baseURL: config.baseURL,
    basePath: "/api/auth",
    secret: librarySecret(config.environment, config.secret),
    database,
    telemetry: { enabled: false },
    logger: { level: "error" },
    rateLimit: { enabled: false },
    disabledPaths: [...DASH_BLOCKED_PATHS],
    // Origin is checked by requireSameOrigin before anything reaches the library. The request's own origin may differ from APP_URL (127.0.0.1 and localhost, workers.dev): that is not a foreign one.
    trustedOrigins: request => { const host = request?.headers.get("host"); return host && request ? [new URL(`${new URL(request.url).protocol}//${host}`).origin] : []; },
    user: { modelName: "account" },
    account: { modelName: "credential", accountLinking: { enabled: false } },
    session: { expiresIn: SESSION_SECONDS, disableSessionRefresh: true, cookieCache: { enabled: false } },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: 8,
      maxPasswordLength: 256,
      password: { hash: hashForLibrary, verify: ({ hash, password }) => verifyPassword(password, hash) },
    },
    // validateSchema would read the whole schema through PRAGMAs for every instance, and there is one per request. tests/better-auth-regression.test.ts runs that check against the migrations instead.
    advanced: { ...(config.background ? { backgroundTasks: { handler: config.background } } : {}), ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] }, database: { validateSchema: config.validateSchema ?? false } },
    databaseHooks: {
      session: {
        create: {
          // The same answer as a wrong password. The password was already checked at full cost, so a refused account costs what any other failure does.
          before: async session => { if (!(await config.mayStartSession(session.userId))) throw new APIError("UNAUTHORIZED", { error: INVALID_SIGN_IN }); },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async ctx => {
        if (ctx.path !== "/sign-in/email") return;
        const email = typeof ctx.body?.email === "string" ? ctx.body.email : "", ip = ctx.headers?.get("cf-connecting-ip") || "local";
        const refuse = async (error: APIError) => {
          if (ctx.request) await recordSignIn(database, ctx.request, await accountIdFor(database, email), "failure", cf);
          throw error;
        };
        try {
          await config.throttle(`login-ip:${ip}`, 100);
          if (email) await config.throttle(`login-email:${email}`, 10);
        } catch (error) {
          if (error instanceof Response) await refuse(new APIError("TOO_MANY_REQUESTS", { error: TOO_MANY_ATTEMPTS }, { "retry-after": "900" }));
          throw error;
        }
        if (!email || !/^\S+@\S+\.\S+$/.test(email) || typeof ctx.body?.password !== "string" || ctx.body.password.length > 256) await refuse(new APIError("UNAUTHORIZED", { error: INVALID_SIGN_IN }));
      }),
    },
    // The portal's answer runs last: after the dashboard plugin's and Sentinel's own after hooks, so both still see a failed sign-in as the library's error (the failure event, plan 0081
    // Decision 19; the failed-attempt report, plan 0082). The library runs `hooks.after` before every plugin's, so the answer is a plugin of its own, listed last. The portal's `hooks.before`
    // (throttles, shape check) runs before any plugin's, so a refused request never reaches Sentinel.
    plugins: [...(dash ? [dash] : []), ...(sentinel ? [sentinel] : []), signInAnswer(database, cf)],
  });
}
/**
 * Sign-in history, then one answer for the form: exactly `{ success: true }` or the one 401. The session token stays in the signed cookie, and every failure has one answer, so nothing tells an
 * unknown email from a wrong password.
 */
const signInAnswer = (database: D1Database, cf: SignInCfMetadata | undefined) => ({
  id: "fxp-sign-in-answer",
  hooks: {
    after: [{
      matcher: (ctx: { path?: string }) => ctx.path === "/sign-in/email",
      handler: createAuthMiddleware(async ctx => {
        const session = ctx.context.newSession;
        if (ctx.request) await recordSignIn(database, ctx.request, session?.user.id ?? await accountIdFor(database, typeof ctx.body?.email === "string" ? ctx.body.email : ""), session ? "success" : "failure", cf);
        return session ? ctx.json({ success: true }) : ctx.json({ error: INVALID_SIGN_IN }, { status: 401 });
      }),
    }],
  },
} satisfies BetterAuthPlugin);
export type Library = Awaited<ReturnType<typeof createLibrary>>;

export const accountIdFor = async (database: D1Database, email: string) =>
  email ? (await database.prepare("SELECT id FROM account WHERE email=? COLLATE NOCASE").bind(email).first<{ id: string }>())?.id ?? null : null;
