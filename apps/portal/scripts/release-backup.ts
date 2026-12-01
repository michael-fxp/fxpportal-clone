/**
 * Release backup (issue #349). The hard gate before a release: run it right before you publish the release, and paste its block into the release notes.
 *
 *   pnpm --filter @fxp/portal release:backup --env staging|production --out <folder outside the repo>
 *
 * It records a D1 Time Travel bookmark for the portal database and the search engine database, exports BOTH databases with `wrangler d1 export` into --out, and
 * prints a release-notes block with both bookmarks, both files and the restore commands. The exports hold personal data (PII), password hashes and sessions: the script
 * refuses a folder inside the repo and makes each file readable by its owner only (mode 0600). Keep them on an encrypted disk and delete them after the 48-hour watch.
 * Nothing is written to the databases. This is a hard gate: if it fails, do not start the release.
 */
import { chmodSync, existsSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import pkg from "../package.json";
import { bookmarkOf, exportFileName, isInside, releaseEnvOf, releaseNotesBlock } from "../src/lib/release-checks";
import type { BackupRecord, ReleaseEnv } from "../src/lib/release-checks";
import { redact } from "../src/lib/staging-data";
import { isEntry, runMain } from "./lib/staging-target";
import { REPO_ROOT, optionOf, releaseDatabases, scoped, wranglerRunner } from "./lib/release-target";
import type { ReleaseDatabase, Runner } from "./lib/release-target";

export type BackupDeps = {
  run: Runner;
  now: () => Date;
  version: string;
  repoRoot: string;
  /** The real path with the case on disk (macOS ignores case) and symlinks resolved, for the part that exists; the rest is appended as typed. Creates nothing. */
  canonical: (path: string) => string;
  /** Creates the folder and makes it owner only (mode 0700, also when it already exists); gives its canonical path. */
  prepareFolder: (path: string) => string;
  /** Creates the empty export file owner only (mode 0600) before wrangler writes it, so it is never readable by others. */
  prepareFile: (path: string) => void;
  /** Makes an export readable by its owner only (mode 0600). */
  secure: (path: string) => void;
  /** Deletes a failed or partial export. */
  discard: (path: string) => void;
};

/** realpathSync.native of the nearest existing ancestor (it gives the case on disk and resolves symlinks), then the part that does not exist yet. */
export function canonicalPath(path: string): string {
  const full = resolve(path);
  if (existsSync(full)) return realpathSync.native(full);
  const parent = dirname(full);
  return parent === full ? full : join(canonicalPath(parent), basename(full));
}

export const defaultDeps = (): BackupDeps => ({
  run: wranglerRunner(),
  now: () => new Date(),
  version: pkg.version,
  repoRoot: realpathSync.native(REPO_ROOT),
  canonical: canonicalPath,
  prepareFolder: path => { mkdirSync(path, { recursive: true, mode: 0o700 }); chmodSync(path, 0o700); return realpathSync.native(path); },
  prepareFile: path => { writeFileSync(path, "", { mode: 0o600, flag: "w" }); chmodSync(path, 0o600); },
  secure: path => { if (existsSync(path)) chmodSync(path, 0o600); },
  discard: path => rmSync(path, { force: true }),
});

/** Case-insensitive on macOS and Windows, where the file system ignores case. */
const inside = (path: string, root: string) => process.platform === "darwin" || process.platform === "win32" ? isInside(path.toLowerCase(), root.toLowerCase()) : isInside(path, root);

const refuseInside = (path: string, root: string) => {
  if (inside(path, root)) throw new Error(`Refusing to write the export inside the repo (${path}). Give --out a folder outside ${root}: the export holds personal data.`);
};

async function bookmark(deps: BackupDeps, target: ReleaseDatabase, env: ReleaseEnv): Promise<string> {
  const result = await deps.run(scoped(target.app, env, ["d1", "time-travel", "info", target.database, "--json"]));
  const found = result.status === 0 ? bookmarkOf(result.stdout) : null;
  if (!found) throw new Error(`No Time Travel bookmark for ${target.database}: ${redact(`${result.stderr}\n${result.stdout}`)}. Stop: do not release without a backup.`);
  return found;
}

/** Bookmarks both databases, exports the portal database, and returns the record and the release-notes block. */
export async function backup(env: ReleaseEnv, out: string | undefined, deps: BackupDeps): Promise<{ record: BackupRecord; block: string }> {
  if (!out?.trim()) throw new Error("Give --out <folder outside the repo> for the export.");
  const wanted = resolve(out.trim());
  refuseInside(wanted, deps.repoRoot);
  // Before anything is created: the canonical path catches another letter case (macOS) and a symlink into the repo.
  refuseInside(deps.canonical(wanted), deps.repoRoot);
  const folder = deps.prepareFolder(wanted);
  refuseInside(folder, deps.repoRoot);
  const databases = releaseDatabases(env), at = deps.now();
  const portal = await bookmark(deps, databases.portal, env), engine = await bookmark(deps, databases.engine, env);
  const exported = async (target: ReleaseDatabase) => {
    const path = resolve(folder, exportFileName(target.database, at));
    deps.prepareFile(path);
    const result = await deps.run(scoped(target.app, env, ["d1", "export", target.database, "--remote", "--output", path, "--skip-confirmation"]));
    if (result.status !== 0) deps.discard(path);
    if (result.status !== 0) throw new Error(`The export of ${target.database} failed: ${redact(`${result.stderr}\n${result.stdout}`)}. Stop: do not release without a backup.`);
    deps.secure(path);
    return path;
  };
  const portalPath = await exported(databases.portal), enginePath = await exported(databases.engine);
  const record: BackupRecord = { env, version: deps.version, at, portal: { database: databases.portal.database, bookmark: portal, exportPath: portalPath }, engine: { database: databases.engine.database, bookmark: engine, exportPath: enginePath } };
  return { record, block: releaseNotesBlock(record) };
}

if (isEntry(import.meta.url)) runMain(async () => {
  const args = process.argv.slice(2), env = releaseEnvOf(args);
  const { block } = await backup(env, optionOf(args, "--out"), defaultDeps());
  console.log(block);
  return 0;
});
