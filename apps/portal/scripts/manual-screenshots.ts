/**
 * The screenshots of the User Manual (plan 0101): Playwright against the local dev server and the local D1 with made-up data only, plus previews of the onboarding emails
 * rendered from the template functions. It writes `public/manual/<manual>/<name>.webp` (1280 by 800, quality 80, needs `cwebp` from Homebrew `webp`).
 *
 *   # 1. Start the GHL read stub and the dev server with GHL on the stub and GHL writes off (two terminals):
 *   pnpm --filter @fxp/portal video:stub
 *   GHL_API_BASE=http://127.0.0.1:4976 GHL_READ_ONLY=1 RESEND_API_KEY=disabled-local pnpm --filter @fxp/portal dev
 *   # 2. Seed the made-up accounts and registrations in the local D1, then capture:
 *   GHL_API_BASE=http://127.0.0.1:4976 VERIFY_PASSWORD=... pnpm --filter @fxp/portal manual:screenshots --seed
 *   # Only one manual: add --manual cv-review (or user-management, onboarding).
 *
 * The CV Review manual (plan 0102) needs the stub started with `video:stub --manual-cv`: the seed makes one made-up player per CV status (`scripts/manual-cv-data.ts`),
 * puts a generated one-page sample PDF in the local R2 (`wrangler r2 object put --local`) and signs in as some of these players in a second browser context.
 *
 * Use a local D1 that holds only made-up data (move `.wrangler/state` aside and run `db:migrate:local` first): the Users and Approvals pages show every row.
 * Safety:
 * - Only a localhost base URL is accepted (never staging or production). The seed is `wrangler d1 execute --local` only.
 * - It stops unless GHL_API_BASE is a loopback URL (the read stub), the same value the dev server must run with.
 * - The browser aborts every request that is not a GET, except the sign-in. So no click can save data, send an email or write to GHL.
 * - Both browser contexts (admin and player) use the same block. The R2 upload is `--local` only.
 * - Emails are never sent: the script calls the template functions with made-up input and opens the HTML from a temporary file.
 * - The default password field and anything marked `data-manual-blur` is replaced and blurred before each capture.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium, type BrowserContext, type Page } from "@playwright/test";
import { approvalMail } from "../src/lib/approval-notice";
import { emptyCvAnswers } from "../src/lib/cv-answers";
import { cvFailedMail, cvReadyMail } from "../src/lib/cv-mail";
import { DEFAULT_STAFF_HUB_KEYS } from "../src/lib/hubs";
import { withDefaults } from "../src/lib/onboarding";
import { paymentLinkMail } from "../src/lib/payment-link";
import { playerInviteMail } from "../src/lib/player-invite-mail";
import { staffAuthMail } from "../src/lib/staff-auth-mail";
import { setPasswordSql } from "../src/server/credentials";
import { hashPassword } from "../src/server/password";
import { MANUAL_CV_PATHS, MANUAL_CV_PLAYERS, manualCvPlayer, samplePdf } from "./manual-cv-data";

const { values } = parseArgs({ options: { base: { type: "string", default: "http://localhost:3000" }, seed: { type: "boolean", default: false }, manual: { type: "string", default: "" } } });
const want = (manual: string) => !values.manual || values.manual === manual;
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
  execFileSync(resolve("node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--command", sql + "\n" + cvSeed(hash)], { stdio: ["ignore", "ignore", "inherit"] });
  console.log("Seeded made-up accounts, registrations and CVs (@example.test) in the local D1.");
}

/** Plan 0102: one made-up player per CV status, each linked to a stub contact by an approved registration, with the CV row, its history and (when the status has one) a sample PDF in the local R2. */
function cvSeed(hash: string) {
  const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const sql: string[] = [];
  MANUAL_CV_PLAYERS.forEach((player, index) => {
    sql.push(`INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password,createdAt,updatedAt) VALUES (${quote(player.accountId)},${quote(`${player.firstName} ${player.lastName}`)},${quote(player.email)},'player','active',1,0,0,${quote(at)},${quote(at)}) ON CONFLICT(id) DO UPDATE SET status='active';`, setPasswordSql(player.accountId, hash));
    const answers = JSON.stringify(withDefaults({ firstName: player.firstName, lastName: player.lastName, program: "VSL", respondentRole: "player", playerEmail: player.email, consent: true }));
    sql.push(`INSERT OR REPLACE INTO onboarding_submissions(id,created_at,submitted_at,updated_at,player_email,ghl_contact_id,answers_json,files_json,status,player_account_id) VALUES (${quote(`s-${player.accountId}`)},${quote(at)},${quote(at)},${quote(at)},${quote(player.email)},${quote(player.contactId)},${quote(answers)},'[]','approved',${quote(player.accountId)});`);
    sql.push(`DELETE FROM player_cv_events WHERE contact_id = ${quote(player.contactId)};`, `DELETE FROM player_cvs WHERE contact_id = ${quote(player.contactId)};`, `DELETE FROM player_cv_answers WHERE contact_id = ${quote(player.contactId)};`);
    if (player.status === "not_started") return;
    // Issue #695: a CV in For Review, For Revision or Approved was sent from the portal form, so it has submitted answers and the key of the public photo copy. CV Review then shows the CV Generator link
    // (Copy, Open). The key points at no object in the local R2; the page only builds the link from it.
    if (PORTAL_FORM_STATUSES.includes(player.status)) {
      const filled = JSON.stringify({ ...emptyCvAnswers(), name: `${player.firstName} ${player.lastName}`, position: "CM", aboutMe: "Made-up sample answers for the portal manual. Central midfielder who links defence and attack and wins the ball back high up the pitch.",
        personal: { dob: "2006-01-01", pob: "Sample City", passport: "Exampleland", currentClub: "Example FC", height: "178 cm", weight: "70 kg", foot: "Right" }, contact: { phone: "+1 201 555 0100", email: player.email },
        clubs: [{ name: "Example FC", country: "Exampleland", years: "2024 to now" }], languages: [{ name: "English", level: "Native" }], photoFileId: `${"0".repeat(31)}1.jpg` });
      sql.push(`INSERT INTO player_cv_answers(contact_id,answers,revision,submitted_answers,submitted_revision,submission_id,portal_flow,submitted_at,public_photo_key,updated_at) VALUES (${quote(player.contactId)},${quote(filled)},1,${quote(filled)},1,${quote(`manual-cv-submission-${player.slug}`)},1,${quote(ago(300))},${quote(`cv-photos/00000000-0000-4000-8000-${String(index).padStart(12, "0")}.jpg`)},${quote(ago(300))});`);
    }
    const path = MANUAL_CV_PATHS[player.status];
    // Each player's last change is a few minutes apart, so the queue order is stable; the moves of one player are 30 minutes apart.
    const end = 5 + index * 7, times = path.map((_, step) => ago(end + (path.length - 1 - step) * 30));
    let key: string | null = null, fileName: string | null = null;
    path.forEach((move, step) => {
      const actor = move.actor === "admin" ? "manual-admin" : player.accountId;
      sql.push(`INSERT INTO player_cv_events(contact_id,actor_account_id,from_status,to_status,note,created_at) VALUES (${quote(player.contactId)},${quote(actor)},${quote(move.from)},${quote(move.to)},${move.note ? quote(move.note) : "NULL"},${quote(times[step]!)});`);
      if (move.file) { key = `cv/${player.contactId}/${String(step).padStart(32, "0")}.pdf`; fileName = move.actor === "admin" ? `${player.firstName}-${player.lastName}-CV.pdf` : "my-cv.pdf"; }
    });
    if (key) cvFiles.push({ key, name: `${player.firstName} ${player.lastName}` });
    const source = path[0]!.to === "own_check" ? "own" : "generated", approvedAt = player.status === "approved" ? quote(times.at(-1)!) : "NULL";
    sql.push(`INSERT INTO player_cvs(contact_id,player_account_id,player_name,source,status,file_key,file_name,review_url,approved_at,created_at,updated_at) VALUES (${quote(player.contactId)},${quote(player.accountId)},${quote(`${player.firstName} ${player.lastName}`)},${quote(source)},${quote(player.status)},${key ? quote(key) : "NULL"},${fileName ? quote(fileName) : "NULL"},NULL,${approvedAt},${quote(times[0]!)},${quote(times.at(-1)!)});`);
  });
  return sql.join("\n");
}
const cvFiles: { key: string; name: string }[] = [];
/** The CV statuses whose seeded player sent the portal form (they get answers and a public photo key). */
const PORTAL_FORM_STATUSES: readonly string[] = ["for_review", "revision_requested", "approved"];

