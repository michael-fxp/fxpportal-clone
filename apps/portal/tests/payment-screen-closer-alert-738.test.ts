import assert from "node:assert/strict";
import test from "node:test";
import { PAYMENT_SCREEN_ALERT_DELAY_MS, runPaymentJobs } from "../src/server/payment-flow-jobs";
import { paymentScreen, uploadProof } from "../src/server/payment-flow";
import type { FlowDeps } from "../src/server/payment-flow";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import type { SeedState } from "../src/server/payment-flow-seed";
import { flagBody, flagTitle, staffFlagMail } from "../src/lib/payment-flow-mail";
import { TERMS_VERSION, wordingProblems } from "../src/lib/payment-plan";
import type { Mail } from "../src/lib/approval-notice";
import { openPortalDb } from "./portal-db";
import { receiptFile } from "./onboarding-fixtures";

const ORIGIN = "https://portal.test";
const LAUNCH = Date.parse("2026-11-18T10:00:00.000Z");
const MIN = 60_000;
const DAY = 24 * 3_600_000;
const sub = seedSubmissionId;
const run = (database: D1Database, sql: string) => database.batch(sql.split(";\n").map(s => s.trim()).filter(Boolean).map(s => database.prepare(s)));
const quietly = async <T>(work: () => Promise<T>) => {
  const log = console.log, error = console.error;
  console.log = () => undefined;
  console.error = () => undefined;
  try { return await work(); } finally { console.log = log; console.error = error; }
};

async function proofRequest() {
  const file = receiptFile(), form = new FormData();
  form.set("proof", file, file.name);
  form.set("terms", TERMS_VERSION);
  const encoded = new Response(form), body = new Uint8Array(await encoded.arrayBuffer());
  return new Request(`${ORIGIN}/api/player/payment/proof`, {
    method: "POST",
    body,
    headers: { "content-type": encoded.headers.get("content-type")!, "content-length": String(body.byteLength), origin: ORIGIN, host: "portal.test" },
  });
}

async function setup(states: readonly SeedState[], opts: { closerId?: string | null; closerStatus?: "active" | "disabled" } = {}) {
  const opened = await openPortalDb(), { database } = opened, sent: Mail[] = [];
  let clock = LAUNCH;
  await database.batch([
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified,is_funds_reviewer) VALUES ('admin-1','Admin Reviewer','admin@example.test','admin','active',1,1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-1','Cleo Closer','cleo@example.test','closer',?,1)").bind(opts.closerStatus ?? "active"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('closer-2','Other Closer','other@example.test','closer','active',1)"),
    database.prepare("INSERT INTO account(id,name,email,role,status,emailVerified) VALUES ('parent-1','Pat Guardian','parent@example.test','parent','active',1)"),
  ]);
  await run(database, seedSettingsSql(new Date(LAUNCH - DAY).toISOString()));
  for (const state of states) {
    await run(database, seedPlayerSql(state, { passwordHash: "hash", now: new Date(LAUNCH).toISOString(), offerExpiresOn: "2026-11-28", closerEmail: "cleo@example.test" }));
    // Keep invite recent so 1d/3d/expiry reminders do not fire during these focused tests.
    await database.prepare("UPDATE payment_plans SET invite_sent_at = ?, activated_at = ?, fx_fixed_at = NULL WHERE submission_id = ?").bind(new Date(LAUNCH).toISOString(), new Date(LAUNCH).toISOString(), sub(state)).run();
    if (opts.closerId !== undefined) {
      await database.prepare("UPDATE onboarding_submissions SET submitted_by_user_id = ? WHERE id = ?").bind(opts.closerId, sub(state)).run();
    }
  }
  const flow: FlowDeps = {
    database,
    files: opened.files,
    mailer: async mail => { sent.push(mail); },
    environment: "production",
    testRecipients: [],
    baseUrl: ORIGIN,
    zone: "UTC",
    now: () => clock,
  };
  const jobs = () => quietly(() => runPaymentJobs(flow));
  const setClock = (ms: number) => { clock = ms; };
  const notices = (kind = "payment_flag_payment_screen_unpaid") => database.prepare("SELECT account_id, kind, title, body, href FROM notifications WHERE kind = ? ORDER BY rowid").bind(kind).all<{ account_id: string; kind: string; title: string; body: string; href: string }>().then(r => r.results);
  const flags = (id: string) => database.prepare("SELECT detail_json FROM plan_events WHERE submission_id = ? AND kind = 'flag_raised' ORDER BY rowid").bind(id).all<{ detail_json: string }>().then(r => r.results.map(x => JSON.parse(x.detail_json) as Record<string, unknown>));
  const claimed = (id: string) => database.prepare("SELECT key, sent_at FROM scheduled_sends WHERE key = ?").bind(`flag:payment_screen:${id}`).first<{ key: string; sent_at: string }>();
  return { ...opened, sent, flow, jobs, setClock, notices, flags, claimed };
}

