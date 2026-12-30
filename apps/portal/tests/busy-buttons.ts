// Issue #898: finds the client files behind the onboarding pages that send a request or change the page without `useBusyAction`. Used by busy-buttons-guard.test.ts.
import { existsSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** Reads a source file by its path from `apps/portal/src`; undefined when there is no such file. */
export type ReadSource = (path: string) => string | undefined;

const IMPORT = /(?:^|\n)\s*(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']\s*\)/g;
const ENDINGS = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];
/** A request that changes something (any method but GET), or a page change the router helper does not make. */
const SENDS = [/\bfetch\([^;]*?\bmethod\s*(?::\s*(?!"GET")|[,}])/s, /\bnew XMLHttpRequest\b/, /\bnavigator\.sendBeacon\(/, /\blocation\.(?:assign|replace|reload)\(/, /\blocation\.href\s*=[^=]/];
/** A button's own copy of the busy flag, which `useBusyAction` replaces (decision 13). */
const OWN_FLAG = /\[\s*(?:busy|sending|saving|submitting)\s*,\s*set[A-Z]\w*\s*\]\s*=\s*useState\b/;
const comments = /\/\*[\s\S]*?\*\/|(^|[^:"'`])\/\/[^\n]*/g;

export const sourceReader = (src: string): ReadSource => path => {
  const file = join(src, path);
  return existsSync(file) && statSync(file).isFile() ? readFileSync(file, "utf8") : undefined;
};

function imports(path: string, code: string, read: ReadSource) {
  const found: string[] = [];
  for (const match of code.matchAll(IMPORT)) {
    const name = match[1] ?? match[2];
    const base = name.startsWith("@/") ? name.slice(2) : name.startsWith(".") ? resolve("/", dirname(path), name).slice(1) : null;
    if (base === null) continue;
    const file = ENDINGS.map(ending => base + ending).find(candidate => read(candidate) !== undefined);
    if (file) found.push(file);
  }
  return found;
}

/** The layouts a page is drawn inside: `layout.tsx` in each folder above it, up to `app/`. A layout can replace the page (the invoice details screen does). */
function layoutsOf(page: string) {
  const folders = dirname(page).split("/");
  return folders.map((_, index) => `${folders.slice(0, index + 1).join("/")}/layout.tsx`);
}

export type BusyFinding = { file: string; problem: "sends without useBusyAction" | "keeps its own busy flag" };

/**
 * Follows the imports of `pages` and of the layouts around them (type-only imports left out) and looks at the browser code: a `"use client"` file and everything it imports. A `.tsx` file that sends must use
 * `useBusyAction` itself and keep no busy flag of its own. A `.ts` helper that sends (it has no button) passes when every client file that imports it uses the hook.
 */
export function busyFindings(pages: readonly string[], read: ReadSource): BusyFinding[] {
  const client = new Set<string>(), importers = new Map<string, Set<string>>(), seen = new Set<string>();
  const queue = [...new Set(pages.flatMap(page => [page, ...layoutsOf(page)]))].map(file => ({ file, inBrowser: false }));
  for (let next = queue.shift(); next; next = queue.shift()) {
    const code = read(next.file);
    if (code === undefined) continue;
    const inBrowser = next.inBrowser || /^\s*["']use client["']/.test(code);
    const key = `${next.file}:${inBrowser}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (inBrowser) client.add(next.file);
    for (const file of imports(next.file, code, read)) {
      if (inBrowser) importers.set(file, (importers.get(file) ?? new Set()).add(next.file));
      queue.push({ file, inBrowser });
    }
  }
  const text = (file: string) => (read(file) ?? "").replace(comments, "$1");
  const sends = (file: string) => SENDS.some(pattern => pattern.test(text(file)));
  const hooked = (file: string) => /\buseBusyAction\(/.test(text(file));
  const findings: BusyFinding[] = [];
  for (const file of [...client].sort()) {
    if (!sends(file)) continue;
    const helper = file.endsWith(".ts");
    const users = helper ? [...(importers.get(file) ?? [])].filter(user => user.endsWith(".tsx")) : [file];
    if (helper ? users.some(user => !hooked(user)) : !hooked(file)) findings.push({ file, problem: "sends without useBusyAction" });
    else if (!helper && OWN_FLAG.test(text(file))) findings.push({ file, problem: "keeps its own busy flag" });
  }
  return findings;
}

/** The pages of the onboarding flow (issue #898, scope): registering a player, paying, account access, the player's steps, and the staff pages a player waits on. */
export const ONBOARDING_PAGES = [
  "app/(app)/onboarding/page.tsx",
  "app/(auth)/pay/[token]/page.tsx",
  "app/(app)/player/home/page.tsx", "app/(payment)/player/payment/page.tsx", "app/(payment)/player/agreement/page.tsx", "app/(app)/player/shortlist/page.tsx",
  "app/(auth)/login/page.tsx", "app/(auth)/launch/page.tsx", "app/(auth)/accept-invite/page.tsx", "app/(auth)/reset-password/page.tsx", "app/(auth)/reset-password/link/page.tsx", "app/(auth)/change-password/page.tsx",
  "app/(app)/approvals/[id]/page.tsx", "app/(app)/cv-review/page.tsx", "app/(app)/cv-review/[id]/page.tsx", "app/(app)/video/page.tsx", "app/(app)/video/editing/page.tsx",
] as const;
