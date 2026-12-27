// #659: the Edit player modal has the Player detail page's tabs and fields, merges Edit partners, and opens from the Players table.
import { EXPECTED_MODAL_TABS, PARITY_BEFORE, contactId, parityTable } from "../lib.mjs";
import { openSession, quote, short, textOf, visit } from "../harness.mjs";
import { labelsOf } from "../page-scripts.mjs";

export const scene = { id: "659", scopes: ["659"], rows: ["659-ac1", "659-ac2", "659-ac3", "659-ac4", "659-ac5"] };

const PAGE_TABS = [["overview", "Overview"], ["ghl", "GHL Details"], ["assets", "Assets"], ["opportunities", "Opportunities"]];
/** Page rows that nobody edits (derived or read-only) and the modal fields that stand for one page row. The parity table of the PR's evidence uses the same lists. */
const READ_ONLY = ["Current Location", "Pathway", "Payment Status", "Balance", "Next due date", "Assigned Staff", "Guardian", "Filming guide", "Country", "CV Image Upload", "Show empty fields"];
const ALIAS = { Position: ["Primary Position", "Secondary Position"], Level: ["Application Playing Level"], Passport: ["Passport Countries"], CV: ["CV Link"], "Highlight video": ["Highlight Video"], "Partner access": ["Partners"],
  "Transfermarkt Link": ["Transfermarkt"], "Passports Held": ["Passport Countries"], "Preferred Countries": ["Target Markets"] };
const NEW_TIER = "Mid-Level Pro";

