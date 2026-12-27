#!/usr/bin/env node
// The picked lead in Onboard Player (/onboarding, 1280 px), driven as a closer (#792): the two sub-tabs, the fields the browser receives, a late answer, an error in the closed tab, the save.
//   echo 'GHL_API_BASE=http://127.0.0.1:3193' > apps/portal/.dev.vars     (git-ignored; only when there is none; remove it after)
//   FX_FAKE_RATES=on mise exec node@22.13.0 -- node .agent/skills/verify/scripts/launch.mjs --port 3192
//   mise exec node@22.13.0 -- node .agent/skills/verify/walks/lead-context.mjs [--stub-port 3193]
// Local only. GHL is a read-only stub in this file with made-up leads; it refuses and counts every write. Seeds verify-closer@example.test by SQL and saves one `verify-792-*@example.test` registration.
// Prints the evidence folder and one PASS/FAIL line per expectation. Exit 0 all PASS, 1 a FAIL.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PORTAL, adminPassword, capture, evidenceDir, open, parseArgs, readState } from "../scripts/lib.mjs";

const stubPort = Number(parseArgs(process.argv.slice(2))["stub-port"] ?? 3193), out = evidenceDir("lead-context"), results = [];
const expect = (name, ok, detail = "") => { results.push(Boolean(ok)); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` (${detail})` : ""}`); };
const sql = text => JSON.parse(execFileSync(join(PORTAL, "node_modules/.bin/wrangler"), ["d1", "execute", "portal-db-local", "--local", "--json", "--command", text], { cwd: PORTAL, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }))[0]?.results ?? [];

// ---------- the GHL stub: every field of the location is filled in, so a field that must not reach the closer would show as `<its key>` ----------
const FIELDS = JSON.parse(readFileSync(join(PORTAL, "tests/fixtures/ghl-fields.json"), "utf8")).map(({ key, name, type }) => ({ id: `id-${key.replace("contact.", "")}`, name, fieldKey: key, dataType: type }));
const ANSWERS = {
  whatsapp_number: "+447700900101", current_country_of_residence: "United Kingdom", instagram_handle: "@ana.example", current_club: "Test Rovers", contract_expiry_date: Date.UTC(2027, 5, 30), application_playing_level: "Semi Pro",
  primary_position: ["CM (8)"], secondary_position: ["CDM (6)"], positions: "", preferred_foot: ["Left"], height_cm: 181, weight_kg: 74, previous_club_name: "Example United", previous_country_club: "Ireland", inclusive_years: "2023 to 2025",
  application_video_link: "https://video.example.test/ana", highlight_video_or_match_footage_link_optional: "I will send it later", highlights_video_status: "Yes, I have an edited highlights video", transfermarkt_link: "",
  playing_level_information: "Four seasons as a box-to-box midfielder, the last two as captain, with 9 goals and 14 assists in 61 league games.", achievements: "League winner 2024; Player of the season 2025", how_would_you_describe_your_playing_style: "Quick, <b>two-footed</b> and calm on the ball",
  what_are_your_strongest_football_qualities: "Passing", what_role_do_you_normally_perform_for_your_team: "Box to box", how_would_a_coach_or_teammate_describe_you: "", is_there_anything_else_that_should_be_highlighted: "",
  application_age_band: "22 to 25", passport_countries: "Italy", eu_passport_eligibility: ["Yes"], visas_held: "", transfer_timeline: "The upcoming transfer window", transfer_delay_reason: "", available_date: Date.UTC(2027, 0, 15),
  countries_preferred: "Norway", preferred_region: [], countries_already_tried: "Spain, Portugal", application_motivation: "I've messaged clubs myself and heard nothing back", career_bottleneck: "No network", next_move_purpose: "Get regular men's minutes",
  languages_spoken: "English, Italian", education: "", call_question: "Can I study while I play?", parent_name: "", parent_email: "", parent_phone_number: "", story_picked: "", call_day: "", passports_held: "", passport: "", list_of_passports: "", alternative_whats_app_number: "",
};
const lead = (id, firstName, lastName, phone, answers) => ({ id, type: "player", firstName, lastName, email: `${firstName.toLowerCase()}@example.test`, phone, country: "GB", dateOfBirth: "2001-04-09", tags: ["<tag>"], source: "<source>", assignedTo: "<assigned>",
  attributionSource: { url: "<attribution>" }, customFields: FIELDS.map(({ id }) => { const key = id.slice(3); return { id, value: key in answers ? answers[key] : `<${key}>` }; }) });
const LEADS = [lead("lead-ana", "Ana", "Verify", "+447700900101", ANSWERS), lead("lead-bea", "Bea", "Verify", "+447700900102", { ...ANSWERS, current_club: "Beta City" }), lead("lead-cy", "Cy", "Verify", "+447700900103", ANSWERS)];
const writes = [], delay = {};
const stub = createServer((request, response) => {
  const chunks = [];
  request.on("data", chunk => chunks.push(chunk));
  request.on("end", async () => {
    const path = new URL(request.url, "http://stub").pathname, json = (body, status = 200) => { response.writeHead(status, { "content-type": "application/json" }); response.end(JSON.stringify(body)); };
    if (request.method !== "GET" && path !== "/contacts/search") { writes.push(`${request.method} ${path}`); return json({ error: "read only" }, 405); }
    if (path.startsWith("/locations/")) return json({ customFields: FIELDS });
    if (path === "/contacts/search") return json({ contacts: LEADS, total: LEADS.length });
    const id = path.replace("/contacts/", "");
    if (delay[id]) await new Promise(done => setTimeout(done, delay[id]));
    const contact = LEADS.find(item => item.id === id);
    return !contact ? json({}, 404) : id === "lead-cy" ? json({ error: "made-up failure" }, 403) : json({ contact });
  });
});
await new Promise((done, fail) => { stub.once("error", fail); stub.listen(stubPort, "127.0.0.1", done); });

// ---------- the closer (same password as the verify admin), with a price list ----------
sql(`INSERT INTO account(id,name,email,role,status,emailVerified,password_reset_required,must_change_password) VALUES ('verify-closer','Verify Closer','verify-closer@example.test','closer','active',1,0,0) ON CONFLICT(id) DO UPDATE SET role='closer',status='active';
INSERT INTO credential(id,accountId,providerId,userId,password,createdAt,updatedAt) SELECT 'verify-closer-credential','verify-closer','credential','verify-closer',password,createdAt,updatedAt FROM credential WHERE userId='verify-admin' ON CONFLICT(userId,providerId) DO UPDATE SET password=excluded.password;
INSERT INTO price_list_closers(account_id,list_id,assigned_at,assigned_by) SELECT 'verify-closer',id,'2026-12-26T00:00:00Z','verify-admin' FROM price_lists ORDER BY name LIMIT 1 ON CONFLICT(account_id) DO NOTHING;`);
const s = await open({ width: 1280 }), { page, context, base } = s;
const signIn = email => context.request.post(`${base}/api/auth/sign-in/email`, { data: { email, password: adminPassword() }, headers: { origin: base } });
const readLead = () => context.request.get(`${base}/api/onboarding/contacts/lead?id=lead-ana&regions=target`, { headers: { "sec-fetch-site": "same-origin" } });
page.setDefaultTimeout(15_000);
const section = page.getByRole("region", { name: "Player", exact: true }), tab = name => section.getByRole("tab", { name }), selected = () => section.getByRole("tab", { selected: true }).innerText();
const search = async (digits, name) => { await page.getByRole("combobox", { name: /Find the lead/ }).or(page.locator('input[name="leadSearch"]')).first().fill(digits); await page.getByRole("option", { name }).click(); };
const radio = (group, name) => page.getByRole("radiogroup", { name: group }).getByRole("radio", { name, exact: true }).click();
const pick = async (combobox, option) => { await page.getByRole("combobox", { name: combobox }).click(); await page.getByRole("option", { name: option }).first().click(); };
try {
  const signedOut = await readLead(), signedOutText = await signedOut.text();
  await signIn("pay-funds-received@example.test");
  const player = await readLead(), playerText = await player.text();
  expect("AC9 a signed-out caller and a player are refused the fields", signedOut.status() === 401 && player.status() === 403 && !/Rovers|application"/.test(signedOutText + playerText), `${signedOut.status()}, ${player.status()}`);
  await context.clearCookies();
  await signIn("verify-closer@example.test");

  await page.goto("/onboarding", { waitUntil: "networkidle" });
  await page.getByRole("form", { name: "Player Onboarding" }).waitFor();
  expect("AC8 no lead: no tabs, the fields are on the page", await section.getByRole("tab").count() === 0 && await page.getByRole("button", { name: "Add player details" }).isVisible());
  await capture(s, join(out, "1-no-lead"));

  delay["lead-ana"] = 6000;
  const late = page.waitForResponse(res => res.url().includes("id=lead-ana"), { timeout: 30_000 });
  await search("7700900101", /Ana Verify/);
  await tab("From their application").click();
  expect("the open tab says that the answers load", await section.getByText("Loading their application").isVisible());
  await search("7700900102", /Bea Verify/);
  expect("AC10 a new pick starts on Confirm details", await selected() === "Confirm details");
  await section.getByText(/Filled from Bea Verify/).waitFor();
  await tab("From their application").click();
  await section.getByText("Beta City").waitFor();
  await late; await page.waitForTimeout(500);
  expect("AC10 the late answer of the first lead changes nothing", await section.getByText("Beta City").isVisible() && await section.getByText("Test Rovers").count() === 0);
  await capture(s, join(out, "2-second-lead-after-the-late-answer"));
  delay["lead-ana"] = 0;

  await search("7700900103", /Cy Verify/);
  await tab("From their application").click();
  await section.getByText("Their application could not be loaded").waitFor();
  expect("a failed read says so, and nothing of the last lead stays", await section.getByText("Beta City").count() === 0);
  await capture(s, join(out, "3-failed-read"));
  await page.getByRole("button", { name: "Not this lead" }).click();
  expect("AC10 Not this lead removes the tabs and the answers", await section.getByRole("tab").count() === 0 && !/Verify|Beta City/.test(await section.innerText()));

  const answered = page.waitForResponse(res => res.url().includes("id=lead-ana"));
  await search("7700900101", /Ana Verify/);
  const response = await answered, body = await response.json(), text = JSON.stringify(body);
  await section.getByText(/Filled from Ana Verify/).waitFor();
  const labels = Object.fromEntries(body.application.map(part => [part.title, part.rows.map(row => row.label)]));
  writeFileSync(join(out, "received-fields.json"), JSON.stringify({ keys: Object.keys(body), lead: Object.keys(body.lead), application: labels }, null, 2));
  expect("AC4, AC5 no field outside the list reached the browser", !/<[a-z_0-9]+>/.test(text.replaceAll("<b>", "")) && Object.keys(body).join() === "lead,application", `${text.length} bytes, cache-control ${response.headers()["cache-control"]}`);
  expect("AC1 two sub-tabs, Confirm details open", (await section.getByRole("tab").allInnerTexts()).join() === "Confirm details,From their application" && await selected() === "Confirm details");
  const confirm = await section.getByRole("tabpanel").innerText();
  expect("AC2 Confirm details holds the fields", ["First name", "Last name", "Player's email address", "WhatsApp number", "Country", "Date of birth", "Passports", "Positions"].every(label => confirm.includes(label)));
  await capture(s, join(out, "4-confirm-details"));

  await tab("Confirm details").focus(); await page.keyboard.press("ArrowRight");
  expect("the arrow key opens the other tab", await selected() === "From their application");
  const panel = section.getByRole("tabpanel"), shown = await panel.innerText();
  expect("AC3 contact, football and call answers, with the current club and the video link", ["Test Rovers", "https://video.example.test/ana", "30 Jun 2027", "Can I study while I play?", "ana@example.test", "<b>two-footed</b>"].every(value => shown.includes(value)));
  expect("AC3 nothing to edit, empty answers left out", await panel.locator("input, textarea, select, button").count() === 0 && !/Visas|Education|Transfermarkt|—/.test(shown));
  expect("only the http(s) video address is a link", (await panel.getByRole("link").allInnerTexts()).join() === "https://video.example.test/ana");
  await capture(s, join(out, "5-from-their-application"), { fullPage: true });

  // AC7: the email is made empty, the other tab is open, and the save is refused.
  await section.getByRole("button", { name: "Edit", exact: true }).click();
  await page.getByRole("textbox", { name: "Player's email address *" }).fill("");
  await page.getByRole("button", { name: "Save changes" }).click();
  await tab("From their application").click();
  await page.getByRole("button", { name: "Save registration" }).click();
  const dialog = page.getByRole("dialog"), email = dialog.getByRole("textbox", { name: "Player's email address *" });
  await dialog.waitFor(); await page.waitForTimeout(300);
  expect("AC7 the error opens Confirm details, with focus on the field", await email.evaluate(node => node === document.activeElement && node.getAttribute("aria-invalid") === "true") && await page.locator("#player-lead-tab-confirm").getAttribute("aria-selected") === "true");
  await capture(s, join(out, "6-error-from-the-closed-tab"));

  const address = `verify-792-${Date.now()}@example.test`;
  await email.fill(address);
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await section.getByRole("button", { name: /^CM/ }).waitFor();
  await radio(/^Program/, "Two Window"); await pick(/^Price/, /in full/); await radio(/permanent home address/, "Yes"); await pick(/^Currency/, "EUR");
  await radio(/^Verbal commitment/, "Undecided"); await radio(/^Window 1 \(/, "Early 2027 (Jan to Mar)"); await radio(/^Window 1 level/, "Semi Pro");
  await page.getByRole("button", { name: "Edit copy & route" }).click();
  if (/Choose/.test(await page.getByRole("combobox", { name: /^Route/ }).innerText())) await pick(/^Route/, /\S/);
  await page.waitForTimeout(1500);
  const study = dialog.getByRole("combobox", { name: /^Case study/ });
  if (/Choose a case study/.test(await study.innerText())) { await study.click(); await page.getByRole("option").last().click(); }
  await dialog.getByRole("button", { name: "Save changes" }).click();
  await page.waitForTimeout(1000);
  const draft = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }));
  expect("AC11 the draft on the device has the new email and none of the answers", draft.includes(address) && !/Test Rovers|video\.example|Example United|Useful on the call/.test(draft));
  await capture(s, join(out, "7-filled"), { fullPage: true });
  const saving = page.waitForResponse(res => /\/api\/onboarding$/.test(res.url()) && res.request().method() === "POST", { timeout: 60_000 });
  await page.getByRole("button", { name: "Save registration" }).click();
  const saved = await saving, sent = saved.request().postData() ?? "", answer = await saved.json().catch(() => ({}));
  expect("the registration is saved", saved.ok(), `HTTP ${saved.status()}${saved.ok() ? "" : ` ${JSON.stringify(answer.fields ?? answer.error)}`}`);
  expect("AC11 the request carries none of the answers", sent.includes(address) && !/Test Rovers|video\.example|Example United|Useful on the call|application"/.test(sent));
  await page.waitForURL(url => !url.pathname.endsWith("/onboarding"), { timeout: 60_000 });
  await capture(s, join(out, "8-after-save"));
  // The id comes from the page the save opens: the answer's body is gone once the browser leaves the form.
  const [row] = sql(`SELECT * FROM onboarding_submissions WHERE id = '${new URL(page.url()).pathname.split("/").pop().replace(/[^\w-]/g, "")}'`);
  expect("AC6 the stored registration has the edited email", row && JSON.parse(row.answers_json).playerEmail === address);
  expect("AC11 the stored registration has none of the answers, and nothing was written to GHL", row && !/Test Rovers|video\.example|Example United/.test(JSON.stringify(row)) && writes.length === 0, `${writes.length} GHL writes`);
} catch (error) { expect("the walk ran", false, String(error.message).split("\n").slice(0, 4).join(" ")); await capture(s, join(out, "failed"), { fullPage: true }).catch(() => undefined); }
finally { await s.close(); stub.close(); stub.closeAllConnections(); }
console.log(`Evidence: ${out} (server on port ${readState()?.port})`);
process.exit(results.every(Boolean) ? 0 : 1);