test("AC1 & AC3: player opens payment screen -> silent before 15m (unclaimed), then alerts active submitting closer once at >= 15m", async () => {
  const ctx = await setup(["awaiting_payment"]);
  try {
    // First cron run initializes launchedAt cutoff at LAUNCH.
    assert.equal((await ctx.jobs()).paymentScreenFlags, 0);

    // Player opens the payment screen at LAUNCH + 5m.
    ctx.setClock(LAUNCH + 5 * MIN);
    const screen = await paymentScreen(ctx.flow, { id: "seed-pay-awaiting_payment", role: "player", status: "active" });
    assert.ok(screen);

    // AC3: 14m59s later (< 15m) -> no alert, scheduled_sends key NOT claimed.
    ctx.setClock(LAUNCH + 5 * MIN + PAYMENT_SCREEN_ALERT_DELAY_MS - 1_000);
    assert.equal((await ctx.jobs()).paymentScreenFlags, 0);
    assert.equal((await ctx.notices()).length, 0);
    assert.equal(ctx.sent.length, 0);
    assert.equal(await ctx.claimed(sub("awaiting_payment")), null, "key must not be claimed before 15m");

    // AC1: exactly 15m later -> 1 bell notice + 1 email to submitting closer, /approvals/<id>, flag_raised logged.
    ctx.setClock(LAUNCH + 5 * MIN + PAYMENT_SCREEN_ALERT_DELAY_MS);
    const counts = await ctx.jobs();
    assert.equal(counts.paymentScreenFlags, 1);

    const rows = await ctx.notices();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.account_id, "closer-1");
    assert.equal(rows[0]!.href, `/approvals/${sub("awaiting_payment")}`);
    assert.equal(rows[0]!.title, "Pay awaiting payment opened the payment screen and hasn't paid yet");
    assert.match(rows[0]!.body, /Pay awaiting payment opened the payment screen/);

    const closerMails = ctx.sent.filter(m => m.to === "cleo@example.test");
    assert.equal(closerMails.length, 1);
    assert.equal(closerMails[0]!.subject, "Pay awaiting payment opened the payment screen and hasn't paid yet");
    assert.ok(closerMails[0]!.text.includes(`${ORIGIN}/approvals/${sub("awaiting_payment")}`));
    assert.equal(ctx.sent.filter(m => m.to !== "cleo@example.test").length, 0, "no email to admin or other closer");

    const raised = await ctx.flags(sub("awaiting_payment"));
    assert.equal(raised.length, 1);
    assert.equal(raised[0]!.kind, "payment_screen_unpaid");
    assert.equal(raised[0]!.audience, "closer");
    assert.equal(raised[0]!.recipients, 1);
    assert.equal(raised[0]!.viewer, "player");
    assert.ok(await ctx.claimed(sub("awaiting_payment")));
  } finally { await ctx.proxy.dispose(); }
});

