import assert from "node:assert/strict";
import test from "node:test";
import * as React from "react";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { clubCardData } from "../src/lib/club-card";
import { nationalityOf } from "../src/lib/player-detail";
import { regionOf } from "../src/lib/regions";
import { DraftCvPreview } from "../src/components/unpaid-home";
import { portalPreviews } from "../src/lib/portal-preview";
import { unpaidHome } from "../src/server/unpaid-home";
import { seedPlayerSql, seedSettingsSql, seedSubmissionId } from "../src/server/payment-flow-seed";
import { openPortalDb } from "./portal-db";

/*
 * Issue #658: the Onboard Player form has no Nationality field. The draft CV and the Me card take the nationality from the first passport country; with no passport the fact
 * is left out. A `profile_json.nationality` stored by an older plan still loads, is never read and is never deleted.
 */
Object.assign(globalThis, { React });
const NOW = Date.parse("2026-11-18T02:00:00Z");

test("nationalityOf: the first passport country with its flag code; unknown answers skipped; null with no passport", () => {
  assert.deepEqual(nationalityOf(["Nigeria", "Ireland"]), { code: "ng", name: "Nigeria" });
  assert.deepEqual(nationalityOf(["NG", "IE"]), { code: "ng", name: "Nigeria" });
  assert.deepEqual(nationalityOf(["Atlantis", "Ireland"]), { code: "ie", name: "Ireland" }, "an answer that names no country is skipped");
  assert.equal(nationalityOf(["Atlantis"]), null);
  assert.equal(nationalityOf([]), null);
});

test("DraftCvPreview: the Nationality fact is shown with a passport and left out, with no empty row, without one", () => {
  const cv = { name: "Sam Player", position: "Striker", level: "Semi Pro" };
  const withPassport = renderToStaticMarkup(createElement(DraftCvPreview, { cv: { ...cv, nationality: "Nigeria" } }));
  assert.match(withPassport, /<dt>Nationality<\/dt><dd>Nigeria<\/dd>/);
  const without = renderToStaticMarkup(createElement(DraftCvPreview, { cv: { ...cv, nationality: null } }));
  assert.ok(!without.includes("Nationality"), "no Nationality label");
  assert.match(without, /<dt>Position<\/dt><dd>Striker<\/dd>/);
  assert.match(without, /<dt>Level<\/dt><dd>Semi Pro<\/dd>/);
});

test("the unpaid home: nationality from the first passport, not a stored nationality; none without a passport; the stored value stays in the row", async () => {
  const { proxy, database } = await openPortalDb();
  try {
    const run = (sql: string) => database.batch(sql.split(";\n").map(statement => statement.trim()).filter(Boolean).map(statement => database.prepare(statement)));
    await run(seedSettingsSql("2026-11-20T00:00:00Z"));
    await run(seedPlayerSql("awaiting_payment", { passwordHash: "hash", now: "2026-11-20T00:00:00Z", offerExpiresOn: "2026-11-30" }));
    const id = seedSubmissionId("awaiting_payment"), account = "seed-pay-awaiting_payment";
    const read = async (profile: string | null) => {
      await database.prepare("UPDATE payment_plans SET profile_json = ? WHERE submission_id = ?").bind(profile, id).run();
      return unpaidHome({ database, zone: "UTC", now: () => NOW }, { id: account, name: "Pay awaiting" }, { positions: [], passports: [], passportRegion: "" });
    };
    const legacy = JSON.stringify({ nationality: "American", passports: "Nigeria, Ireland", positions: ["CM"], dateOfBirth: "2004-01-02" });
    const first = await read(legacy);
    assert.equal(first.cv.nationality, "Nigeria", "the first passport, not the stored American and not both countries");
    assert.equal(first.own?.nationalityCode, "ng");
    assert.deepEqual(first.own?.passport.countries.map(country => country.code), ["ng", "ie"]);
    assert.deepEqual(portalPreviews(first, null, "/pay", { zone: "UTC", nowMs: NOW }).me.nationality, { name: "Nigeria", code: "ng" }, "the Me card's flag");
    const stored = await database.prepare("SELECT profile_json FROM payment_plans WHERE submission_id = ?").bind(id).first<{ profile_json: string }>();
    assert.equal(stored?.profile_json, legacy, "reading never rewrites the stored profile");

    const none = await read(JSON.stringify({ nationality: "American", passports: "", positions: ["ST"] }));
    assert.equal(none.cv.nationality, null, "a stored nationality alone is not shown");
    assert.equal(none.own?.nationalityCode, "");
    assert.equal(portalPreviews(none, null, "/pay", { zone: "UTC", nowMs: NOW }).me.nationality, null, "no flag on the Me card");
    for (const profile of [null, "not json", JSON.stringify({ positions: ["ST"] })]) assert.equal((await read(profile)).cv.nationality, null, String(profile));
  } finally { await proxy.dispose(); }
});

test("the club card: the first passport country is the nationality; a stored nationality is not read", () => {
  const plan = (profile: object) => ({ playing_level: null, target_country: null, regions_json: null, window1_level: null, profile_json: JSON.stringify(profile) });
  const card = (profile: object) => clubCardData({ contactId: "c1", audience: "player", today: "2026-11-25", plan: plan(profile), mapping: regionOf });
  assert.deepEqual(card({ nationality: "Brazilian", passports: "Ireland, Brazil" }).nationality, { name: "Ireland", code: "ie" });
  assert.equal(card({ nationality: "Brazilian" }).nationality, null);
});

test("nationalityOf: a passport stored under its list name with \"and\" (as setup saves it) is the first country, not skipped", () => {
  assert.deepEqual(nationalityOf(["Trinidad and Tobago", "Ireland"]), { code: "tt", name: "Trinidad & Tobago" });
  assert.equal(nationalityOf(["São Tomé and Príncipe"])?.code, "st");
  for (const name of ["St. Kitts and Nevis", "St. Pierre and Miquelon", "St. Vincent and Grenadines", "Svalbard and Jan Mayen", "Turks and Caicos Islands", "Wallis and Futuna"]) {
    assert.notEqual(nationalityOf([name]), null, `${name} reads back`);
  }
});
