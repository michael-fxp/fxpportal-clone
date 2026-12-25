// #658: the Onboard Player form has no Nationality; the draft CV and the Me card take the nationality from the first passport; a plan that stored one still loads and saves.
import { combine } from "../lib.mjs";
import { openSession, quote, short, textOf, visit } from "../harness.mjs";

export const scene = { id: "658", scopes: ["658"], rows: ["658-ac1", "658-ac2", "658-ac3", "658-ac4"] };

const FIELD_ORDER = ["Country", "Date of birth", "Passports", "Positions"];
/**
 * Fills Onboard Player as the closer does and saves it (every control through its role and name; nothing is posted by hand). The values are the setup of `fixtures.mts`: a Two Window offer, a player
 * born 2001-04-09 with passports Nigeria and Ireland and positions ST and RW, a target of Sweden. The form's own rules (a price, a deadline, the windows) are met the way a closer meets them.
 * Answers the response of the save (POST /api/onboarding).
 */
export async function fillOnboardingForm(page, { first, last, email }) {
  const form = page.getByRole("form", { name: "Player Onboarding" });
  const pick = async (name, option) => { await form.getByRole("combobox", { name: new RegExp(`^${name}`) }).click(); await page.getByRole("option", { name: option, exact: true }).click(); };
  const tick = async (button, labels) => {
    await form.getByRole("button", { name: new RegExp(`^${button}`) }).click();
    for (const label of labels) await page.getByRole("checkbox", { name: label, exact: true }).check();
    await page.keyboard.press("Escape");
  };
  await page.getByRole("button", { name: "Expand all sections" }).click();
  await form.getByRole("textbox", { name: "First name *" }).fill(first);
  await form.getByRole("textbox", { name: "Last name *" }).fill(last);
  await form.getByRole("textbox", { name: "Player's email address *" }).fill(email);
  await form.getByRole("textbox", { name: "WhatsApp number *" }).fill("202 555 0147");
  await pick("Country \\*", "United States");
  await form.getByRole("button", { name: /^Date of birth/ }).click();
  const calendar = page.getByRole("dialog");
  await calendar.getByRole("combobox", { name: "Choose the Year" }).selectOption("2001");
  await calendar.getByRole("combobox", { name: "Choose the Month" }).selectOption("April");
  await calendar.getByRole("button", { name: /April 9(th)?, 2001/ }).click();
  await tick("Passports", ["Nigeria", "Ireland"]);
  await tick("Positions", ["Striker (ST)", "Right Winger (RW)"]);
  await pick("Program \\*", "Two Window");
  await pick("Price \\*", "€2,500 in full, or €1,250 + €1,250");
  if (/Choose a currency/.test(await form.getByRole("combobox", { name: /^Currency \*/ }).innerText())) await pick("Currency \\*", "EUR");
  await form.getByRole("radio", { name: "72 hours" }).check();
  await form.getByRole("radio", { name: "No", exact: true }).check();
  await form.getByRole("radio", { name: "Undecided" }).check();
  await pick("Window 1 \\*", "Early 2027 (Jan to Mar)");
  await pick("Window 1 level", "Semi pro");
  await pick("Why window 1", "Clubs higher up sign players with men's minutes and stats. This window gets you them.");
  await pick("Window 2 timing", "12 months later");
  await pick("Window 2 level", "Low pro");
  await form.getByRole("combobox", { name: /^Why window 2/ }).click();
  await page.getByRole("option").first().click();
  await pick("Current level", "Semi pro");
  await pick("The move", "Move abroad for the first time");
  await tick("What it's for", ["Get regular men's minutes"]);
  await form.getByRole("checkbox", { name: "Scandinavia", exact: true }).check();
  await pick("Target country", "Sweden");
  await form.getByRole("checkbox", { name: /^I confirmed the route/ }).check();
  await form.getByRole("checkbox", { name: /has agreed to the privacy statement/ }).check();
  const saved = page.waitForResponse(res => /\/api\/onboarding$/.test(res.url()) && res.request().method() === "POST", { timeout: 60_000 });
  await form.getByRole("button", { name: "Save registration" }).click();
  return await saved;
}

