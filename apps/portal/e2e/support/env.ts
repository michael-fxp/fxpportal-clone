import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Loads the git-ignored root `.env` (plaintext, never committed) into process.env for the production tests (plan 0035). Values already in the environment
 * win. Only the lines of the form NAME=value are read; nothing is printed.
 */
export function loadRootEnv(file = resolve(process.cwd(), "../../.env")) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const found = /^\s*([A-Z][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!found || line.trimStart().startsWith("#")) continue;
    const [, name, raw] = found;
    if (process.env[name] === undefined) process.env[name] = raw.replace(/^(["'])(.*)\1$/, "$2");
  }
}
