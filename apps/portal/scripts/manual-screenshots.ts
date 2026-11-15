/**
 * The screenshots of the User Manual (plan 0101): Playwright against the local dev server and the local D1 with made-up data only, plus previews of the onboarding emails
 * rendered from the template functions. It writes `public/manual/<manual>/<name>.webp` (1280 by 800, quality 80, needs `cwebp` from Homebrew `webp`).
 *
 *   # 1. Start the GHL read stub and the dev server with GHL on the stub and GHL writes off (two terminals):
 *   pnpm --filter @fxp/portal video:stub
 *   GHL_API_BASE=http://127.0.0.1:4976 GHL_READ_ONLY=1 RESEND_API_KEY=disabled-local pnpm --filter @fxp/portal dev
 *   # 2. Seed the made-up accounts and registrations in the local D1, then capture:
 *   GHL_API_BASE=http://127.0.0.1:4976 VERIFY_PASSWORD=... pnpm --filter @fxp/portal manual:screenshots --seed
 *
 * Use a local D1 that holds only made-up data (move `.wrangler/state` aside and run `db:migrate:local` first): the Users and Approvals pages show every row.
 * Safety:
 * - Only a localhost base URL is accepted (never staging or production). The seed is `wrangler d1 execute --local` only.
 * - It stops unless GHL_API_BASE is a loopback URL (the read stub), the same value the dev server must run with.
 * - The browser aborts every request that is not a GET, except the sign-in. So no click can save data, send an email or write to GHL.
 * - Emails are never sent: the script calls the template functions with made-up input and opens the HTML from a temporary file.
 * - The default password field and anything marked `data-manual-blur` is replaced and blurred before each capture.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium, type Page } from "@playwright/test";
import { approvalMail } from "../src/lib/approval-notice";
import { DEFAULT_STAFF_HUB_KEYS } from "../src/lib/hubs";
import { withDefaults } from "../src/lib/onboarding";
import { paymentLinkMail } from "../src/lib/payment-link";
import { playerInviteMail } from "../src/lib/player-invite-mail";
import { staffAuthMail } from "../src/lib/staff-auth-mail";
import { setPasswordSql } from "../src/server/credentials";
import { hashPassword } from "../src/server/password";

const { values } = parseArgs({ options: { base: { type: "string", default: "http://localhost:3000" }, seed: { type: "boolean", default: false } } });
const BASE = values.base;
const loopback = (url: string) => { try { return ["localhost", "127.0.0.1"].includes(new URL(url).hostname); } catch { return false; } };
if (!loopback(BASE)) { console.error(`Refusing ${BASE}: only localhost is allowed (never staging or production).`); process.exit(2); }
if (!loopback(process.env.GHL_API_BASE ?? "")) { console.error("Refusing: set GHL_API_BASE to the local GHL read stub (http://127.0.0.1:4976), and run the dev server with the same value and GHL_READ_ONLY=1."); process.exit(2); }
const password = process.env.VERIFY_PASSWORD ?? "";
if (password.length < 8) { console.error("Set VERIFY_PASSWORD (8 characters or more) for the made-up admin. It is not printed."); process.exit(2); }

const ADMIN = "manual-admin@example.test";
const OUT = resolve("public/manual");
const SIZE = { width: 1280, height: 800 };
const quote = (value: string) => `'${value.replaceAll("'", "''")}'`;
const at = new Date().toISOString(), later = new Date(Date.now() + 20 * 3600_000).toISOString();

/** Made-up accounts and registrations. Names are invented and every email is @example.test. */
async function seed() {
  const hash = await hashPassword(password);
  const account = (id: string, name: string, role: string, status: string, approver = 0) =>
    `INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password,is_player_approver,createdAt,updatedAt) VALUES (${quote(id)},${quote(name)},${quote(`${id}@example.test`)},${quote(role)},${quote(status)},1,0,0,${approver},${quote(at)},${quote(at)}) ON CONFLICT(id) DO UPDATE SET name=excluded.name,role=excluded.role,status=excluded.status,is_player_approver=excluded.is_player_approver;`;
  const hubs = (id: string, keys: readonly string[]) => keys.map(key => `INSERT OR IGNORE INTO user_hub_access(user_id,hub) VALUES (${quote(id)},${quote(key)});`).join("");
  const answers = (first: string, last: string, extra: Record<string, string> = {}) => JSON.stringify(withDefaults({
    firstName: first, lastName: last, program: "VSL", respondentRole: "player", playerEmail: `${first.toLowerCase()}@example.test`, phoneCountry: "us", whatsappNational: "2015550123",
    currency: "USD", totalPrice: "1000", paymentPlan: "full", amountPaid: "", consent: true, ...extra,
  }));
  const submission = (id: string, first: string, last: string, status: string, extra: Record<string, string> = {}) =>
    `INSERT OR REPLACE INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,answers_json,files_json,status,submitted_by_user_id,submitted_by_email) VALUES (${quote(id)},${quote(at)},${quote(at)},${quote(at)},${quote(`${first.toLowerCase()}@example.test`)},${quote(answers(first, last, extra))},'[]',${quote(status)},'manual-closer','manual-closer@example.test');`;
  const ledger = (submissionId: string, entry: string, type: string, ...lines: [string, string][]) => lines.map(([side, account]) =>
    `INSERT OR IGNORE INTO payments(id,entry_id,side,account,amount_minor,currency,submission_id,entry_type,paid_on,actor_user_id,created_at) VALUES (${quote(`${entry}-${side}`)},${quote(entry)},${quote(side)},${quote(account)},100000,'USD',${quote(submissionId)},${quote(type)},${type === "price" ? "NULL" : quote(at.slice(0, 10))},'manual-closer',${quote(at)});`).join("");
  const sql = [
    account("manual-admin", "Alex Admin", "admin", "active", 1), setPasswordSql("manual-admin", hash),
    account("manual-admin-two", "Robin Reyes", "admin", "active"),
    account("manual-staff", "Sam Staff", "staff", "active"), hubs("manual-staff", DEFAULT_STAFF_HUB_KEYS),
    account("manual-staff-new", "Jamie Lane", "staff", "invited"), hubs("manual-staff-new", DEFAULT_STAFF_HUB_KEYS),
    account("manual-closer", "Casey Closer", "closer", "active"), hubs("manual-closer", ["closers"]),
    account("manual-player-ana", "Ana Example", "player", "active"),
    account("manual-player-leo", "Leo Sample", "player", "invited"),
    submission("manual-sub-mateo", "Mateo", "Fake", "awaiting_payment"),
    submission("manual-sub-noah", "Noah", "Test", "pending_review", { amountPaid: "1000", paymentDate: at.slice(0, 10) }),
    `INSERT OR REPLACE INTO payment_links(id,submission_id,token_hash,created_by_user_id,created_at,expires_at,sent_at,used_at) VALUES ('manual-link-noah','manual-sub-noah',${quote("0".repeat(64))},'manual-closer',${quote(at)},${quote(later)},${quote(at)},${quote(at)});`,
    // The ledger of Noah: the price and the reported full payment (USD 1,000), so the Approve dialog shows the real figures.
    ledger("manual-sub-noah", "manual-entry-noah-price", "price", ["debit", "receivable"], ["credit", "sales"]),
    ledger("manual-sub-noah", "manual-entry-noah-paid", "payment_reported", ["debit", "unverified_receipts"], ["credit", "receivable"]),
  ].join("\n");
  execFileSync(resolve("node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--command", sql], { stdio: ["ignore", "ignore", "inherit"] });
  console.log("Seeded made-up accounts and registrations (@example.test) in the local D1.");
}

