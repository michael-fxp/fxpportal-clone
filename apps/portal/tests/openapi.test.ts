import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildOpenApi, routePath } from "../src/lib/openapi";
import { openApiFromDisk } from "../scripts/openapi-disk";

test("routePath: params, catch-alls and route groups", () => {
  assert.equal(routePath("src/app/api/players/[id]/route.ts"), "/api/players/{id}");
  assert.equal(routePath("src/app/api/auth/[...all]/route.ts"), "/api/auth/{all}");
  assert.equal(routePath("src/app/api/(x)/health/route.ts"), "/api/health");
});

test("buildOpenApi: one operation per exported method, summary from the comment above it", () => {
  const spec = buildOpenApi([{ file: "src/app/api/things/[id]/route.ts", source: "/** File. */\nimport x from 'y';\n/** Read a thing. */\nexport async function GET() {}\nexport const POST = handler;\n" }]);
  const path = spec.paths["/api/things/{id}"]!;
  assert.equal(path.get!.summary, "Read a thing.");
  assert.equal(path.post!.summary, "File.");
  assert.deepEqual(path.get!.parameters!.map(p => p.name), ["id"]);
  assert.equal(path.get!.operationId, "getApiThingsId");
});

test("src/data/openapi.json is a valid spec the generator can rebuild", () => {
  const stored = JSON.parse(readFileSync("src/data/openapi.json", "utf8"));
  assert.equal(stored.openapi, "3.1.0");
  assert.ok(Object.keys(openApiFromDisk().paths).length > 0);
});

test("/docs is admin only", () => {
  const route = readFileSync("src/app/docs/route.ts", "utf8");
  assert.ok(route.includes('workflowDenied(await sessionUser(request), "apiDocs.view")'));
});