test("AC2: linked parent/guardian opening payment screen uses parent/guardian wording in bell notice and email", async () => {
  const ctx = await setup(["awaiting_payment"]);
  try {
    await ctx.database.prepare("INSERT INTO parent_links(parent_account_id, player_account_id) VALUES ('parent-1', 'seed-pay-awaiting_payment')").run();
    await ctx.database.prepare("UPDATE payment_plans SET parent_account_id = 'parent-1' WHERE submission_id = ?").bind(sub("awaiting_payment")).run();

    // Initialize launch cutoff.
    await ctx.jobs();

    // Guardian opens the payment screen for the player (acting as guardian via actorId).
    ctx.setClock(LAUNCH + 2 * MIN);
    const screen = await paymentScreen(ctx.flow, { id: "seed-pay-awaiting_payment", actorId: "parent-1", role: "player", status: "active" });
    assert.ok(screen);

    ctx.setClock(LAUNCH + 2 * MIN + PAYMENT_SCREEN_ALERT_DELAY_MS);
    const counts = await ctx.jobs();
    assert.equal(counts.paymentScreenFlags, 1);

    const rows = await ctx.notices();
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.account_id, "closer-1");
    assert.equal(rows[0]!.title, "Parent/guardian opened the payment screen for Pay awaiting payment and hasn't paid yet");
    assert.match(rows[0]!.body, /parent\/guardian opened the payment screen for Pay awaiting payment/i);

    assert.equal(ctx.sent.length, 1);
    assert.equal(ctx.sent[0]!.to, "cleo@example.test");
    assert.equal(ctx.sent[0]!.subject, rows[0]!.title);
    assert.match(ctx.sent[0]!.text, /parent\/guardian opened the payment screen for Pay awaiting payment/i);

    const raised = await ctx.flags(sub("awaiting_payment"));
    assert.equal(raised.length, 1);
    assert.equal(raised[0]!.viewer, "guardian");
  } finally { await ctx.proxy.dispose(); }
});

test("AC4: proof uploaded, unrejected plan_payments row, funds received, card_requested, card_link_sent, and expired offer suppress alert", async () => {
  const states: SeedState[] = ["awaiting_payment", "awaiting_payment_split", "proof_uploaded", "card_requested", "card_link_sent", "funds_received", "expired"];
  const ctx = await setup(states);
  try {
    // Initialize launch cutoff at LAUNCH.
    await ctx.jobs();

    const shownAt = new Date(LAUNCH + MIN).toISOString();
    // Seed payment_screen_shown after launch for every state.
    for (const state of states) {
      await ctx.database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES (?,?,?,'payment_screen_shown',?,?)")
        .bind(`ev-shown-${state}`, sub(state), shownAt, `seed-pay-${state}`, '{"fxCurrency":"EUR","locked":true}').run();
    }
    // awaiting_payment: unrejected plan_payments row even while status is still awaiting_payment.
    await ctx.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, created_at) VALUES ('unrej-1', ?, 1, ?, ?)")
      .bind(sub("awaiting_payment"), shownAt, shownAt).run();
    // awaiting_payment_split: funds_received_at set while status is still awaiting_payment.
    await ctx.database.prepare("UPDATE payment_plans SET funds_received_at = ?, welcome_sent_at = ? WHERE submission_id = ?")
      .bind(shownAt, shownAt, sub("awaiting_payment_split")).run();

    ctx.setClock(LAUNCH + MIN + PAYMENT_SCREEN_ALERT_DELAY_MS + MIN);
    const counts = await ctx.jobs();
    assert.equal(counts.paymentScreenFlags, 0);
    assert.equal((await ctx.notices()).length, 0);
    for (const state of states) {
      assert.equal(await ctx.claimed(sub(state)), null, `${state} must not claim payment_screen key`);
    }
  } finally { await ctx.proxy.dispose(); }
});