/** The emails of the flow, from the template functions with made-up input. Nothing is sent. */
function emails(): Record<string, string> {
  const token = "0123456789abcdef".repeat(4);
  const answers = withDefaults({ firstName: "Noah", lastName: "Test", program: "VSL", currency: "USD", totalPrice: "1000", amountPaid: "1000", playerEmail: "noah@example.test" });
  return {
    "onboarding/email-payment-link": paymentLinkMail({ to: "mateo@example.test", firstName: "Mateo", link: `${BASE}/pay/${token}` }).html,
    "onboarding/email-approval": approvalMail({ submissionId: "manual-sub-noah", answers, closer: "Casey Closer", resubmitted: false, baseUrl: BASE }).html,
    "onboarding/email-player-invite": playerInviteMail({ to: "noah@example.test", firstName: "Noah", link: `${BASE}/accept-invite?token=${token}`, welcomePdfUrl: `${BASE}/api/welcome-pdf/sample.pdf`, contact: "help@example.test" }).html,
    "user-management/email-staff-invite": staffAuthMail({ kind: "invite", link: `${BASE}/accept-invite?token=${token}` }).html,
  };
}

const temp = mkdtempSync(join(tmpdir(), "fxp-manual-"));

async function capture(page: Page, name: string) {
  await page.evaluate(() => {
    for (const field of document.querySelectorAll<HTMLInputElement>("input")) {
      const label = field.id ? document.querySelector(`label[for="${CSS.escape(field.id)}"]`)?.textContent ?? "" : "";
      if (field.type === "password" || /password/i.test(label)) { field.value = "Example-0000"; field.setAttribute("data-manual-blur", ""); }
    }
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("[data-manual-blur]{filter:blur(6px)!important} nextjs-portal{display:none!important}");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
  });
  await page.waitForTimeout(400);
  const png = join(temp, `${name.replaceAll("/", "-")}.png`), webp = join(OUT, `${name}.webp`);
  mkdirSync(resolve(OUT, name.split("/")[0]!), { recursive: true });
  await page.screenshot({ path: png });
  execFileSync("cwebp", ["-quiet", "-q", "80", "-resize", String(SIZE.width), "0", png, "-o", webp]);
  console.log(`public/manual/${name}.webp`);
}