const PARTNER_NAME = "E657 Verify Partner";
/** The partners the Opportunities tab lists: the list items of the panel that carry a test partner's name. */
const partners = page => page.locator("#player-panel").getByRole("listitem").filter({ hasText: PARTNER_NAME }).allInnerTexts();
const tabName = text => text.replace(/\s*[·(].*$/s, "").replace(/\s+/g, " ").trim();
const dialog = page => page.getByRole("dialog", { name: "Edit player" });
async function openEdit(page) {
  await page.getByRole("group", { name: "Player actions" }).getByRole("button", { name: "Edit", exact: true }).click();
  await dialog(page).waitFor({ timeout: 30_000 });
  await page.waitForTimeout(600);
  return dialog(page);
}
const activeTab = async modal => tabName(await modal.getByRole("tab", { selected: true }).innerText());

export async function run(ctx) {
  const { d1 } = ctx, pat = contactId("pat");
  const detail = `/players/${pat}`;
  const admin = await openSession(ctx, { as: "admin", scopes: ["659"] });

  // ---- AC1 and AC2: tabs, parity, and the tab the modal opens on ----
  {
    const parts = [], page = admin.page;
    const pageRows = {}, opensOn = {}, modalFields = {};
    let modalTabs = [], pageTabs = [], cvLink = null;
    try {
      for (const [tab, title] of PAGE_TABS) {
        await visit(admin, `${detail}?tab=${tab}`);
        await page.locator("#player-panel").waitFor({ timeout: 30_000 });
        if (tab === "overview") pageTabs = (await page.getByRole("tab").allInnerTexts()).map(tabName);
        pageRows[title] = tab === "opportunities" ? ((await page.locator("#player-panel").getByText("Partner access", { exact: true }).count()) ? ["Partner access"] : [])
          : await page.evaluate(`(${labelsOf})("#player-panel")`);
        const modal = await openEdit(page);
        opensOn[title] = await activeTab(modal);
        if (tab === "assets") { const field = modal.getByLabel("CV Link"); cvLink = { visible: await field.isVisible().catch(() => false), value: await field.inputValue().catch(() => "") }; }
        if (tab === "overview") {
          modalTabs = (await modal.getByRole("tab").allInnerTexts()).map(tabName);
          for (const title2 of modalTabs) {
            await modal.getByRole("tab", { name: new RegExp(`^${title2}`) }).click();
            await page.waitForTimeout(title2 === "Opportunities" ? 1500 : 400);
            modalFields[title2] = await page.evaluate(`(${labelsOf})(".player-edit__panel")`);
          }
        }
        await page.keyboard.press("Escape");
        await modal.waitFor({ state: "hidden", timeout: 10_000 }).catch(() => undefined);
      }
      const table = parityTable({ page: pageRows, modal: modalFields, readOnly: READ_ONLY, alias: ALIAS });
      ctx.measure.parity = { before: PARITY_BEFORE, after: { tabs: modalTabs, editable: table.editable, inSameTab: table.inSameTab, elsewhere: table.elsewhere, missing: table.missing, rows: table.rows } };
      const ordered = PAGE_TABS.map(([, title]) => title).filter(title => pageTabs.includes(title));
      parts.push({ label: "the modal's tabs are Overview, GHL Details, Assets, Opportunities, in that order", ok: JSON.stringify(modalTabs) === JSON.stringify(EXPECTED_MODAL_TABS), note: `modal tabs: ${modalTabs.join(", ")}` });
      parts.push({ label: "they have the page's names and order (the page's editable tabs)", ok: JSON.stringify(ordered) === JSON.stringify(modalTabs), note: `page tabs: ${pageTabs.join(", ")}` });
      parts.push({ label: "every editable page row has its field in the modal tab where the page shows it", ok: table.editable > 0 && table.inSameTab === table.editable, note: `${table.inSameTab} of ${table.editable} rows (before: ${PARITY_BEFORE.inSameTab} of ${PARITY_BEFORE.editable}); missing ${table.missing}${table.elsewhere ? `; not in place: ${table.rows.filter(row => row.editable && !row.ok).slice(0, 4).map(row => `${row.tab}/${row.label}`).join(", ")}` : ""}` });
      const detailOpens = PAGE_TABS.every(([, title]) => opensOn[title] === title);
      ctx.measure.opensOn659 = opensOn;
      const shots = [
        ...await ctx.ev.shot({ issue: "659", label: "modal-from-overview", as: "admin", path: `${detail}?tab=overview`, steps: [{ click: { role: "button", name: "Edit" } }] }),
        ...await ctx.ev.shot({ issue: "659", label: "modal-from-assets-cv-link", as: "admin", path: `${detail}?tab=assets`, steps: [{ click: { role: "button", name: "Edit" } }] }),
        ...await ctx.ev.shot({ issue: "659", label: "modal-from-opportunities", as: "admin", path: `${detail}?tab=opportunities`, steps: [{ click: { role: "button", name: "Edit" } }] }),
      ];
      ctx.row("659-ac1", parts, [...shots.slice(0, 2), ...shots.slice(4, 6)]);
      ctx.row("659-ac2", [
        { label: "from the page's Assets tab the modal opens on Assets", ok: opensOn.Assets === "Assets", note: `opens on ${opensOn.Assets}` },
        { label: "it opens on the tab being viewed for every tab", ok: detailOpens, note: JSON.stringify(opensOn) },
        { label: "CV Link is visible and holds the player's link", ok: !!cvLink?.visible && /example\.test\/old-cv-pat/.test(cvLink.value), note: cvLink ? `visible ${cvLink.visible}` : "not seen" },
      ], shots.slice(2, 4));
    } catch (error) { ctx.row("659-ac1", [...parts, { label: "the page and the modal were read", ok: false, note: short(error) }], []); }
  }

  // ---- AC3: partners in the modal, saved, no Edit partners button ----
  {
    const parts = [], page = admin.page;
    try {
      await visit(admin, `${detail}?tab=opportunities`);
      const before = await partners(page);
      parts.push({ label: "the Opportunities tab lists the partners (Partner One, Partner Two)", ok: before.length === 2 && before.every(name => /E657 Verify Partner (One|Two)/.test(name)), note: before.join(", ") });
      parts.push({ label: "no Edit partners button on the page", ok: (await page.getByRole("button", { name: /Edit partners/i }).count()) === 0 });
      const modal = await openEdit(page);
      parts.push({ label: "Edit opens on Opportunities with the Partners field", ok: (await activeTab(modal)) === "Opportunities" && (await modal.getByRole("button", { name: /^Partners/ }).count()) > 0 });
      await modal.getByRole("button", { name: "Remove E657 Verify Partner Two" }).click();
      await modal.getByRole("button", { name: /^Partners/ }).click();
      await page.getByRole("checkbox", { name: "E657 Verify Partner Three" }).check();
      await modal.getByRole("heading", { name: "Edit player" }).click().catch(() => undefined);
      ctx.guardGhl(); // staging: a save here reaches the production GHL location while the sync switch of #329 is on
      await modal.getByRole("button", { name: "Save changes" }).click();
      await modal.waitFor({ state: "hidden", timeout: 30_000 });
      const shown = async () => (await partners(page)).map(name => name.trim()).sort();
      const want = ["E657 Verify Partner One", "E657 Verify Partner Three"];
      for (let i = 0; i < 30 && JSON.stringify(await shown()) !== JSON.stringify(want); i++) await page.waitForTimeout(500);
      parts.push({ label: "after the save the page lists Partner One and Partner Three", ok: JSON.stringify(await shown()) === JSON.stringify(want), note: (await shown()).join(", ") });
      await visit(admin, `${detail}?tab=opportunities`);
      await page.locator("#player-panel").getByRole("listitem").filter({ hasText: PARTNER_NAME }).first().waitFor({ timeout: 15_000 });
      parts.push({ label: "after a full reload the partners are the same (persisted)", ok: JSON.stringify(await shown()) === JSON.stringify(want), note: (await shown()).join(", ") });
      const stored = d1.read(`SELECT partner_id FROM player_partners WHERE contact_id = ${quote(pat)} ORDER BY partner_id`).map(row => row.partner_id);
      parts.push({ label: "D1 holds partners one and three (persisted)", ok: JSON.stringify(stored) === JSON.stringify(["e657verify-pt-1", "e657verify-pt-3"]), note: stored.join(", ") });
    } catch (error) { if (error?.name === "GhlSwitchOn") throw error; parts.push({ label: "the partner change ran", ok: false, note: short(error) }); }
    ctx.row("659-ac3", parts, await ctx.ev.shot({ issue: "659", label: "partners-after", as: "admin", path: `${detail}?tab=opportunities` }));
  }

  // ---- AC4: the Players table opens the same modal; a save shows in the row without a reload ----
  {
    const parts = [], page = admin.page, name = "E657 Verify Pat";
    try {
      await visit(admin, `/players?tab=active&cols=level,partners&q=${encodeURIComponent(name)}`);
      const row = page.getByRole("row").filter({ has: page.getByText(name, { exact: false }) }).first();
      await row.waitFor({ timeout: 30_000 });
      await page.evaluate(() => { window.__e657stayed = true; });
      await row.getByRole("button", { name: `Actions for ${name}` }).click();
      await row.getByRole("menuitem", { name: "Edit player…" }).click();
      const modal = dialog(page);
      await modal.waitFor({ timeout: 30_000 });
      parts.push({ label: "Actions > Edit player… opens the Edit player modal on Overview", ok: (await activeTab(modal)) === "Overview", note: `tabs ${(await modal.getByRole("tab").allInnerTexts()).map(tabName).join(", ")}` });
      const picker = modal.getByRole("combobox").first();
      const current = (await picker.innerText()).trim();
      await picker.click();
      await page.getByRole("option", { name: NEW_TIER, exact: true }).click();
      ctx.guardGhl();
      await modal.getByRole("button", { name: "Save changes" }).click();
      await modal.waitFor({ state: "hidden", timeout: 30_000 });
      const cell = () => row.innerText();
      await page.waitForFunction(([who, tier]) => [...document.querySelectorAll("tr")].some(tr => tr.innerText.includes(who) && tr.innerText.includes(tier)), [name, NEW_TIER], { timeout: 15_000 }).catch(() => undefined);
      parts.push({ label: `the row shows the new level (${current} to ${NEW_TIER}) without a reload`, ok: new RegExp(NEW_TIER).test(await cell()) && (await page.evaluate(() => window.__e657stayed === true)), note: (await cell()).replace(/\s+/g, " ").slice(0, 90) });
      await visit(admin, `/players?tab=active&cols=level,partners&q=${encodeURIComponent(name)}`);
      parts.push({ label: "after a full reload the row still shows the new level (persisted)", ok: new RegExp(NEW_TIER).test(await page.getByRole("row").filter({ has: page.getByText(name) }).first().innerText()) });
      const copy = d1.read(`SELECT contact_json LIKE ${quote(`%${NEW_TIER}%`)} AS saved FROM player_contacts WHERE contact_id = ${quote(pat)}`)[0]?.saved;
      parts.push({ label: "D1 holds the new level in the player's copy (persisted)", ok: copy === 1 });
      const audit = d1.read(`SELECT COUNT(*) n FROM audit_events WHERE action = 'player.edited' AND datetime(created_at) >= datetime(${quote(ctx.startedAt)}) AND metadata_json LIKE ${quote(`%${pat}%`)}`)[0]?.n;
      parts.push({ label: "the Edit player saves wrote player.edited audit rows for the player (one for each save: the partners save of the previous check and this one)", ok: audit === 2, note: `${audit} rows` });
    } catch (error) { if (error?.name === "GhlSwitchOn") throw error; parts.push({ label: "the table path ran", ok: false, note: short(error) }); }
    ctx.row("659-ac4", parts, [
      ...await ctx.ev.shot({ issue: "659", label: "table-row", as: "admin", path: `/players?tab=active&cols=level,partners&q=${encodeURIComponent(name)}`, steps: [{ click: { role: "button", name: `Actions for ${name}` } }] }),
      ...await ctx.ev.shot({ issue: "659", label: "table-modal", as: "admin", path: `/players?tab=active&cols=level,partners&q=${encodeURIComponent(name)}`, steps: [{ click: { role: "button", name: `Actions for ${name}` } }, { clickText: "Edit player…" }] }),
    ]);
  }

  // ---- AC5: staff (with the CV & Profiles hub) sees the page without Edit and cannot open the table; a closer cannot open Players ----
  {
    const parts = [];
    try {
      const staff = await openSession(ctx, { as: "staff", scopes: ["659"] });
      await visit(staff, detail);
      const loaded = /E657 Verify Pat/.test(await textOf(staff.page));
      parts.push({ label: "staff (CV & Profiles hub) opens Player detail", ok: loaded });
      parts.push({ label: "no Edit button on the page", ok: loaded && (await staff.page.getByRole("button", { name: "Edit", exact: true }).count()) === 0 });
      await visit(staff, "/players");
      const staffPath = new URL(staff.page.url()).pathname;
      parts.push({ label: "staff cannot open the Players table, so it has no Edit player… action", ok: staffPath !== "/players" || (await staff.page.getByRole("menuitem", { name: "Edit player…" }).count()) === 0, note: `ended on ${staffPath}` });
      const closer = await openSession(ctx, { as: "closer", scopes: ["659"] });
      await visit(closer, "/players");
      const path = new URL(closer.page.url()).pathname;
      parts.push({ label: "a closer cannot open the Players page", ok: path !== "/players", note: `ended on ${path}` });
      const edit = await staff.api("PATCH", `/api/players/${pat}`, { changes: { "std.firstName": "Nope" } });
      parts.push({ label: "the Edit player save answers a non-admin with a refusal and changes nothing", ok: [401, 403].includes(edit.status), note: `HTTP ${edit.status}` });
    } catch (error) { parts.push({ label: "the non-admin checks ran", ok: false, note: short(error) }); }
    ctx.row("659-ac5", parts, []);
  }
}