const planProfile = (d1, slot) => d1.read(`SELECT p.profile_json FROM payment_plans p WHERE p.submission_id = ${quote(`e657verify-sub-${slot}`)}`)[0]?.profile_json ?? null;

/** The draft CV's facts (the closed card's blurred copy shows them sharp): [label, value] pairs. */
async function draftFacts(session) {
  await visit(session, "/player/home");
  await session.page.getByRole("button", { name: /^CV & Highlights Reel/ }).click();
  const draft = session.page.locator(".draft-cv").first();
  await draft.waitFor({ timeout: 15_000 });
  return draft.locator(".draft-cv__facts > div").evaluateAll(nodes => nodes.map(node => [node.querySelector("dt")?.textContent?.trim() ?? "", node.querySelector("dd")?.textContent?.trim() ?? ""]));
}

export async function run(ctx) {
  const { d1 } = ctx;

  // AC1: a closer on Onboard Player.
  {
    const closer = await openSession(ctx, { as: "closer", scopes: ["658"] });
    await visit(closer, "/onboarding");
    const group = closer.page.getByRole("group", { name: "Eligibility & positions" });
    const shown = await group.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
    const text = shown ? await group.innerText() : "", at = FIELD_ORDER.map(label => text.indexOf(label));
    const form = await closer.page.getByRole("form", { name: "Player Onboarding" }).innerText().catch(() => "");
    const shots = await ctx.ev.shot({ issue: "658", label: "onboard-form", as: "closer", path: "/onboarding", steps: [{ scrollTo: "Eligibility & positions" }] });
    ctx.row("658-ac1", [
      { label: "the Eligibility & positions group is there", ok: shown },
      { label: "it shows Country, Date of birth, Passports and Positions, in that order", ok: at.every(index => index >= 0) && at.every((index, i) => i === 0 || index > at[i - 1]), note: `positions ${at.join(",")}` },
      { label: "no Nationality in the group", ok: shown && !/nationality/i.test(text) },
      { label: "no Nationality anywhere on the form", ok: form.length > 0 && !/nationality/i.test(form) },
    ], shots);
  }

  // AC2 and AC3: the unpaid home of a player whose plan holds a stored nationality (American): with passports Nigeria, Ireland and with none.
  const before = { uma: planProfile(d1, "uma"), una: planProfile(d1, "una") };
  for (const [id, slot, passports] of [["658-ac2", "uma", true], ["658-ac3", "una", false]]) {
    const parts = [];
    try {
      const player = await openSession(ctx, { as: slot, width: 390, scopes: ["658"] });
      const facts = await draftFacts(player), labels = facts.map(([label]) => label), nationality = facts.find(([label]) => label === "Nationality");
      await visit(player, "/player/home?preview=me");
      const me = await player.page.locator("main").innerText();
      if (passports) {
        parts.push({ label: "the draft CV shows Nationality Nigeria (the first passport)", ok: nationality?.[1] === "Nigeria", note: `facts ${JSON.stringify(facts)}` });
        parts.push({ label: "not the stored nationality American", ok: !facts.some(([, value]) => /american/i.test(value)) && !/american/i.test(me) });
        parts.push({ label: "the Me card shows Nigeria", ok: /nigeria/i.test(me), note: me.replace(/\s+/g, " ").slice(0, 80) });
      } else {
        parts.push({ label: "the draft CV has no Nationality fact", ok: !nationality, note: `facts ${labels.join(", ")}` });
        parts.push({ label: "no empty row (every fact has a value)", ok: facts.length > 0 && facts.every(([label, value]) => label && value) });
        parts.push({ label: "the Me card shows no nationality and not the stored American", ok: !/american|nationality/i.test(me) });
      }
      await player.close();
    } catch (error) { parts.push({ label: "the unpaid home loads and the draft CV opens", ok: false, note: short(error) }); }
    const shots = [
      ...await ctx.ev.shot({ issue: "658", label: `draft-cv-${slot}`, as: slot, path: "/player/home", steps: [{ click: { role: "button", name: "CV & Highlights Reel" } }] }),
      ...await ctx.ev.shot({ issue: "658", label: `me-card-${slot}`, as: slot, path: "/player/home?preview=me" }),
    ];
    ctx.row(id, parts, shots);
  }

  // AC4: the stored nationality is read by nothing and kept; a setup saved again (also from a tab that still sends it) does not fail and stores none.
  {
    const parts = [];
    try {
      const admin = await openSession(ctx, { as: "admin", scopes: ["658"] });
      for (const slot of ["uma", "una"]) {
        const res = await visit(admin, `/approvals/e657verify-sub-${slot}`);
        const loaded = res.status() === 200 && /E657 Verify/.test(await textOf(admin.page));
        parts.push({ label: `staff Approvals loads the ${slot} plan with a stored nationality`, ok: loaded, note: `HTTP ${res.status()}` });
      }
      const after = { uma: planProfile(d1, "uma"), una: planProfile(d1, "una") };
      parts.push({ label: "reading left profile_json as it was (still holds nationality)", ok: after.uma === before.uma && after.una === before.una && /"nationality":"American"/.test(after.uma ?? "") && /"nationality":"American"/.test(after.una ?? "") });
      const closer = await openSession(ctx, { as: "closer", scopes: ["658"] });
      await visit(closer, "/onboarding");
      const saved = {};
      ctx.guardGhl(); // staging: a saved registration can sync to GHL (the production location) while the sync switch is on
      // The stale payload (what a tab opened before #658 still sends) can only be posted by hand, so it is. The fresh one goes through the form: every field filled by its role and name, then Save registration.
      saved.stale = await closer.page.evaluate(async ({ answers, setup }) => {
        const form = new FormData(); form.set("answers", JSON.stringify(answers)); form.set("setup", JSON.stringify(setup));
        const res = await fetch("/api/onboarding", { method: "POST", body: form });
        return { status: res.status, text: (await res.text()).slice(0, 200) };
      }, ctx.fixtures.payloads.stale);
      const { firstName, lastName, playerEmail } = ctx.fixtures.payloads.fresh.answers;
      const res = await fillOnboardingForm(closer.page, { first: firstName, last: lastName, email: playerEmail });
      saved.fresh = { status: res.status(), text: (await res.text().catch(() => "")).slice(0, 200) };
      for (const key of ["fresh", "stale"]) parts.push({ label: `saving a setup ${key === "stale" ? "from a tab that still sends nationality (posted by hand)" : "through the form (filled and sent like a closer does)"} answers 200`, ok: saved[key].status === 200, note: saved[key].status === 200 ? "" : `${saved[key].status} ${saved[key].text}` });
      const rows = d1.read(`SELECT s.player_email e, p.profile_json j FROM payment_plans p JOIN onboarding_submissions s ON s.id = p.submission_id WHERE s.player_email LIKE '%e657verify-nova%' OR s.player_email LIKE '%e657verify-nina%'`);
      parts.push({ label: "both new plans stored the passports and no nationality (persisted, D1)", ok: rows.length === 2 && rows.every(row => /"passports":"Nigeria, Ireland"/.test(row.j) && !/nationality/.test(row.j)), note: `${rows.length} plans` });
      ctx.measure.nationality658 = { legacyUnchanged: after.uma === before.uma && after.una === before.una, saves: { fresh: saved.fresh?.status, stale: saved.stale?.status } };
    } catch (error) { parts.push({ label: "the checks ran", ok: false, note: short(error) }); }
    ctx.row("658-ac4", parts, []);
  }
}