test("AC4 race: proof uploaded between SELECT and scheduled_sends claim prevents alert", async () => {
  const ctx = await setup(["awaiting_payment"]);
  try {
    await ctx.jobs();
    ctx.setClock(LAUNCH + MIN);
    await paymentScreen(ctx.flow, { id: "seed-pay-awaiting_payment", role: "player", status: "active" });
    ctx.setClock(LAUNCH + MIN + PAYMENT_SCREEN_ALERT_DELAY_MS + MIN);

    let raced = false;
    const baseDb = ctx.database;
    const racingDb = new Proxy(baseDb, {
      get(target, prop, receiver) {
        if (prop !== "prepare") return Reflect.get(target, prop, receiver);
        return (query: string) => {
          const stmt = target.prepare(query);
          if (!query.includes("INSERT INTO scheduled_sends")) return stmt;
          return new Proxy(stmt, {
            get(sTarget, sProp, sReceiver) {
              if (sProp !== "bind") return Reflect.get(sTarget, sProp, sReceiver);
              return (...binds: unknown[]) => {
                const bound = sTarget.bind(...binds);
                if (typeof binds[0] !== "string" || !binds[0].startsWith("flag:payment_screen:")) return bound;
                return new Proxy(bound, {
                  get(bTarget, bProp, bReceiver) {
                    if (bProp !== "run") return Reflect.get(bTarget, bProp, bReceiver);
                    return async () => {
                      if (!raced) {
                        raced = true;
                        const up = await uploadProof(await proofRequest(), ctx.flow, { id: "seed-pay-awaiting_payment", role: "player", status: "active" });
                        assert.equal(up.status, 200);
                      }
                      return bTarget.run();
                    };
                  },
                });
              };
            },
          });
        };
      },
    });

    const counts = await quietly(() => runPaymentJobs({ ...ctx.flow, database: racingDb }));
    assert.equal(raced, true);
    assert.equal(counts.paymentScreenFlags, 0);
    assert.equal((await ctx.notices()).length, 0);
    assert.equal(await ctx.claimed(sub("awaiting_payment")), null);
  } finally { await ctx.proxy.dispose(); }
});

test("AC5: repeat and concurrent runPaymentJobs send at most one bell notice, email, and flag_raised event", async () => {
  const ctx = await setup(["awaiting_payment"]);
  try {
    await ctx.jobs();
    ctx.setClock(LAUNCH + MIN);
    await paymentScreen(ctx.flow, { id: "seed-pay-awaiting_payment", role: "player", status: "active" });

    ctx.setClock(LAUNCH + MIN + PAYMENT_SCREEN_ALERT_DELAY_MS);
    const [a, b] = await Promise.all([ctx.jobs(), ctx.jobs()]);
    assert.equal(a.paymentScreenFlags + b.paymentScreenFlags, 1, "concurrent runs send once");

    // Subsequent run sends nothing.
    ctx.setClock(LAUNCH + 60 * MIN);
    assert.equal((await ctx.jobs()).paymentScreenFlags, 0);
    assert.equal((await ctx.notices()).length, 1);
    assert.equal(ctx.sent.filter(m => m.to === "cleo@example.test").length, 1);
    assert.equal((await ctx.flags(sub("awaiting_payment"))).length, 1);
  } finally { await ctx.proxy.dispose(); }
});

test("AC6: payment_screen_shown earlier than launchedAt cutoff never back-fires", async () => {
  const ctx = await setup(["awaiting_payment"]);
  try {
    // Historical payment_screen_shown 30 minutes BEFORE launch.
    await ctx.database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES ('ev-old', ?, ?, 'payment_screen_shown', 'seed-pay-awaiting_payment', '{}')")
      .bind(sub("awaiting_payment"), new Date(LAUNCH - 30 * MIN).toISOString()).run();

    // First run sets launchedAt = LAUNCH.
    assert.equal((await ctx.jobs()).paymentScreenFlags, 0);
    // Even hours later, pre-launch event never triggers.
    ctx.setClock(LAUNCH + 120 * MIN);
    assert.equal((await ctx.jobs()).paymentScreenFlags, 0);
    assert.equal((await ctx.notices()).length, 0);
    assert.equal(ctx.sent.length, 0);
    assert.equal(await ctx.claimed(sub("awaiting_payment")), null);
  } finally { await ctx.proxy.dispose(); }
});

