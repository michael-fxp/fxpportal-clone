import { existsSync, readFileSync } from "node:fs";
import type { NextConfig } from "next";
import { parseEnvFile } from "./src/lib/env-file";
import { envFile, envTarget, plaintextSettings } from "./src/lib/env-target";
import { PRIVACY_URL } from "./src/lib/privacy";

// The committed .env.<target> holds dotenvx ciphertext, one file per environment (plan 0055). The target is CLOUDFLARE_ENV (production when it is not set, a local run);
// the file must exist and hold ciphertext only: nothing falls back to another file, and a plaintext value is never embedded. The ciphertext goes into the server bundle
// and is opened at runtime with DOTENV_PRIVATE_KEY, which lives only in Cloudflare runtime secrets (see src/server/runtime-env.ts).
const file = envFile(envTarget(process.env.CLOUDFLARE_ENV));
if (!existsSync(file)) throw new Error(`${file} is missing. Restore it from git, or create it with \`dotenvx set NAME value -f ${file}\` (see the README, Environment).`);
const encryptedEnv = parseEnvFile(readFileSync(file, "utf8"));
const plain = plaintextSettings(encryptedEnv);
if (plain.length) throw new Error(`${file} has values that are not encrypted (${plain.join(", ")}). Run \`dotenvx encrypt -f ${file}\` before building; the build embeds this file in the bundle.`);

// The dashboard plugin (`@better-auth/infra`) is in every build since plan 0090: staging and production may run it when their key is set; src/server/better-auth-dash.ts refuses it at runtime anywhere else.

const config: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  // No Next.js dev indicator badge in local runs (it shows in demo recordings and screenshots).
  devIndicators: false,
  env: { ENCRYPTED_ENV: JSON.stringify(encryptedEnv) },
  // Issue #660 (slice 3): the deployed Worker answers /privacy in worker.ts (src/server/edge-redirect.ts) before Next.js; this is the same 308 for `next dev`.
  redirects: async () => [{ source: "/privacy", destination: PRIVACY_URL, permanent: true }],
  // Issue #660 (slice 6): /reset-password is prerendered (the forgot-password form). The reset link, /reset-password?token=…, goes to the page that reads the token
  // per request; the address and the query stay as they are. Before the file routes, since /reset-password is one.
  rewrites: async () => ({ beforeFiles: [{ source: "/reset-password", has: [{ type: "query", key: "token" }], destination: "/reset-password/link" }], afterFiles: [], fallback: [] }),
  // Issue #545: the Worker is one bundle (OpenNext's handler.mjs) and its isolate must stay under Cloudflare's 128 MB. The build uses webpack (`next build --webpack` in
  // package.json): Turbopack copied the shared server code into each route (27 copies of a 770 KB chunk, handler.mjs 46 MB, heap 144 MB after startup).
  // Next splits the server code with `chunks: "all", minChunks: 2` and webpack's default limit of 30 chunks per route; a route over the limit gets shared modules copied
  // back in. No limit here: every shared module is in one chunk, once.
  // `next dev` stays on Turbopack (fast reloads); Next refuses a webpack hook without this key there. Production builds are webpack only.
  turbopack: {},
  // Issue #660 (slice 5): an import from these barrels becomes an import of the one module that holds the name. Without it, a server component's
  // `import { X } from "@fxp/design-system"` put every "use client" module of the package (Kanban, charts, DataTable, pdf, all of radix-ui) in the page's client
  // JavaScript: 510 KB gzip on /login. `sideEffects` in the design system's package.json lets webpack drop the modules a page does not use.
  experimental: { optimizePackageImports: ["@fxp/design-system", "radix-ui"] },
  webpack: (webpackConfig, { isServer, dev, nextRuntime }) => {
    const split = webpackConfig.optimization?.splitChunks;
    if (isServer && !dev && nextRuntime === "nodejs" && split) webpackConfig.optimization.splitChunks = { ...split, maxInitialRequests: Infinity, maxAsyncRequests: Infinity };
    return webpackConfig;
  },
};

export default config;
