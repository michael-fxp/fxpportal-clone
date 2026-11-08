import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { NextConfig } from "next";
import { parseEnvFile } from "./src/lib/env-file";
import { envFile, envTarget, plaintextSettings } from "./src/lib/env-target";

// The committed .env.<target> holds dotenvx ciphertext, one file per environment (plan 0055). The target is CLOUDFLARE_ENV (production when it is not set, a local run);
// the file must exist and hold ciphertext only: nothing falls back to another file, and a plaintext value is never embedded. The ciphertext goes into the server bundle
// and is opened at runtime with DOTENV_PRIVATE_KEY, which lives only in Cloudflare runtime secrets (see src/server/runtime-env.ts).
const file = envFile(envTarget(process.env.CLOUDFLARE_ENV));
if (!existsSync(file)) throw new Error(`${file} is missing. Restore it from git, or create it with \`dotenvx set NAME value -f ${file}\` (see the README, Environment).`);
const encryptedEnv = parseEnvFile(readFileSync(file, "utf8"));
const plain = plaintextSettings(encryptedEnv);
if (plain.length) throw new Error(`${file} has values that are not encrypted (${plain.join(", ")}). Run \`dotenvx encrypt -f ${file}\` before building; the build embeds this file in the bundle.`);

// The dashboard plugin is staging only (plan 0081): for any other target, including an unset one, the package resolves to a stub that throws, so the build holds none of its code.
const target = envTarget(process.env.CLOUDFLARE_ENV);
const infraStub = "./src/server/better-auth-infra-stub.ts";

const config: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  env: { ENCRYPTED_ENV: JSON.stringify(encryptedEnv) },
  ...(target === "staging" ? {} : {
    turbopack: { resolveAlias: { "@better-auth/infra": infraStub } },
    webpack: (webpackConfig: { resolve: { alias: Record<string, string> } }) => { webpackConfig.resolve.alias["@better-auth/infra"] = resolve(process.cwd(), infraStub); return webpackConfig; },
  }),
};

export default config;
