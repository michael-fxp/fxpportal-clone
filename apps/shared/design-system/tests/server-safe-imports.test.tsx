// PR #195 QA: BankDetailsList (a server block) called copyKindFor from the "use client" copy-button module, and the player payment page returned 500.
// On the server every export of a "use client" module is a client reference: a component can be rendered, but a plain function cannot be called.
// So a block without "use client" may import only components (capitalised names) and types from a client module; pure helpers go in a plain module.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";

const dir = new URL("../src/components/", import.meta.url);
const isClient = (source: string) => /^\s*["']use client["']/.test(source);
const read = (name: string) => readFileSync(new URL(name, dir), "utf8");
const resolve = (spec: string) => [".tsx", ".ts"].map(ext => `${spec.replace(/^\.\//, "")}${ext}`).find(name => existsSync(new URL(name, dir)));

test("server-renderable components call no function from a \"use client\" module", () => {
  const problems: string[] = [];
  for (const file of readdirSync(dir).filter(name => /\.tsx?$/.test(name))) {
    const source = read(file);
    if (isClient(source)) continue;
    for (const [, names, spec] of source.matchAll(/import\s+(?!type\b)\{([^}]*)\}\s+from\s+["'](\.\/[^"']+)["']/g)) {
      const target = resolve(spec!);
      if (!target || !isClient(read(target))) continue;
      const values = names!.split(",").map(name => name.trim()).filter(name => name && !name.startsWith("type ")).map(name => name.split(/\s+as\s+/).pop()!);
      for (const name of values.filter(name => /^[a-z]/.test(name))) problems.push(`${file} imports ${name} from ${target}`);
    }
  }
  assert.deepEqual(problems, []);
});
