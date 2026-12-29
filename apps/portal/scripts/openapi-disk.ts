import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { buildOpenApi } from "../src/lib/openapi";

/** Every src/app/api/**\/route.ts under the portal (run from apps/portal), read for buildOpenApi. */
export function openApiFromDisk(root = process.cwd()) {
  const files = (readdirSync(join(root, "src/app/api"), { recursive: true }) as string[]).filter(file => file.replace(/\\/g, "/").endsWith("/route.ts") || file === "route.ts");
  return buildOpenApi(files.map(file => ({ file: relative(root, join(root, "src/app/api", file)), source: readFileSync(join(root, "src/app/api", file), "utf8") })));
}
