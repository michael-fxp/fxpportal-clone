// #656: the Approvals Review page (/approvals/<id>) is one scannable page: the key facts and the next action first, each fact once, the rare forms closed until opened, the actions all still reachable.
// Measured on the Awaiting payment and the Proof uploaded records the payment-flow seed makes (renamed e657verify), at 1440x900 and 390x844, against the numbers of the page before #666.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FACT_BASELINE, HEIGHT_BASELINE, accountId, heightVerdict, parseBaselineHeights, slotEmail, submissionId } from "../lib.mjs";
import { REPO, openSession, quote, short, visit } from "../harness.mjs";
import { measureRecord, nextActionBox } from "../page-scripts.mjs";

export const scene = { id: "656", scopes: ["656"], rows: ["656-ac1", "656-ac2", "656-ac3", "656-ac4a", "656-ac4b", "656-ac5", "656-ac6", "656-ac7"] };

const RECORDS = { awaiting: { slot: "await", path: "/approvals/e657verify-sub-await" }, proofs: { slot: "proof", path: "/approvals/e657verify-sub-proof" } };
const ROW_NAMES = ["Change plan", "Adjust amount due", "Issue a card link", "Set a new offer expiry", "Invite parent"];
/** Files the layout of #656 lives in: no hand-drawn svg, no icon library but the design system's Icon. */
const SOURCES = ["apps/portal/src/components/payment-plan-review.tsx", "apps/shared/design-system/src/components/disclosure.tsx", "apps/shared/design-system/src/components/section-nav.tsx",
  "apps/shared/design-system/src/components/record-summary.tsx", "apps/shared/design-system/src/components/fact-strip.tsx"];

