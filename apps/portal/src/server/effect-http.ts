/**
 * Issue #627 (epic #626): the HTTP bridge for Effect 4 in route handlers. Server only: `effect` may be imported under `src/server/`, `src/app/api/` and `tests/` (eslint.config.mjs).
 *
 * A handler builds an `Effect<Response, AppError>` and returns `runEffectRoute(effect)`. A tagged `AppError` becomes its HTTP status and `{ error }`. A defect (a bug, a throw,
 * an interrupt) becomes a 500 with a fixed body and one log line that names the event and nothing else, so no input, message or stack leaves the Worker.
 */
import { Data, Effect, Exit, Result } from "effect";
import type { z } from "zod";

/** The message of each error is shown to the user. Keep it free of secrets, ids and internals. */
export class UnauthorizedError extends Data.TaggedError("UnauthorizedError")<{ readonly message: string }> {
  constructor(args: { readonly message?: string } = {}) { super({ message: args.message ?? "Sign in to continue." }); }
}
export class ForbiddenError extends Data.TaggedError("ForbiddenError")<{ readonly message: string }> {
  constructor(args: { readonly message?: string } = {}) { super({ message: args.message ?? "You do not have access to this." }); }
}
export class NotFoundError extends Data.TaggedError("NotFoundError")<{ readonly message: string }> {
  constructor(args: { readonly message?: string } = {}) { super({ message: args.message ?? "Not found." }); }
}
export class ConflictError extends Data.TaggedError("ConflictError")<{ readonly message: string }> {
  constructor(args: { readonly message?: string } = {}) { super({ message: args.message ?? "This conflicts with the current state." }); }
}

export interface ValidationIssue { readonly path: string; readonly message: string }
export class ValidationError extends Data.TaggedError("ValidationError")<{ readonly message: string; readonly issues?: readonly ValidationIssue[] }> {
  constructor(args: { readonly message?: string; readonly issues?: readonly ValidationIssue[] } = {}) { super({ message: args.message ?? "Invalid request.", issues: args.issues }); }
}

/** `service` names the system that failed (logs and code only, never the body). `status` is 502 for a bad answer and 503 for no answer. */
export class UpstreamError extends Data.TaggedError("UpstreamError")<{ readonly message: string; readonly service: string; readonly status: 502 | 503 }> {
  constructor(args: { readonly service: string; readonly status: 502 | 503; readonly message?: string }) { super({ message: args.message ?? "A connected service is not available. Try again soon.", service: args.service, status: args.status }); }
}

export type AppError = UnauthorizedError | ForbiddenError | NotFoundError | ConflictError | ValidationError | UpstreamError;

type ErrorOf<Tag extends AppError["_tag"]> = Extract<AppError, { readonly _tag: Tag }>;

/** One row per tag. A new error without a row fails the typecheck. */
const STATUS_OF: { readonly [Tag in AppError["_tag"]]: (error: ErrorOf<Tag>) => number } = {
  UnauthorizedError: () => 401,
  ForbiddenError: () => 403,
  NotFoundError: () => 404,
  ConflictError: () => 409,
  ValidationError: () => 400,
  UpstreamError: error => error.status,
};

const isAppError = (value: unknown): value is AppError =>
  typeof value === "object" && value !== null && "_tag" in value && typeof value._tag === "string" && Object.hasOwn(STATUS_OF, value._tag);

const statusOf = (error: AppError): number => (STATUS_OF[error._tag] as (error: AppError) => number)(error);

const json = (status: number, body: unknown): Response => Response.json(body, { status });

const errorResponse = (error: AppError): Response =>
  json(statusOf(error), error._tag === "ValidationError" && error.issues ? { error: error.message, issues: error.issues } : { error: error.message });

export interface RunEffectRouteOptions {
  /** Name of the log line when the route fails with a defect. Snake case, like the repo's other events. */
  readonly event?: string;
  readonly log?: (line: string) => void;
}

/**
 * Runs the handler's effect once, at the edge of the route. Never nest `Effect.runPromise` inside it.
 * A defect or an interrupt wins over a typed failure in the same cause: it is a 500, so a bug never shows as a user error.
 */
export async function runEffectRoute(effect: Effect.Effect<Response, AppError>, options: RunEffectRouteOptions = {}): Promise<Response> {
  const exit = await Effect.runPromiseExit(effect);
  if (Exit.isSuccess(exit)) return exit.value;
  if (!Exit.hasDies(exit) && !Exit.hasInterrupts(exit)) {
    const found = Exit.findError(exit);
    if (Result.isSuccess(found) && isAppError(found.success)) return errorResponse(found.success);
  }
  (options.log ?? console.error)(JSON.stringify({ event: options.event ?? "effect_route_failed" }));
  return json(500, { error: "Internal server error." });
}

/** Zod 4 `safeParse` as an Effect. The issues keep their path (dotted) and message, never the input. */
export function parseWithZod<S extends z.ZodType>(schema: S, input: unknown): Effect.Effect<z.output<S>, ValidationError> {
  return Effect.suspend(() => {
    const parsed = schema.safeParse(input);
    return parsed.success
      ? Effect.succeed(parsed.data)
      : Effect.fail(new ValidationError({ issues: parsed.error.issues.map(issue => ({ path: issue.path.map(String).join("."), message: issue.message })) }));
  });
}
