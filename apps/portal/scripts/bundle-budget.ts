/**
 * Issue #545: the portal Worker's bundle budget, run by `pnpm run check` (root) as `pnpm --filter @fxp/portal bundle:budget`.
 *
 *   tsx scripts/bundle-budget.ts            build the Worker as the deploy does (scripts/opennext.ts build --env staging), then check handler.mjs
 *   tsx scripts/bundle-budget.ts --no-build check the last build only
 *   tsx scripts/bundle-budget.ts --heap     also start the built Worker in local workerd and print its heap right after the first request
 *
 * Why: the Worker is one bundle, and its isolate must stay under Cloudflare's 128 MB. At 0.172.x handler.mjs was 46-48 MB (Turbopack copied the shared server code into
 * 27 routes) and the heap after startup was 144 MB, so every request started cold. After the fix it is about 19.6 MB with a 67 MB heap. The budget (25 MB) leaves room
 * for growth and still fails long before the heap nears the limit. It is in `check` (a build of 2 to 3 minutes) because a bundle regression is invisible in tests.
 * It also fails when the server chunks hold near-copies again (3 or more chunks over 100 KB with the same size), the sign of per-route duplication.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const HANDLER = ".open-next/server-functions/default/apps/portal/handler.mjs";
export const BUDGET_BYTES = 25_000_000;
export const COPY_MIN_BYTES = 100_000, COPY_MAX = 2;

/** Groups of same-size server chunks over `COPY_MIN_BYTES` with more than `COPY_MAX` members: near-copies of one chunk. */
export function copiedChunks(sizes: readonly number[]): { bytes: number; copies: number }[] {
  const counts = new Map<number, number>();
  for (const size of sizes) if (size >= COPY_MIN_BYTES) counts.set(size, (counts.get(size) ?? 0) + 1);
  return [...counts].filter(([, copies]) => copies > COPY_MAX).map(([bytes, copies]) => ({ bytes, copies })).sort((a, b) => b.bytes * b.copies - a.bytes * a.copies);
}

/** The verdict: the problems (empty when within budget). */
export function budgetProblems(handlerBytes: number, chunkSizes: readonly number[]): string[] {
  const problems: string[] = [];
  if (handlerBytes > BUDGET_BYTES) problems.push(`handler.mjs is ${mb(handlerBytes)} MB, over the ${mb(BUDGET_BYTES)} MB budget.`);
  for (const group of copiedChunks(chunkSizes)) problems.push(`${group.copies} server chunks of ${Math.round(group.bytes / 1000)} KB each: near-copies of one chunk (per-route duplication).`);
  return problems;
}
const mb = (bytes: number) => (bytes / 1_000_000).toFixed(1);

function chunkSizes(dir: string): number[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true, withFileTypes: true }).filter(entry => entry.isFile() && entry.name.endsWith(".js")).map(entry => statSync(join(entry.parentPath, entry.name)).size);
}

function build() {
  // `next build` rewrites next-env.d.ts for production types; put the committed (dev) one back so a check leaves the tree clean.
  const nextEnv = existsSync("next-env.d.ts") ? readFileSync("next-env.d.ts", "utf8") : null;
  try { buildOnce(); } finally { if (nextEnv !== null) writeFileSync("next-env.d.ts", nextEnv); }
}
function buildOnce() {
  const run = () => spawnSync(resolve("node_modules/.bin/tsx"), ["scripts/opennext.ts", "build", "--env", "staging"], { encoding: "utf8", maxBuffer: 1 << 28 });
  let result = run();
  // Next.js stops a build once to show a security advisory and continues on the next run ("Retry the same command to continue").
  if (result.status !== 0 && /SecurityFatalError/.test(`${result.stdout}${result.stderr}`)) result = run();
  if (result.status !== 0) { process.stdout.write(result.stdout); process.stderr.write(result.stderr); throw new Error("The Worker build failed, so the bundle budget was not checked."); }
}

/** Starts the built Worker in local workerd, sends one request, and reads the isolate's heap through the inspector. */
async function heapAfterStart(): Promise<number> {
  const port = 3190, inspector = 9390;
  const child = spawn(resolve("node_modules/.bin/wrangler"), ["dev", "--port", String(port), "--inspector-port", String(inspector)], { stdio: ["ignore", "pipe", "pipe"], detached: true });
  try {
    let output = "";
    child.stdout.on("data", chunk => { output += chunk; });
    for (let i = 0; i < 120 && !output.includes("Ready on"); i++) await new Promise(done => setTimeout(done, 500));
    await (await fetch(`http://127.0.0.1:${port}/api/health`)).text();
    const socket = new WebSocket(`ws://127.0.0.1:${inspector}/ws`, { headers: { origin: "https://devtools.devprod.cloudflare.dev" } } as unknown as string[]);
    await new Promise((done, fail) => { socket.onopen = done; socket.onerror = fail; });
    const ask = (id: number, method: string) => new Promise<Record<string, number>>(done => {
      socket.addEventListener("message", event => { const data = JSON.parse(String(event.data)); if (data.id === id) done(data.result); });
      socket.send(JSON.stringify({ id, method, params: {} }));
    });
    await ask(9001, "Runtime.enable");
    const used = (await ask(9002, "Runtime.getHeapUsage")).usedSize;
    socket.close();
    return used;
  } finally { try { process.kill(-child.pid!, "SIGKILL"); } catch { /* gone */ } }
}

async function main() {
  const args = process.argv.slice(2);
  if (!args.includes("--no-build")) build();
  if (!existsSync(HANDLER)) throw new Error(`${HANDLER} is missing: build first.`);
  const handlerBytes = statSync(HANDLER).size, sizes = chunkSizes(".next/server/chunks");
  console.log(`handler.mjs ${mb(handlerBytes)} MB (budget ${mb(BUDGET_BYTES)} MB); ${sizes.length} server chunks.`);
  if (args.includes("--heap")) console.log(`Heap after startup (local workerd): ${((await heapAfterStart()) / 1048576).toFixed(1)} MiB.`);
  const problems = budgetProblems(handlerBytes, sizes);
  if (problems.length) { for (const problem of problems) console.error(problem); process.exit(1); }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve("scripts/bundle-budget.ts")) void main().catch(error => { console.error(error instanceof Error ? error.message : error); process.exit(1); });
