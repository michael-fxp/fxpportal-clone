import { Hono } from "hono";
import { bearerAuth } from "hono/bearer-auth";
import { HTTPException } from "hono/http-exception";
import { validator } from "hono/validator";
import { ConfigError, searchEngineToken } from "./env";
import { indexStatus, startRun } from "./indexer";
import { queryWords, searchContacts } from "./search";
import type { Env } from "./types";

/**
 * The only HTTP surface of the Worker (plan 0034). It has no public address: the portal reaches it through a service binding, and every route also needs the
 * bearer token (SEARCH_ENGINE_TOKEN) as a second lock. Nothing else is routed (404). Failures answer a generic 500; the log gets an event name only.
 */
export const app = new Hono<{ Bindings: Env }>();
const NO_STORE = { "cache-control": "no-store" };

// The token comes from the encrypted .env, so the check is built per request (the opened value is cached). Without a token nothing is served.
app.use("*", (c, next) => bearerAuth<{ Bindings: Env }>({ token: searchEngineToken(c.env) })(c, next));

// GET /suggest?q=: up to three words, 2 to 100 characters. Answers id, email, firstName and lastName of at most five contacts.
app.get("/suggest", validator("query", (value, c) => {
  const words = queryWords(value.q);
  return words ? { words } : c.json({ error: "Enter 2 to 100 characters, in up to 3 words." }, 400);
}), async c => c.json({ matches: await searchContacts(c.env.DB, c.req.valid("query").words) }, 200, NO_STORE));

// GET /status: the latest run, the last good one and the number of searchable contacts.
app.get("/status", async c => c.json(await indexStatus(c.env.DB), 200, NO_STORE));

// POST /seed: starts a full load now, as the cron does. 202 with the run id, or 409 while a run is still going.
app.post("/seed", async c => {
  const run = await startRun(c.env, "seed");
  return run ? c.json({ runId: run.runId }, 202, NO_STORE) : c.json({ error: "A run is already in progress." }, 409, NO_STORE);
});

app.notFound(c => c.json({ error: "Not found." }, 404, NO_STORE));

app.onError((error, c) => {
  if (error instanceof HTTPException) return error.getResponse(); // the bearer check's 401
  console.error(JSON.stringify({ event: error instanceof ConfigError ? error.event : "engine_request_failed" }));
  return c.json({ error: "The request could not be completed." }, 500, NO_STORE);
});