/** The sample PDFs, in the local R2 only (`--local`). */
function putCvFiles() {
  for (const file of cvFiles) {
    const path = join(temp, "sample-cv.pdf");
    writeFileSync(path, samplePdf(file.name));
    execFileSync(resolve("node_modules/.bin/wrangler"), ["r2", "object", "put", `portal-files/${file.key}`, "--local", "--file", path, "--content-type", "application/pdf"], { stdio: ["ignore", "ignore", "inherit"] });
  }
  if (cvFiles.length) console.log(`Put ${cvFiles.length} made-up sample PDFs in the local R2.`);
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
    "cv-review/email-cv-failed": cvFailedMail({ to: manualCvPlayer("own_failed").email, firstName: manualCvPlayer("own_failed").firstName, baseUrl: BASE }).html,
    "cv-review/email-cv-ready": cvReadyMail({ to: manualCvPlayer("ready_for_player").email, firstName: manualCvPlayer("ready_for_player").firstName, baseUrl: BASE }).html,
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

/** A browser context where no write leaves the browser: only GET (and the sign-in) is allowed. Requests to other hosts than the dev server are aborted too. */
async function guarded(): Promise<BrowserContext> {
  const context = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, colorScheme: "light" });
  await context.route("**/*", route => {
    const request = route.request(), url = new URL(request.url());
    if (url.protocol === "file:") return route.continue();
    if (!loopback(url.toString())) return route.abort();
    if (request.method() === "GET" || (request.method() === "POST" && url.pathname === "/api/auth/sign-in/email")) return route.continue();
    console.log(`Blocked ${request.method()} ${url.pathname}`);
    return route.abort();
  });
  return context;
}
async function signIn(context: BrowserContext, email: string) {
  const page = await context.newPage();
  await go(page, "/login");
  await page.locator('input[name="email"]').fill(email);
  await page.locator('input[name="password"]').fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(url => !url.pathname.startsWith("/login"), { timeout: 30_000 });
  await settle(page);
  return page;
}