const settle = async (page: Page) => { await page.waitForLoadState("networkidle").catch(() => undefined); await page.waitForTimeout(600); };
const go = async (page: Page, path: string) => { await page.goto(new URL(path, BASE).toString()); await settle(page); };
const menu = async (page: Page, name: string, item: string) => { await page.getByRole("button", { name: `Actions for ${name}` }).click(); await page.getByRole("menuitem", { name: item }).click(); await settle(page); };
const closeModal = async (page: Page) => { await page.keyboard.press("Escape"); await page.waitForTimeout(300); };

if (values.seed) await seed();
const browser = await chromium.launch();
try {
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, colorScheme: "light" });
  // No write leaves the browser: only GET (and the sign-in) is allowed. Requests to other hosts than the dev server and the logo are aborted too.
  await context.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (url.protocol === "file:") return route.continue();
    if (!loopback(url.toString())) return route.abort();
    if (request.method() === "GET" || (request.method() === "POST" && url.pathname === "/api/auth/sign-in/email")) return route.continue();
    console.log(`Blocked ${request.method()} ${url.pathname}`);
    return route.abort();
  });
  const page = await context.newPage();
  await go(page, "/login");
  await page.locator('input[name="email"]').fill(ADMIN);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  await settle(page);

  // Manual 1: user management.
  await go(page, "/users");
  await capture(page, "user-management/users-list");
  await page.getByRole("button", { name: "Invite user" }).click(); await settle(page);
  await page.getByLabel("Display name").fill("Taylor Example").catch(() => undefined);
  await page.getByLabel("Account login email").fill("taylor@example.test").catch(() => undefined);
  await page.getByRole("radio", { name: "Admin" }).or(page.getByRole("button", { name: "Admin", exact: true })).first().click().catch(() => undefined); await settle(page);
  await capture(page, "user-management/invite-user");
  await page.getByRole("radio", { name: "Staff" }).or(page.getByRole("button", { name: "Staff", exact: true })).first().click().catch(() => undefined); await settle(page);
  await capture(page, "user-management/invite-staff");
  await closeModal(page);
  await menu(page, "Sam Staff", "Edit");
  await capture(page, "user-management/edit-user"); await closeModal(page);
  await menu(page, "Sam Staff", "Disable");
  await capture(page, "user-management/disable-user"); await closeModal(page);
  await menu(page, "Leo Sample", "Resend invite");
  await capture(page, "user-management/resend-invite"); await closeModal(page);
  await go(page, "/users/manual-staff-new");
  await capture(page, "user-management/account-page");
  await go(page, "/approvals");
  await capture(page, "user-management/approvals-list");

  // Manual 2: onboarding.
  await go(page, "/onboarding");
  await page.getByLabel("First name").fill("Mateo").catch(() => undefined);
  await page.getByLabel("Last name").fill("Fake").catch(() => undefined);
  await capture(page, "onboarding/onboarding-form");
  await go(page, "/approvals");
  await page.getByRole("tab", { name: /^Awaiting payment/ }).click(); await settle(page);
  await capture(page, "onboarding/approvals-list");
  await go(page, "/approvals/manual-sub-mateo");
  await page.getByRole("button", { name: /Send payment link/ }).click(); await settle(page);
  await capture(page, "onboarding/payment-link-dialog"); await closeModal(page);
  await go(page, "/approvals/manual-sub-noah");
  await capture(page, "onboarding/approval-detail");
  await page.getByRole("button", { name: "Approve", exact: true }).click(); await settle(page);
  await capture(page, "onboarding/approve-modal"); await closeModal(page);
  await go(page, "/users");
  await page.getByRole("searchbox").first().fill("Leo").catch(() => undefined); await settle(page);
  await capture(page, "onboarding/users-invited-player");

  // The emails, from local HTML files.
  for (const [name, html] of Object.entries(emails())) {
    const file = join(temp, `${name.replaceAll("/", "-")}.html`);
    writeFileSync(file, html);
    await page.goto(`file://${file}`); await settle(page);
    await capture(page, name);
  }
  console.log("Done. No email was sent and no write left the browser.");
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
