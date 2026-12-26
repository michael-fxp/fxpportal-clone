import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, cpSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { EMPTY_NEXT_ENV, WRANGLER_DEPLOY_ENV, buildEnvironment, takeEnv } from "../scripts/opennext";
import openNext from "../open-next.config";

/*
 * Plan 0055: the build picks the settings file by target. opennext's --env is not exported to the Next build (checked in @opennextjs/cloudflare 1.20.12), so
 * scripts/opennext.ts sets CLOUDFLARE_ENV, hides the dotenvx keys and empties next-env.mjs; next.config.ts turns CLOUDFLARE_ENV into the file it embeds.
 */
test("takeEnv finds --env in any of its spellings and leaves the other arguments alone", () => {
  assert.deepEqual(takeEnv(["--env", "staging", "--noMinify"]), { target: "staging", rest: ["--noMinify"] });
  assert.deepEqual(takeEnv(["--skipNextBuild", "--env=production"]), { target: "production", rest: ["--skipNextBuild"] });
  assert.deepEqual(takeEnv(["-e", "staging"]), { target: "staging", rest: [] });
  assert.deepEqual(takeEnv([]), { target: undefined, rest: [] });
  assert.throws(() => takeEnv(["--env"]), /--env needs a name/);
});

test("the build environment sets CLOUDFLARE_ENV and carries no dotenvx key", () => {
  const source = { PATH: "/bin", HOME: "/home/x", CLOUDFLARE_API_TOKEN: "t", CLOUDFLARE_ENV: "production", DOTENV_PRIVATE_KEY: "k1", DOTENV_PRIVATE_KEY_STAGING: "k2", DOTENV_PRIVATE_KEY_PRODUCTION: "k3", DOTENV_KEY: "k4" };
  const env = buildEnvironment(source, "staging");
  assert.equal(env.CLOUDFLARE_ENV, "staging", "the target wins over what the shell had");
  assert.deepEqual(Object.keys(env).sort(), ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ENV", "HOME", "PATH"]);
  assert.equal(JSON.stringify(env).includes("k1") || JSON.stringify(env).includes("k2") || JSON.stringify(env).includes("k3") || JSON.stringify(env).includes("k4"), false);
});

// Issue #817: `opennextjs-cloudflare deploy` would open the Workers AI binding (a remote session) after the workflow has migrated the database.
test("the workflows deploy the built Worker with wrangler, not through opennext, which has nothing else to do here: no cache to fill and no skew protection", () => {
  for (const env of ["staging", "production"]) {
    const workflow = readFileSync(resolve(`../../.github/workflows/deploy-${env}.yml`), "utf8");
    assert.ok(workflow.includes(`run: pnpm exec tsx scripts/opennext.ts deploy-built --env ${env}`), env); assert.doesNotMatch(workflow, /opennextjs-cloudflare deploy/);
  }
  assert.equal(WRANGLER_DEPLOY_ENV.OPEN_NEXT_DEPLOY, "true", "or wrangler hands the deploy back to opennext");
  const { incrementalCache, tagCache } = openNext.default.override ?? {};
  for (const cache of [incrementalCache, tagCache]) assert.ok(cache === undefined || cache === "dummy", "a real cache needs opennext's deploy to fill it: go back to it in scripts/opennext.ts");
  assert.notEqual(openNext.cloudflare?.skewProtection?.enabled, true);
});

test("the emptied next-env.mjs has the three modes opennext writes, all empty, and no value", async () => {
  const dir = mkdtempSync(join(tmpdir(), "fxp-next-env-"));
  try {
    const file = join(dir, "next-env.mjs");
    writeFileSync(file, EMPTY_NEXT_ENV);
    const module = await import(file) as Record<string, unknown>;
    assert.deepEqual(Object.keys(module).sort(), ["development", "production", "test"]);
    for (const mode of ["development", "production", "test"]) assert.deepEqual(module[mode], {});
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

/** The names (never the values) that next.config.ts embeds for a CLOUDFLARE_ENV, or the error it throws; run in a copy of the app folder so a missing file can be simulated. */
function embeddedNames(directory: string, cloudflareEnv: string | undefined) {
  const env = { ...process.env, ...(cloudflareEnv === undefined ? {} : { CLOUDFLARE_ENV: cloudflareEnv }) };
  if (cloudflareEnv === undefined) delete env.CLOUDFLARE_ENV;
  const code = `import("${resolve("node_modules/tsx/dist/esm/index.mjs").replace(/\\/g, "/")}").then(() => import("./next.config.ts")).then(m => console.log(Object.keys(JSON.parse(m.default.env.ENCRYPTED_ENV)).sort().join(",")))`;
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", code], { cwd: directory, env, encoding: "utf8" });
  return { status: result.status, out: result.stdout.trim(), err: result.stderr };
}

test("next.config.ts embeds .env.<CLOUDFLARE_ENV>: production by default, staging when asked, and stops on a missing file or an unknown name", () => {
  const copy = mkdtempSync(join(tmpdir(), "fxp-next-config-"));
  try {
    mkdirSync(join(copy, "src/lib"), { recursive: true });
    writeFileSync(join(copy, "package.json"), '{ "type": "module" }');
    for (const file of ["next.config.ts", "src/lib/env-file.ts", "src/lib/env-target.ts", "src/lib/privacy.ts", ".env.production", ".env.staging"]) cpSync(resolve(file), join(copy, file));
    const production = embeddedNames(copy, undefined);
    assert.equal(production.status, 0, production.err.slice(0, 300));
    assert.match(production.out, /DOTENV_PUBLIC_KEY_PRODUCTION/);
    assert.match(production.out, /RESEND_API_KEY/);
    assert.doesNotMatch(production.out, /GHL_READ_ONLY|STAGING/);
    assert.equal(embeddedNames(copy, "production").out, production.out);
    const staging = embeddedNames(copy, "staging");
    assert.equal(staging.status, 0, staging.err.slice(0, 300));
    assert.match(staging.out, /DOTENV_PUBLIC_KEY_STAGING/);
    assert.match(staging.out, /GHL_READ_ONLY/);
    // Staging sends email since plan 0067 and may hold its own RESEND_API_KEY (the owner's commit); what must never appear is production's header.
    assert.doesNotMatch(staging.out, /PRODUCTION/, "no production header in the staging bundle");
    const unknown = embeddedNames(copy, "preview");
    assert.notEqual(unknown.status, 0);
    assert.match(unknown.err, /Unknown environment "preview"/);
    rmSync(join(copy, ".env.staging"));
    const missing = embeddedNames(copy, "staging");
    assert.notEqual(missing.status, 0);
    assert.match(missing.err, /\.env\.staging is missing/);
    assert.equal(embeddedNames(copy, "production").status, 0, "production still builds: nothing falls back to it, and nothing breaks it");
    writeFileSync(join(copy, ".env.staging"), "DOTENV_PUBLIC_KEY_STAGING=\"02aa\"\nAPP_URL=http://plain.example\n");
    const plain = embeddedNames(copy, "staging");
    assert.notEqual(plain.status, 0);
    assert.match(plain.err, /not encrypted \(APP_URL\)/);
    assert.doesNotMatch(plain.err, /plain\.example/, "the plaintext value is not echoed");
  } finally { rmSync(copy, { recursive: true, force: true }); }
});