if (values.seed) { await seed(); putCvFiles(); }
// The full Chromium in new headless mode (channel "chromium"), not the headless shell: only it shows a PDF in the PDF viewer.
const browser = await chromium.launch({ channel: "chromium" });
try {
  const context = await guarded();
  const page = await signIn(context, ADMIN);

  if (want("user-management")) {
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
  }

  if (want("onboarding")) {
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
  }

  if (want("cv-review")) {
    // Manual 3: CV Review (plan 0102). The admin side first.
    await go(page, "/cv-review");
    await page.getByRole("tab", { name: /^All/ }).click(); await settle(page);
    await capture(page, "cv-review/admin-queue");
    for (const [status, name] of [["own_check", "admin-own-check"], ["for_review", "admin-for-review"], ["revision_requested", "admin-revision"], ["approved", "admin-approved"]] as const) {
      await go(page, `/cv-review/${manualCvPlayer(status).contactId}`);
      // Issue #695: in For Revision the note of the player is at the top of the Generate & Upload CV card, so the page needs no scroll.
      await capture(page, `cv-review/${name}`);
    }
    // The player side: a separate context for each made-up player, with the same block.
    for (const [status, name] of [["not_started", "player-add"], ["own_failed", "player-own-failed"], ["ready_for_player", "player-ready"], ["approved", "player-approved"]] as const) {
      const playerContext = await guarded();
      const playerPage = await signIn(playerContext, manualCvPlayer(status).email);
      await go(playerPage, "/player?tab=cv");
      await capture(playerPage, `cv-review/${name}`);
      if (status === "ready_for_player") {
        // The PDF route answers with a strict CSP, under which the headless viewer stays blank. So the script reads the same PDF with a GET in this player's
        // session and opens it in the browser PDF viewer from a local file with the stored file name.
        const pdf = await playerContext.request.get(new URL("/api/player/cv/file", BASE).toString());
        if (!pdf.ok() || pdf.headers()["content-type"] !== "application/pdf") throw new Error(`The sample PDF did not open (${pdf.status()}).`);
        const file = join(temp, `${manualCvPlayer(status).firstName}-${manualCvPlayer(status).lastName}-CV.pdf`);
        writeFileSync(file, await pdf.body());
        // An offline context with no route: the viewer's own resources must not hit the route block, and the local file needs no network.
        const viewer = await browser.newContext({ viewport: SIZE, deviceScaleFactor: 1, offline: true });
        const viewerPage = await viewer.newPage();
        await viewerPage.goto(`file://${file}`).catch(() => undefined);
        await viewerPage.waitForTimeout(2500);
        await capture(viewerPage, "cv-review/player-pdf");
        await viewer.close();
      }
      await playerContext.close();
    }
  }

  // The emails, from local HTML files.
  for (const [name, html] of Object.entries(emails()).filter(([name]) => want(name.split("/")[0]!))) {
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
