/**
 * The Airwallex Sandbox (demo API) client of the capture (issue #682, decisions 9, 10 and 14). It only ever talks to https://api-demo.airwallex.com and simulates a deposit into the
 * EUR global account, so the real `deposit.settled` webhook reaches staging.
 *
 * Endpoint (Airwallex API reference, checked 23 Dec 2026, https://www.airwallex.com/docs/api/simulation/deposits):
 * - POST /api/v1/authentication/login with `x-client-id` and `x-api-key`: `{ token }`, a bearer token for 30 minutes.
 * - GET  /api/v1/global_accounts: the account's global accounts (`id`, `currency`, `status`, `account_number` or `iban`).
 * - POST /api/v1/simulation/deposit/create: `global_account_id`, `amount` (major units), `payer_name`, `reference`, `status` (the target status, SETTLED by default). It answers PENDING and
 *   settles on its own a moment later, which sends `deposit.settled`. The deposit's `reference` (what GET /api/v1/deposits/{id} and the portal read) is the request's `reference`: without one
 *   the sandbox writes "test" (seen on staging, 23 Dec 2026). `statement_ref` must be unique per deposit, so it is not sent (both payments carry the plan's one reference).
 * - GET  /api/v1/deposits/{id}: read back, to prove which reference the sandbox kept (status and reference only are logged).
 *
 * The credentials come from the file AIRWALLEX_SANDBOX_ENV_FILE names (`AIRWALLEX_SANDBOX_CLIENT_ID`, `AIRWALLEX_SANDBOX_API_KEY`). They are read inside this process, never printed,
 * never logged and never part of an error message.
 */
import fs from "node:fs";
import os from "node:os";
import { AIRWALLEX_DEMO_BASE, airwallexRefusal } from "./guards.mjs";

export const SANDBOX_KEYS = ["AIRWALLEX_SANDBOX_CLIENT_ID", "AIRWALLEX_SANDBOX_API_KEY"];
/** Optional in the file: the EUR global account's id (not a secret). A key scoped to Deposits and Simulations cannot list the global accounts, so the id comes from the file. */
export const GLOBAL_ACCOUNT_KEY = "AIRWALLEX_SANDBOX_EUR_GLOBAL_ACCOUNT_ID";

/** KEY=value lines of an env file (an optional `export`, optional quotes). Answers an object; never logs. */
export function parseEnv(text) {
  return Object.fromEntries(String(text).split("\n").map(line => line.replace(/^export\s+/, "").match(/^([A-Z0-9_]+)=(.*)$/)).filter(Boolean).map(([, key, value]) => [key, value.trim().replace(/^(['"])(.*)\1$/, "$2")]));
}

/** The Sandbox credentials from the file named by `file` (default: AIRWALLEX_SANDBOX_ENV_FILE). Throws a message that names the file and the missing key, never a value. */
export function readSandboxCredentials(file = process.env.AIRWALLEX_SANDBOX_ENV_FILE) {
  if (!file) throw new Error("AIRWALLEX_SANDBOX_ENV_FILE is required: the env file with the Airwallex Sandbox Client ID and API key (step 0 of issue #682).");
  const path = file.replace(/^~/, os.homedir());
  if (!fs.existsSync(path)) throw new Error(`${path} does not exist: run step 0 of issue #682 (create the Airwallex Sandbox API key) first.`);
  if (fs.statSync(path).mode & 0o077) throw new Error(`${path} can be read by other users: chmod 600 it first.`);
  const env = parseEnv(fs.readFileSync(path, "utf8"));
  for (const key of SANDBOX_KEYS) if (!env[key]) throw new Error(`${path} has no ${key}.`);
  return { clientId: env.AIRWALLEX_SANDBOX_CLIENT_ID, apiKey: env.AIRWALLEX_SANDBOX_API_KEY, ...(env[GLOBAL_ACCOUNT_KEY] ? { globalAccountId: env[GLOBAL_ACCOUNT_KEY] } : {}) };
}

/** Minor units as the number Airwallex takes in major units (160000 -> 1600). */
export const majorOf = minor => Math.round(minor) / 100;

/** The IBAN or account number as comparable text: no spaces, upper case. */
export const compact = text => String(text ?? "").replace(/\s+/g, "").toUpperCase();

export function airwallexSandbox({ clientId, apiKey, base = AIRWALLEX_DEMO_BASE, fetchImpl = fetch }) {
  const refused = airwallexRefusal(base);
  if (refused) throw new Error(`Airwallex: ${refused}`);
  let token = null;
  const fail = (what, response) => new Error(`Airwallex ${what} answered ${response.status}`);
  async function login() {
    const response = await fetchImpl(`${base}/api/v1/authentication/login`, { method: "POST", headers: { "x-client-id": clientId, "x-api-key": apiKey, "content-type": "application/json" } });
    if (!response.ok) throw fail("login", response);
    token = (await response.json()).token;
    if (!token) throw new Error("Airwallex login answered no token");
    return response.status;
  }
  async function call(path, init = {}, retried = false) {
    if (!token) await login();
    const response = await fetchImpl(`${base}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...(init.headers ?? {}) } });
    if (response.status === 401 && !retried) { token = null; return call(path, init, true); }
    return response;
  }
  return {
    base,
    login,
    /** The EUR global accounts: [{ id, status, number }] (number: the IBAN when the account has one, else the account number). */
    async eurGlobalAccounts() {
      const response = await call("/api/v1/global_accounts?page_size=100");
      if (!response.ok) throw fail("global accounts", response);
      const body = await response.json();
      return (body.items ?? []).filter(item => String(item.currency ?? item.supported_currencies ?? "").includes("EUR") || item.country_code === "DE" || item.iban).map(item => ({
        id: item.id, status: item.status, number: compact(item.iban ?? item.account_number ?? item.account?.iban ?? ""),
      }));
    },
    /** Simulates a deposit that settles on its own: the money is "sent" to the EUR global account with the plan's payment reference. Answers { id, status }. */
    async simulateDeposit({ globalAccountId, amountMinor, reference, payerName }) {
      const body = { global_account_id: globalAccountId, amount: majorOf(amountMinor), payer_name: payerName, reference, status: "SETTLED" };
      const response = await call("/api/v1/simulation/deposit/create", { method: "POST", body: JSON.stringify(body) });
      if (!response.ok) throw fail("deposit simulation", response);
      const made = await response.json();
      return { id: made.id ?? made.deposit_id ?? null, status: String(made.status ?? "").toUpperCase() };
    },
    /** What the sandbox kept of a deposit: its status, currency, amount and whether the reference is on it. */
    async readDeposit(id) {
      const response = await call(`/api/v1/deposits/${encodeURIComponent(id)}`);
      if (!response.ok) return { readable: false, status: response.status };
      const d = await response.json();
      return { readable: true, status: String(d.status ?? "").toUpperCase(), currency: d.currency ?? null, amount: d.amount ?? null, reference: String(d.reference ?? d.statement_reference ?? "") + " " + String(d.description ?? "") };
    },
  };
}
