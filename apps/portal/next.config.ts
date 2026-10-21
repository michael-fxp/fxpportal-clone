import { existsSync, readFileSync } from "node:fs";
import type { NextConfig } from "next";
import { parseEnvFile } from "./src/lib/env-file";

// The committed .env holds dotenvx ciphertext. It is embedded in the server bundle and opened at runtime with
// DOTENV_PRIVATE_KEY, which lives only in Cloudflare runtime secrets (see src/server/runtime-env.ts).
const encryptedEnv = existsSync(".env") ? parseEnvFile(readFileSync(".env", "utf8")) : {};

const config: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  env: { ENCRYPTED_ENV: JSON.stringify(encryptedEnv) },
};

export default config;
