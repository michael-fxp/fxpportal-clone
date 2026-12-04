import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { maskBankValue, maskSensitiveText, maskTokens } from "../scripts/mask";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(HERE, "..");
const INDEX_PATH = path.join(PKG_ROOT, "index.html");
const THEME_PATH = path.join(PKG_ROOT, "theme.css");
const SHOTS_DIR = path.join(PKG_ROOT, "shots");

const html = readFileSync(INDEX_PATH, "utf8");
const themeCss = readFileSync(THEME_PATH, "utf8");

function extractSections(doc: string): string[] {
  const matches = doc.match(/<section\b[\s\S]*?<\/section>/gi);
  return matches ?? [];
}

describe("demo-slides deck integrity (issue #418)", () => {
  const sections = extractSections(html);

  it("has the overview swimlane slide first, followed by 12 step slides in order", () => {
    assert.equal(sections.length, 13, `Expected 13 slides (1 overview + 12 steps), found ${sections.length}`);
    assert.match(sections[0], /data-slide="overview"/);
    for (const lane of ["Player", "Closer", "Admin", "Editor", "System"]) {
      assert.match(sections[0], new RegExp(`>${lane}<`), `Overview slide must include ${lane} lane`);
    }
    for (let step = 1; step <= 12; step++) {
      assert.match(sections[step], new RegExp(`data-step="${step}"`), `Slide ${step + 1} must be step ${step}`);
    }
  });

  it("every <img> in index.html exists in shots/ and is a valid PNG", () => {
    const imgs = [...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)].map(match => match[1]);
    assert.ok(imgs.length >= 12, `Expected at least 12 images, found ${imgs.length}`);
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const src of imgs) {
      assert.match(src, /^shots\/[^/]+\.png$/, `Image src "${src}" must live under shots/*.png`);
      const fullPath = path.join(SHOTS_DIR, path.basename(src));
      assert.equal(existsSync(fullPath), true, `Missing screenshot file: ${src}`);
      const bytes = readFileSync(fullPath);
      assert.ok(bytes.subarray(0, 8).equals(pngMagic), `${src} is not a valid PNG`);
    }
  });

  it("every step <section> has screenshot, role chip, Trigger, Next state, mini swimlane, and speaker notes", () => {
    for (let step = 1; step <= 12; step++) {
      const section = sections[step];
      assert.match(section, /<img\b[^>]*src="shots\//i, `Step ${step} missing screenshot <img>`);
      assert.match(section, /class="role-chip role-chip--(player|closer|admin|editor|system)"/, `Step ${step} missing role chip`);
      assert.match(section, />Trigger</, `Step ${step} missing Trigger label`);
      assert.match(section, />Next state</, `Step ${step} missing Next state label`);
      assert.match(section, /class="mini-swim"/, `Step ${step} missing mini swimlane`);
      assert.match(section, /mini-swim__cell--current/, `Step ${step} missing highlighted current step in mini swimlane`);
      const noteMatch = section.match(/<aside\s+class="notes">([\s\S]*?)<\/aside>/i);
      assert.ok(noteMatch && noteMatch[1].trim().length >= 40, `Step ${step} missing non-empty <aside class="notes">`);
    }
    const overviewNotes = sections[0].match(/<aside\s+class="notes">([\s\S]*?)<\/aside>/i);
    assert.ok(overviewNotes && overviewNotes[1].trim().length >= 40, "Overview slide missing speaker notes");
  });

  it("contains no email address outside @example.test in index.html", () => {
    const emails = html.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) ?? [];
    const disallowed = emails.filter(email => !email.toLowerCase().endsWith("@example.test"));
    assert.deepEqual(disallowed, [], `Found disallowed email(s) in index.html: ${disallowed.join(", ")}`);
  });

  it("loads only local reveal.js assets with no external CDN URLs so dist works offline", () => {
    assert.doesNotMatch(html, /https?:\/\//i, "index.html must not depend on external URLs");
    assert.doesNotMatch(themeCss, /https?:\/\//i, "theme.css must not depend on external URLs");
    assert.match(html, /src="reveal\/reveal\.js"/);
    assert.match(html, /src="reveal\/plugin\/notes\.js"/);
  });
});

describe("screenshot masking helpers", () => {
  it("masks IBANs, routing/sort codes, and test BICs without mangling brand names", () => {
    assert.equal(maskBankValue("DE00 0000 0000 0000 0000 00"), "DE00 •••• •••• •••• 0000");
    assert.equal(maskBankValue("00-00-00"), "••-••-00");
    assert.equal(maskBankValue("000000000"), "•••••0000");
    assert.equal(maskBankValue("TESTDEFFXXX"), "TEST••••XXX");
    assert.equal(maskBankValue("FUTXPERFORM"), "FUTXPERFORM");
  });

  it("masks set-password tokens in URLs and standalone hex strings", () => {
    const token = "a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90";
    assert.equal(
      maskTokens(`http://localhost:3000/accept-invite?token=${token}`),
      "http://localhost:3000/accept-invite?token=••••••••••••••••",
    );
    assert.equal(maskSensitiveText(`Token ${token} for DE00 1234 5678 9012 3456 78`), "Token •••••••••••••••• for DE00 •••• •••• •••• 5678");
  });
});
