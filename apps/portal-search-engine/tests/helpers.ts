import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { getPlatformProxy } from "wrangler";
import { DEAD_LETTER_QUEUE, handleBatch } from "../src/indexer";
import type { Deps } from "../src/indexer";
import type { Env, IndexMessage } from "../src/types";

/** A local D1 database from wrangler's simulator (real SQLite), with the migrations applied in order. Each call gets a fresh, non-persistent database. */
export async function openEngineDb() {
  const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath: resolve("wrangler.jsonc"), persist: false });
  const database = proxy.env.DB;
  for (const name of (await readdir(resolve("migrations"))).filter(file => file.endsWith(".sql")).sort()) {
    const sql = await readFile(resolve("migrations", name), "utf8");
    await database.batch(sql.replace(/--[^\n]*/g, "").split(";").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
  }
  return { proxy, database };
}

/** A queue that only records what is sent. `failNext` makes the next send throw. */
export function fakeQueue() {
  const queue = {
    sent: [] as IndexMessage[], failNext: false,
    async send(body: IndexMessage) { if (queue.failNext) { queue.failNext = false; throw new Error("queue down"); } queue.sent.push(body); },
    async sendBatch() { throw new Error("not used"); },
  };
  return queue;
}
export type FakeQueue = ReturnType<typeof fakeQueue>;

export const TOKEN = "test-engine-token";
/** The Worker's environment for a test: the local database, the fake queue and plain settings (no network, no ciphertext). */
export function testEnv(database: D1Database, queue: FakeQueue, extra: Partial<Env> = {}): Env {
  return { DB: database, QUEUE: queue as unknown as Env["QUEUE"], SEARCH_ENGINE_TOKEN: TOKEN, GHL_PRIVATE_TOKEN: "ghl-token", GHL_LOCATION_ID: "loc-1", REQUIRED_CONTACT_TYPE: "Customer", GHL_PAGE_LIMIT: "100", ...extra };
}

export type FakeContact = { id: string; firstName?: string; lastName?: string; email?: string; type?: string };
export type GhlCall = { url: string; method: string; headers: Record<string, string>; body: { locationId: string; page?: number; pageLimit: number; filters: unknown; searchAfter?: [number, string] } };

/**
 * A fake GHL contacts search: pages the given contacts by the page and pageLimit in the request, and records each call. `fail` scripts a failure for a page,
 * once or for good; `total: false` leaves GHL's total out of the answer. `searchAfter: true` gives each contact GHL's cursor ([index, id]) and answers a request
 * that sends one; `maxPage` refuses page numbers above it with a 422, as GHL does past 10,000 results.
 */
export function fakeGhl(contacts: FakeContact[], options: { total?: boolean; searchAfter?: boolean; maxPage?: number } = {}) {
  const calls: GhlCall[] = [];
  const fail = new Map<number, { status: number; headers?: Record<string, string>; times: number }>();
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as GhlCall["body"];
    calls.push({ url: String(input), method: init?.method ?? "GET", headers: init?.headers as Record<string, string>, body });
    if (body.page !== undefined && options.maxPage !== undefined && body.page > options.maxPage) return new Response("page too deep", { status: 422 });
    const scripted = body.page === undefined ? undefined : fail.get(body.page);
    if (scripted && scripted.times > 0) { scripted.times--; return new Response("upstream details", { status: scripted.status, headers: scripted.headers }); }
    const start = body.searchAfter ? body.searchAfter[0] + 1 : ((body.page ?? 1) - 1) * body.pageLimit;
    const page = contacts.slice(start, start + body.pageLimit).map((contact, offset) => (options.searchAfter ? { ...contact, searchAfter: [start + offset, contact.id] } : contact));
    return Response.json({ contacts: page, ...(options.total === false ? {} : { total: contacts.length }) });
  }) as unknown as typeof fetch;
  return { calls, fail, fetchImpl, pages: () => calls.map(call => call.body.page ?? -1) };
}

/** `count` contacts with distinct names and emails, ids c001, c002 ... */
export const contacts = (count: number): FakeContact[] => Array.from({ length: count }, (_, index) => {
  const n = String(index + 1).padStart(3, "0");
  return { id: `c${n}`, firstName: `First${n}`, lastName: `Last${n}`, email: `person${n}@example.com`, type: "customer" };
});

export type Outcome = { body: unknown; queue: string; attempt: number; result: "ack" | "retry"; delaySeconds?: number };

/**
 * Delivers queued messages one at a time, as the platform does with max_batch_size 1: an acknowledged message is done, a retried one comes back with the
 * next attempt number, and after `maxRetries` retries it moves to the dead-letter queue. Runs until nothing is left (or `limit` deliveries, a safety stop).
 */
export async function drain(env: Env, queue: FakeQueue, deps: Deps, options: { maxRetries?: number; limit?: number } = {}): Promise<Outcome[]> {
  const maxRetries = options.maxRetries ?? 3, outcomes: Outcome[] = [], log = console.log;
  console.log = () => undefined; // the Worker's progress notes are noise here; failures still reach console.error
  const pending: { body: unknown; queue: string; attempt: number }[] = [];
  const take = () => { while (queue.sent.length) pending.push({ body: queue.sent.shift(), queue: "portal-search-engine-queue", attempt: 1 }); };
  take();
  try {
    while (pending.length && outcomes.length < (options.limit ?? 200)) {
      const next = pending.shift()!;
      let result: Outcome["result"] | undefined, delaySeconds: number | undefined;
      const message = { body: next.body, attempts: next.attempt, ack: () => { result = "ack"; }, retry: (retry?: { delaySeconds?: number }) => { result = "retry"; delaySeconds = retry?.delaySeconds; } };
      await handleBatch({ queue: next.queue, messages: [message] } as unknown as MessageBatch<unknown>, env, deps);
      outcomes.push({ body: next.body, queue: next.queue, attempt: next.attempt, result: result!, delaySeconds });
      if (result === "retry") pending.unshift(next.attempt > maxRetries ? { ...next, queue: DEAD_LETTER_QUEUE, attempt: 1 } : { ...next, attempt: next.attempt + 1 });
      take();
    }
  } finally { console.log = log; }
  return outcomes;
}

/** Runs the body with console.log and console.error recorded, so a test can read what was logged and keep the output quiet. */
export async function captureLog<T>(run: () => Promise<T>): Promise<{ value: T; lines: string[] }> {
  const { log, error } = console, lines: string[] = [];
  console.log = console.error = (...args: unknown[]) => { lines.push(args.map(String).join(" ")); };
  try { return { value: await run(), lines }; } finally { console.log = log; console.error = error; }
}