test("AC7: disabled or missing submitting closer sends nothing to admins or other closers and completes cleanly", async () => {
  for (const variant of [{ closerId: "closer-1", closerStatus: "disabled" as const }, { closerId: null, closerStatus: "active" as const }]) {
    const ctx = await setup(["awaiting_payment"], variant);
    try {
      await ctx.jobs();
      ctx.setClock(LAUNCH + MIN);
      await paymentScreen(ctx.flow, { id: "seed-pay-awaiting_payment", role: "player", status: "active" });
      ctx.setClock(LAUNCH + MIN + PAYMENT_SCREEN_ALERT_DELAY_MS);

      const counts = await ctx.jobs();
      assert.equal(counts.paymentScreenFlags, 1);
      assert.equal((await ctx.notices()).length, 0, "no bell notice to admins, other closers, or disabled closer");
      assert.equal(ctx.sent.length, 0, "no email sent");
      const raised = await ctx.flags(sub("awaiting_payment"));
      assert.equal(raised.length, 1);
      assert.equal(raised[0]!.recipients, 0);
      assert.equal(raised[0]!.audience, "closer");
    } finally { await ctx.proxy.dispose(); }
  }
});

test("AC4 rejected proof & Airwallex deposit: rejected proof or waiting Airwallex deposit suppresses the alert", async () => {
  const ctx = await setup(["awaiting_payment", "awaiting_payment_split"]);
  try {
    await ctx.jobs();
    const shownAt = new Date(LAUNCH + MIN).toISOString();
    // Rejected proof on awaiting_payment: proof WAS uploaded before, so never send "has not uploaded proof of payment yet".
    await ctx.database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES ('ev-rej', ?, ?, 'payment_screen_shown', 'seed-pay-awaiting_payment', '{}')")
      .bind(sub("awaiting_payment"), shownAt).run();
    await ctx.database.prepare("INSERT INTO plan_payments(id, submission_id, seq, uploaded_at, rejected_at, created_at) VALUES ('rej-1', ?, 1, ?, ?, ?)")
      .bind(sub("awaiting_payment"), shownAt, shownAt, shownAt).run();
    // Waiting Airwallex deposit on awaiting_payment_split: deposit is already arriving.
    await ctx.database.prepare("INSERT INTO plan_events(id, submission_id, at, kind, actor_user_id, detail_json) VALUES ('ev-awx', ?, ?, 'payment_screen_shown', 'seed-pay-awaiting_payment_split', '{}')")
      .bind(sub("awaiting_payment_split"), shownAt).run();
    await ctx.database.prepare("INSERT INTO airwallex_deposits(deposit_id, event_id, submission_id, state, received_at, updated_at) VALUES ('dep-738-1', 'evt-738-1', ?, 'received', ?, ?)")
      .bind(sub("awaiting_payment_split"), shownAt, shownAt).run();

    ctx.setClock(LAUNCH + MIN + PAYMENT_SCREEN_ALERT_DELAY_MS + MIN);
    const counts = await ctx.jobs();
    assert.equal(counts.paymentScreenFlags, 0);
    assert.equal((await ctx.notices()).length, 0);
    assert.equal(await ctx.claimed(sub("awaiting_payment")), null);
    assert.equal(await ctx.claimed(sub("awaiting_payment_split")), null);
  } finally { await ctx.proxy.dispose(); }
});

test("wording rules: player and guardian flag titles, bodies, and emails follow copy rules", () => {
  for (const viewer of ["player", "guardian"] as const) {
    const title = flagTitle("payment_screen_unpaid", "Alex Example", { viewer });
    const body = flagBody("payment_screen_unpaid", undefined, { name: "Alex Example", viewer });
    const mail = staffFlagMail({ to: "cleo@example.test", kind: "payment_screen_unpaid", playerName: "Alex Example", reviewUrl: `${ORIGIN}/approvals/sub-1`, viewer });
    for (const text of [title, body, mail.subject, mail.text, mail.html]) {
      assert.deepEqual(wordingProblems(text), [], text.slice(0, 120));
    }
    assert.ok(mail.text.includes(`${ORIGIN}/approvals/sub-1`));
  }
});
