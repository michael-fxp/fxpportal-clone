import assert from "node:assert/strict";
import test from "node:test";
import { Cause, Effect } from "effect";
import { z } from "zod";
import {
  ConflictError, ForbiddenError, NotFoundError, UnauthorizedError, UpstreamError, ValidationError, parseWithZod, runEffectRoute, type AppError,
} from "../src/server/effect-http";

const run = async (effect: Effect.Effect<Response, AppError>) => {
  const lines: string[] = [];
  const response = await runEffectRoute(effect, { event: "test_route_failed", log: line => lines.push(line) });
  const text = await response.text();
  const body = response.headers.get("content-type")?.includes("json") ? JSON.parse(text) as Record<string, unknown> : {};
  return { response, body, text, lines };
};

test("a successful effect returns its own Response untouched", async () => {
  const own = new Response("created", { status: 201, headers: { "x-test": "1" } });
  const { response, lines } = await run(Effect.succeed(own));
  assert.equal(response.status, 201);
  assert.equal(response.headers.get("x-test"), "1");
  assert.deepEqual(lines, []);
});

const CASES: readonly [string, AppError, number, string][] = [
  ["UnauthorizedError", new UnauthorizedError(), 401, "Sign in to continue."],
  ["ForbiddenError", new ForbiddenError(), 403, "You do not have access to this."],
  ["NotFoundError", new NotFoundError(), 404, "Not found."],
  ["ConflictError", new ConflictError(), 409, "This conflicts with the current state."],
  ["ValidationError", new ValidationError(), 400, "Invalid request."],
  ["UpstreamError 502", new UpstreamError({ service: "ghl", status: 502 }), 502, "A connected service is not available. Try again soon."],
  ["UpstreamError 503", new UpstreamError({ service: "ghl", status: 503 }), 503, "A connected service is not available. Try again soon."],
];

for (const [name, error, status, message] of CASES) {
  test(`${name} answers ${status} with its message`, async () => {
    const { response, body, lines } = await run(Effect.fail(error));
    assert.equal(response.status, status);
    assert.match(response.headers.get("content-type") ?? "", /application\/json/);
    assert.deepEqual(body, { error: message });
    assert.deepEqual(lines, []);
  });
}

test("a custom message replaces the default", async () => {
  const { body } = await run(Effect.fail(new NotFoundError({ message: "Player not found." })));
  assert.deepEqual(body, { error: "Player not found." });
});

test("an upstream error does not name the service in the body", async () => {
  const { text } = await run(Effect.fail(new UpstreamError({ service: "airwallex-internal-host", status: 502 })));
  assert.doesNotMatch(text, /airwallex/);
});

test("a ValidationError with issues returns them", async () => {
  const issues = [{ path: "email", message: "Enter a valid email." }];
  const { response, body } = await run(Effect.fail(new ValidationError({ message: "Check the form.", issues })));
  assert.equal(response.status, 400);
  assert.deepEqual(body, { error: "Check the form.", issues });
});

test("a failure raised inside Effect.gen is mapped like any other", async () => {
  const { response, body } = await run(Effect.gen(function* () {
    yield* Effect.succeed(1);
    return yield* new ForbiddenError({ message: "Staff only." });
  }));
  assert.equal(response.status, 403);
  assert.deepEqual(body, { error: "Staff only." });
});

test("a defect answers 500 with a fixed body and one log line with the event only", async () => {
  const secret = "token=abc123 for jane@example.test";
  const { response, body, text, lines } = await run(Effect.die(new Error(secret)) as Effect.Effect<Response, AppError>);
  assert.equal(response.status, 500);
  assert.deepEqual(body, { error: "Internal server error." });
  assert.equal(lines.length, 1);
  assert.deepEqual(JSON.parse(lines[0]!), { event: "test_route_failed" });
  for (const output of [text, lines[0]!]) {
    assert.doesNotMatch(output, /abc123|jane@example|Error:|\bat \S+ \(|stack/);
  }
});

test("a thrown error inside the effect is a defect, not a user error", async () => {
  const { response, body, lines } = await run(Effect.sync(() => { throw new Error("boom with details"); }));
  assert.equal(response.status, 500);
  assert.deepEqual(body, { error: "Internal server error." });
  assert.doesNotMatch(lines.join(""), /boom/);
});

test("an interrupted effect answers 500", async () => {
  const { response, body, lines } = await run(Effect.interrupt as Effect.Effect<Response, AppError>);
  assert.equal(response.status, 500);
  assert.deepEqual(body, { error: "Internal server error." });
  assert.equal(lines.length, 1);
});

test("a defect next to a typed failure still answers 500", async () => {
  const { response } = await run(Effect.failCause(Cause.combine(Cause.fail(new NotFoundError()), Cause.die("bug"))));
  assert.equal(response.status, 500);
});

test("a failure that is not an AppError answers 500", async () => {
  const { response, body, lines } = await run(Effect.fail({ _tag: "SomethingElse", detail: "internal" }) as unknown as Effect.Effect<Response, AppError>);
  assert.equal(response.status, 500);
  assert.deepEqual(body, { error: "Internal server error." });
  assert.doesNotMatch(lines.join(""), /internal/);
});

test("the default event names the log line when none is given", async () => {
  const lines: string[] = [];
  await runEffectRoute(Effect.die("x") as Effect.Effect<Response, AppError>, { log: line => lines.push(line) });
  assert.deepEqual(lines.map(line => JSON.parse(line)), [{ event: "effect_route_failed" }]);
});

const Signup = z.object({ email: z.email(), age: z.number().int().min(18), address: z.object({ city: z.string().min(1) }) });

test("parseWithZod returns the parsed output", async () => {
  const input = { email: "a@example.test", age: 20, address: { city: "Lisbon" }, extra: "dropped" };
  const result = await Effect.runPromise(parseWithZod(Signup, input));
  assert.deepEqual(result, { email: "a@example.test", age: 20, address: { city: "Lisbon" } });
});

test("parseWithZod fails with a 400 and one issue per bad field, with dotted paths", async () => {
  const { response, body, text } = await run(Effect.flatMap(parseWithZod(Signup, { email: "nope", age: 3, address: { city: "" } }), () => Effect.succeed(new Response("ok"))));
  assert.equal(response.status, 400);
  const issues = body.issues as { path: string; message: string }[];
  assert.deepEqual(issues.map(issue => issue.path).sort(), ["address.city", "age", "email"]);
  assert.ok(issues.every(issue => issue.message.length > 0));
  assert.doesNotMatch(text, /nope/);
});

test("parseWithZod reports a bad root with an empty path", async () => {
  const { body } = await run(Effect.flatMap(parseWithZod(Signup, "text"), () => Effect.succeed(new Response("ok"))));
  assert.equal((body.issues as { path: string }[])[0]?.path, "");
});
