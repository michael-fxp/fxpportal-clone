import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { maskDemoEmail } from "../scripts/mask";
import { assertReadOnlySql, assertStagingHealth, assertStagingUrl, demoPlayerEmail, parseEnvFile, STAGING_URL } from "../scripts/staging-lib";

describe("capture-staging safety checks", () => {
  it("accepts only the staging portal over https", () => {
    assert.equal(assertStagingUrl(STAGING_URL).hostname, "portal-staging.futxperform1.workers.dev");
    assert.equal(assertStagingUrl(`${STAGING_URL}/`).hostname, "portal-staging.futxperform1.workers.dev");
    for (const url of [
      "https://portal.futxperform.com",
      "https://portal.futxperform1.workers.dev",
      "http://portal-staging.futxperform1.workers.dev",
      "https://portal-staging.futxperform1.workers.dev:8443",
      "https://portal-staging.futxperform1.workers.dev.evil.example",
      "https://evil.example/portal-staging.futxperform1.workers.dev",
      "http://localhost:3000",
      "not a url",
    ]) {
      assert.throws(() => assertStagingUrl(url), /Refusing|Invalid/, url);
    }
  });

  it("needs /api/health to report environment staging and ready", () => {
    assert.deepEqual(assertStagingHealth({ ready: true, environment: "staging", version: "0.220.1" }), { version: "0.220.1" });
    assert.throws(() => assertStagingHealth({ ready: true, environment: "production", version: "0.220.1" }), /not "staging"/);
    assert.throws(() => assertStagingHealth({ ready: true, version: "0.220.1" }), /not "staging"/);
    assert.throws(() => assertStagingHealth(null), /not "staging"/);
    assert.throws(() => assertStagingHealth({ ready: false, environment: "staging" }), /not ready/);
  });

  it("lets the D1 helper run one read-only statement and nothing else", () => {
    assert.equal(assertReadOnlySql("SELECT 1"), "SELECT 1");
    assert.equal(assertReadOnlySql("  select key from portal_settings where key = 'x'"), "  select key from portal_settings where key = 'x'");
    assert.equal(assertReadOnlySql("WITH a AS (SELECT 1) SELECT * FROM a"), "WITH a AS (SELECT 1) SELECT * FROM a");
    for (const sql of ["DELETE FROM account", "UPDATE account SET role = 'admin'", "INSERT INTO account VALUES (1)", "DROP TABLE account", "SELECT 1; DELETE FROM account", ""]) {
      assert.throws(() => assertReadOnlySql(sql), /read-only/, sql);
    }
  });

  it("reads KEY=value env lines without quotes", () => {
    assert.deepEqual(parseEnvFile('# comment\nA=1\nB="two words"\nC=\'x\'\nnot a line\nD_E=a=b'), { A: "1", B: "two words", C: "x", D_E: "a=b" });
  });

  it("names the demo player by run and shows it as an @example.test address", () => {
    assert.equal(demoPlayerEmail(2), "chpecson+demoslide2@gmail.com");
    assert.equal(maskDemoEmail("Mail chpecson+demoslide12@gmail.com now"), "Mail mateo.demoslide@example.test now");
    assert.equal(maskDemoEmail("%7B%22email%22%3A%22chpecson%2Bdemoslide1%40gmail.com%22%7D"), "%7B%22email%22%3A%22mateo.demoslide@example.test%22%7D");
    assert.equal(maskDemoEmail("someone@gmail.com"), "someone@gmail.com");
  });
});