const euro = minor => `€${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const longDate = iso => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "long", day: "numeric", year: "numeric" });
const planOf = (d1, slot) => d1.read(`SELECT * FROM payment_plans WHERE submission_id = ${quote(submissionId(slot))}`)[0] ?? {};
const events = (d1, slot, kind) => d1.read(`SELECT COUNT(*) AS n FROM plan_events WHERE submission_id = ${quote(submissionId(slot))} AND kind = ${quote(kind)}`)[0]?.n ?? 0;
const trigger = (page, name) => page.getByRole("button", { name: new RegExp(`^${name}\\b`) }).first();
/** The offer expiry as the page prints it: "Saturday, December 26, 2026, 18:00 Europe/London" when the plan has a time and a zone, else "December 26, 2026". */
const expiryText = plan => {
  const date = longDate(plan.offer_expires_on);
  return plan.offer_expires_time && plan.offer_zone ? `${new Date(`${plan.offer_expires_on}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" })}, ${date}, ${plan.offer_expires_time} ${plan.offer_zone}` : date;
};
const factsOf = (d1, slot, status) => {
  const plan = planOf(d1, slot);
  return { status, amount: euro(plan.bt_price_minor), expiry: expiryText(plan), package: plan.package === "two_window" ? "Two Window" : "One Window", reference: plan.reference ?? `FXP-${plan.public_code}` };
};

/** The target day of the expiry check: nine days ahead in UTC, as the date picker shows it. */
function expiryTarget() { const day = new Date(Date.now() + 9 * 86_400_000); return { iso: day.toISOString().slice(0, 10), day: day.getUTCDate(), month: day.toLocaleDateString("en-US", { timeZone: "UTC", month: "long", year: "numeric" }) }; }

export async function run(ctx) {
  const { d1 } = ctx;
  const baseline = (ctx.opts.baselineDir && existsSync(join(ctx.opts.baselineDir, "baseline.md")) && parseBaselineHeights(readFileSync(join(ctx.opts.baselineDir, "baseline.md"), "utf8"))) || HEIGHT_BASELINE;
  ctx.measure.baseline = baseline;
  const desktop = await openSession(ctx, { as: "funds", width: 1440, scopes: ["656"] });
  const phone = await openSession(ctx, { as: "funds", width: 390, scopes: ["656"] });
  const seen = { awaiting: {}, proofs: {} };

  // ---- measurements: both records, both widths, every form closed (nothing has been written yet) ----
  for (const [name, record] of Object.entries(RECORDS)) {
    const facts = factsOf(d1, record.slot, name === "awaiting" ? "Awaiting payment" : "Proof uploaded");
    for (const [width, session] of [[1440, desktop], [390, phone]]) {
      try {
        await visit(session, record.path);
        await session.page.getByRole("heading", { name: /^Proofs and payments/ }).first().waitFor({ timeout: 30_000 });
        const measured = await session.page.evaluate(measureRecord, facts);
        seen[name][width] = { ...measured, next: await session.page.evaluate(nextActionBox), facts };
      } catch (error) { seen[name][width] = { error: short(error) }; }
    }
  }
  ctx.measure.heights = Object.fromEntries(Object.entries(seen).map(([name, byWidth]) => [name, Object.fromEntries(Object.entries(byWidth).filter(([, one]) => one.pageHeight).map(([width, one]) => [width, one.pageHeight]))]));
  ctx.measure.facts = Object.fromEntries(Object.entries(seen).filter(([, byWidth]) => byWidth[1440]?.counts).map(([name, byWidth]) => [name, Object.fromEntries(Object.entries(byWidth[1440].counts).map(([fact, count]) => [fact, count.leaf]))]));
  ctx.measure.fold = Object.fromEntries(Object.entries(seen).filter(([, byWidth]) => byWidth[1440]?.fold).map(([name, byWidth]) => {
    const one = byWidth[1440];
    return [name, { status: one.fold.status?.inFold, amount: one.fold.amountDue?.inFold, expiry: one.fold.expiry?.inFold, action: one.next.tile?.inFold || one.next.button?.inFold }];
  }));
  const a = seen.awaiting[1440], p = seen.proofs[1440];

  // ---- evidence shots (Ardia) of the closed pages and the opened rows; the steps only open, nothing is saved ----
  const shots = {
    awaiting: await ctx.ev.shot({ issue: "656", label: "awaiting-closed", as: "funds", path: RECORDS.awaiting.path, full: true, fold: true }),
    proofs: await ctx.ev.shot({ issue: "656", label: "proofs-closed", as: "funds", path: RECORDS.proofs.path, full: true, fold: true }),
    plan: await ctx.ev.shot({ issue: "656", label: "awaiting-change-plan-open", as: "funds", path: RECORDS.awaiting.path, steps: [{ click: { role: "button", name: "Change plan" } }] }),
    expiry: await ctx.ev.shot({ issue: "656", label: "awaiting-expiry-open", as: "funds", path: RECORDS.awaiting.path, steps: [{ click: { role: "button", name: "Set a new offer expiry" } }] }),
  };

  // ---- AC1: the first screen of the Awaiting record at 1440x900 ----
  {
    const parts = a?.fold ? [
      { label: "the status is in the first screen", ok: a.fold.status?.inFold === true, note: a.facts.status },
      { label: "the amount due is in the first screen", ok: a.fold.amountDue?.inFold === true, note: `${a.facts.amount}, top ${a.fold.amountDue?.top ?? "not found"}` },
      { label: "the offer expiry is in the first screen", ok: a.fold.expiry?.inFold === true, note: a.facts.expiry },
      { label: "the next action is in the first screen", ok: a.next.tile?.inFold === true || a.next.button?.inFold === true, note: `${a.next.button ? `button "${a.next.button.label}"` : "a tile (nothing to press for this status)"}: ${a.next.tile?.text ?? "not found"}`.slice(0, 120) },
    ] : [{ label: "the Awaiting record was measured at 1440", ok: false, note: seen.awaiting[1440]?.error }];
    if (p?.fold) parts.push({ label: "the Proofs record shows its next action as a button in the first screen", ok: p.next.button?.inFold === true, note: p.next.button?.label ?? "no data-next-action button" });
    ctx.row("656-ac1", parts, shots.awaiting.filter(file => /-fold-1440|awaiting-closed-1440/.test(file)));
  }

  // ---- AC2: each fact once (leaf count: the elements whose text IS the fact) ----
  {
    const parts = [];
    for (const [name, one] of [["Awaiting", a], ["Proofs", p]]) {
      if (!one?.counts) { parts.push({ label: `the ${name} record was measured`, ok: false, note: seen[name.toLowerCase()][1440]?.error }); continue; }
      const before = FACT_BASELINE[name.toLowerCase()];
      for (const fact of ["expiry", "package", "reference"]) parts.push({ label: `${name}: the ${fact === "expiry" ? "offer expiry" : fact} shows once`, ok: one.counts[fact].leaf === 1, note: `${one.counts[fact].leaf} (before ${before[fact]}); in prose ${one.counts[fact].text}` });
    }
    ctx.row("656-ac2", parts, []);
  }

  // ---- AC5, before the writes change the record: every action is where it was, or one click away ----
  {
    const parts = [];
    try {
      await visit(desktop, RECORDS.awaiting.path);
      const page = desktop.page, clicks = {};
      for (const name of ["More actions"]) clicks[name] = await page.getByRole("button", { name }).count() ? 0 : null;
      for (const name of ["Export CSV", "Export JSON"]) clicks[name] = await page.getByRole("link", { name }).or(page.getByRole("button", { name })).count() ? 0 : null;
      for (const row of ROW_NAMES) {
        const before = (await page.locator("main form[aria-label]").count()) + (await page.getByRole("dialog").count());
        await trigger(page, row).click();
        const panel = row === "Change plan" ? page.getByRole("dialog") : page.locator("section.ds-disclosure", { has: trigger(page, row) }).first();
        const submit = panel.locator("button[type=submit]").first();
        clicks[row] = await submit.waitFor({ timeout: 10_000 }).then(() => 1).catch(() => null);
        clicks[`${row} (button)`] = clicks[row] === 1 ? (await submit.innerText()).trim() : "none";
        if (row === "Change plan") await page.keyboard.press("Escape"); else await trigger(page, row).click();
        if (before !== 0) clicks[`${row} (forms open before)`] = before;
      }
      const missing = Object.entries(clicks).filter(([name, value]) => !name.includes("(") && value === null).map(([name]) => name);
      parts.push({ label: "Awaiting: More actions and Export CSV and JSON are on the page (no click), and each of the 5 closed rows reaches its form with one click", ok: !missing.length, note: missing.length ? `not reached: ${missing.join(", ")}` : `buttons: ${ROW_NAMES.map(row => `${row} → ${clicks[`${row} (button)`]}`).join("; ")}`.slice(0, 200) });
      await visit(desktop, RECORDS.proofs.path);
      const proofs = {};
      for (const name of ["Open proof", "Proof checked", "Reject proof", "Record payment", "Funds received"]) proofs[name] = await page.getByRole("button", { name, exact: true }).count();
      for (const name of ["Export CSV", "Export JSON"]) proofs[name] = await page.getByRole("link", { name }).or(page.getByRole("button", { name })).count();
      await trigger(page, "Invite parent").click();
      proofs["Invite parent form"] = await page.getByRole("form", { name: "Invite parent" }).count();
      await page.getByRole("button", { name: "More actions" }).click();
      for (const name of ["Open player detail", "Copy registration ID"]) proofs[name] = await page.getByRole("menuitem", { name }).count();
      await page.keyboard.press("Escape");
      const none = Object.entries(proofs).filter(([, count]) => count === 0).map(([name]) => name);
      parts.push({ label: "Proofs: Open proof, Proof checked, Reject proof, Record payment, Funds received and the exports are on the page, Invite parent opens with one click, and the More actions menu keeps its two entries", ok: !none.length, note: none.length ? `not found: ${none.join(", ")}` : "all found" });
    } catch (error) { parts.push({ label: "the actions were walked", ok: false, note: short(error) }); }
    ctx.row("656-ac5", parts, []);
  }

  // ---- AC6: design system and Phosphor only ----
  {
    const parts = [];
    for (const [name, one] of [["Awaiting", a], ["Proofs", p]]) if (one) parts.push({ label: `${name}: every svg on the page is a Phosphor icon (viewBox 0 0 256 256) or the design system's progress ring`, ok: one.svgNotPhosphor === 0, note: `${one.svgCount} svg: ${one.svgCount - one.svgRings - one.svgNotPhosphor} Phosphor icons, ${one.svgRings} design-system progress ring, ${one.svgNotPhosphor} other` });
    const offenders = [];
    // The source check reads this checkout: it says nothing about the code staging runs, so it is a local-run part only.
    for (const file of ctx.target === "local" ? SOURCES : []) {
      const at = join(REPO, file);
      if (!existsSync(at)) continue;
      const text = readFileSync(at, "utf8");
      if (/<svg\b/.test(text)) offenders.push(`${file}: <svg`);
      if (/from ["'](lucide-react|react-icons|@heroicons|@phosphor-icons)/.test(text)) offenders.push(`${file}: an icon library imported directly`);
    }
    if (ctx.target === "local") parts.push({ label: "the layout's source files draw no svg and import no icon library (icons go through the design system's Icon)", ok: !offenders.length, note: offenders.join("; ") || `${SOURCES.filter(file => existsSync(join(REPO, file))).length} files read` });
    else parts.push({ label: "the source files check is local-only (it reads this checkout, not the code staging runs); the svgs above are the staging proof", ok: true });
    ctx.row("656-ac6", parts, []);
  }

  // ---- AC4: the page height against the baseline ----
  for (const [id, width] of [["656-ac4a", 1440], ["656-ac4b", 390]]) {
    const after = ctx.measure.heights.awaiting?.[width], before = baseline.awaiting[width];
    const verdict = after ? heightVerdict(after, before) : null;
    ctx.row(id, verdict ? [
      { label: `the Awaiting page is at most half its baseline height at ${width} (every form closed)`, ok: verdict.ok, note: `${verdict.after} px against a limit of ${verdict.limit} px (baseline ${before} px, ratio ${verdict.ratio}, saved ${verdict.saved} px)` },
      { label: "the Proofs page, whose Record payment form stays open on purpose, for the record", ok: true, note: `${ctx.measure.heights.proofs?.[width] ?? "?"} px against ${baseline.proofs[width]} px` },
    ] : [{ label: `the Awaiting page was measured at ${width}`, ok: false, note: seen.awaiting[width]?.error }], []);
  }

  // ---- AC3: closed on load; each opens with one click, keeps its validation, saves, folds shut, and the save survives a reload and D1 ----
  {
    const page = desktop.page, parts = [];
    try {
      await visit(desktop, RECORDS.awaiting.path);
      const states = await Promise.all(ROW_NAMES.map(async row => [row, await trigger(page, row).getAttribute("aria-expanded")]));
      parts.push({ label: "on load the Change plan, Adjust amount due, Issue a card link, Set a new offer expiry and Invite parent rows are closed", ok: states.every(([, expanded]) => expanded === "false"), note: states.map(([row, expanded]) => `${row}: ${expanded}`).join(", ").slice(0, 150) });
      parts.push({ label: "and no form of theirs is in the page (0 forms)", ok: (await page.locator("main form").count()) === 0 && (await page.getByRole("dialog").count()) === 0, note: `${await page.locator("main form").count()} forms` });
    } catch (error) { parts.push({ label: "the closed rows were read", ok: false, note: short(error) }); }

    // Change plan (a modal): the save stays off until a program and a price are chosen. The Awaiting record is a Two Window letter: the save moves it to a different Two Window price.
    try {
      const before = planOf(d1, "await").bt_price_minor;
      await trigger(page, "Change plan").click();
      const dialog = page.getByRole("dialog"), save = dialog.getByRole("button", { name: /Save plan and send updated letter/ });
      await dialog.waitFor({ timeout: 15_000 });
      parts.push({ label: "Change plan opens its dialog with one click, and Save plan stays off until a program and a price are chosen", ok: await save.isDisabled() });
      await dialog.getByRole("combobox").first().click();
      await page.getByRole("option", { name: "Two Window" }).click();
      await dialog.getByRole("combobox").nth(1).click();
      const prices = await page.getByRole("option").allInnerTexts();
      const choice = prices.find(text => /in full/.test(text) && Number(/€([\d,]+) in full/.exec(text)?.[1].replace(/,/g, "")) * 100 !== before);
      if (!choice) throw new Error(`no other Two Window price to choose among: ${prices.join(" / ")}`);
      const full = Number(/€([\d,]+) in full/.exec(choice)[1].replace(/,/g, "")) * 100;
      await page.getByRole("option", { name: choice, exact: true }).first().click();
      parts.push({ label: "with a program, a price and Full chosen the save is on", ok: await save.isEnabled(), note: choice });
      await save.click();
      await dialog.waitFor({ state: "detached", timeout: 30_000 });
      await page.getByText(/Version 2 saved/).first().waitFor({ timeout: 30_000 });
      parts.push({ label: "the save closes the dialog and the row says Version 2 saved", ok: true });
      await visit(desktop, RECORDS.awaiting.path);
      const plan = planOf(d1, "await");
      parts.push({ label: `after a full reload the page shows the new amount due, and D1 holds the plan (${euro(full)}, one plan_changed event)`, ok: new RegExp(`Amount due now\\s*${euro(full).replace(/[$.]/g, "\\$&")}`).test((await page.locator("main").innerText()).replace(/\n+/g, " ")) && plan.bt_price_minor === full && events(d1, "await", "plan_changed") === 1, note: `bt_price_minor ${plan.bt_price_minor}, plan_changed ${events(d1, "await", "plan_changed")}` });
    } catch (error) { parts.push({ label: "Change plan was used", ok: false, note: short(error) }); await page.keyboard.press("Escape").catch(() => undefined); }

    // Set a new offer expiry: the save stays off until a date is picked.
    try {
      const target = expiryTarget();
      await trigger(page, "Set a new offer expiry").click();
      const form = page.getByRole("form", { name: "New expiry date" }), save = form.getByRole("button", { name: "Set new expiry date" });
      await form.waitFor({ timeout: 15_000 });
      parts.push({ label: "Set a new offer expiry opens its form with one click, and Set new expiry date stays off until a date is picked", ok: await save.isDisabled() });
      await form.getByRole("button", { name: "New expiry date", exact: true }).click();
      if (!(await page.getByText(target.month, { exact: true }).count())) await page.getByRole("button", { name: /next month/i }).click();
      const [monthName, year] = target.month.split(" ");
      await page.getByRole("grid").getByRole("button", { name: new RegExp(`${monthName} ${target.day}(st|nd|rd|th)?, ${year}`) }).first().click(); // the day button's name is its date: "Monday, December 28th, 2026"
      await page.keyboard.press("Escape");
      await form.locator("input[type=time]").fill("18:00");
      await form.getByRole("combobox", { name: /time zone/i }).click();
      await page.getByRole("option", { name: "Europe/London" }).click();
      await save.click();
      await page.getByText(/New expiry date saved/).first().waitFor({ timeout: 30_000 });
      parts.push({ label: "the save folds the row shut and the notice stays under it", ok: (await trigger(page, "Set a new offer expiry").getAttribute("aria-expanded")) === "false" });
      await visit(desktop, RECORDS.awaiting.path);
      const plan = planOf(d1, "await"), text = (await page.locator("main").innerText()).replace(/\n+/g, " ");
      parts.push({ label: "after a full reload the page shows the new expiry, and D1 holds it (date, 18:00, Europe/London, one offer_expiry_changed event)", ok: text.includes(`${target.month.split(" ")[0]} ${target.day}, `) && /18:00 Europe\/London/.test(text) && plan.offer_expires_on === target.iso && events(d1, "await", "offer_expiry_changed") === 1, note: `offer_expires_on ${plan.offer_expires_on}, ${events(d1, "await", "offer_expiry_changed")} event` });
    } catch (error) { parts.push({ label: "Set a new offer expiry was used", ok: false, note: short(error) }); await page.keyboard.press("Escape").catch(() => undefined); }

    // Invite parent: the save stays off until an email is typed.
    try {
      const email = slotEmail("await-parent", ctx.target);
      await visit(desktop, RECORDS.awaiting.path);
      await trigger(page, "Invite parent").click();
      const form = page.getByRole("form", { name: "Invite parent" }), save = form.getByRole("button", { name: "Invite parent" });
      await form.waitFor({ timeout: 15_000 });
      parts.push({ label: "Invite parent opens its form with one click, and the save stays off until a parent email is typed", ok: await save.isDisabled() });
      await form.getByLabel("Parent email").fill(email);
      await form.getByLabel("Parent name").fill("E657 Verify Parent");
      await save.click();
      await page.getByText(/own letter email/i).first().waitFor({ timeout: 30_000 });
      await visit(desktop, RECORDS.awaiting.path);
      const linked = d1.read(`SELECT COUNT(*) AS n FROM parent_links WHERE player_account_id = ${quote(accountId("await"))}`)[0]?.n;
      const text = (await page.locator("main").innerText()).replace(/\n+/g, " ");
      parts.push({ label: "after a full reload the Parent row says Invited, and D1 holds the link (one parent_links row, one parent_linked event)", ok: /Parent\s*\|?\s*\S+ · Invited/.test(text) && linked === 1 && events(d1, "await", "parent_linked") === 1, note: `${linked} links, ${events(d1, "await", "parent_linked")} events` });
    } catch (error) { parts.push({ label: "Invite parent was used", ok: false, note: short(error) }); }

    // Issue a card link: the save stays off until a link and a reason are typed; the page asks for a confirmation.
    try {
      await visit(desktop, RECORDS.awaiting.path);
      await trigger(page, "Issue a card link").click();
      const form = page.getByRole("form", { name: "Issue card link" }), save = form.getByRole("button", { name: "Issue card link" });
      await form.waitFor({ timeout: 15_000 });
      parts.push({ label: "Issue a card link opens its form with one click, and the save stays off until a link and a reason are typed", ok: await save.isDisabled() });
      await form.getByLabel(/Shopify invoice link/).fill("https://example.test/e657verify-invoice");
      await form.getByLabel(/Why card/).fill("e657verify card link check");
      page.once("dialog", dialog => void dialog.accept());
      await save.click();
      await page.getByText(/Card link issued/).first().waitFor({ timeout: 30_000 });
      await visit(desktop, RECORDS.awaiting.path);
      const text = (await page.locator("main").innerText()).replace(/\n+/g, " ");
      parts.push({ label: "after a full reload the record says Card link sent, and D1 holds one card_link_issued event", ok: /Card link sent/.test(text) && events(d1, "await", "card_link_issued") === 1, note: `${events(d1, "await", "card_link_issued")} events` });
    } catch (error) { parts.push({ label: "Issue a card link was used", ok: false, note: short(error) }); }

    ctx.row("656-ac3", parts, [...shots.plan, ...shots.expiry]);
  }

  // ---- AC7: before and after pictures at both widths ----
  {
    const have = Object.values(shots).flat().filter(Boolean);
    const parts = [{ label: "after: shots of the Awaiting and Proofs records at 1440 and at 390 (first screen and whole page)", ok: shots.awaiting.length >= 4 && shots.proofs.length >= 4, note: `${shots.awaiting.length + shots.proofs.length} files (${ctx.ev.driver.name})` },
      { label: "and of the Change plan dialog and the Set a new offer expiry row, opened", ok: shots.plan.length === 2 && shots.expiry.length === 2, note: `${have.length} files in all` }];
    if (ctx.opts.baselineDir) {
      const named = ["awaiting", "proofs"].flatMap(record => [1440, 390].map(width => `before-${record}-${width}-fold.png`));
      const missing = named.filter(file => !existsSync(join(ctx.opts.baselineDir, file)));
      parts.push({ label: "before: the baseline folder holds the four first-screen pictures", ok: !missing.length, note: missing.length ? `missing ${missing.join(", ")}` : ctx.opts.baselineDir });
    }
    ctx.row("656-ac7", parts, [...shots.awaiting, ...shots.proofs]);
  }
}
