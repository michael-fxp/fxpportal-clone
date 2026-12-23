import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { maskBankValue, maskSensitiveText, maskTokens } from "../scripts/mask";
import { deviceOf, DEVICES, FRAME_COUNT, ROLES, roleFlow, SEQUENCE, shotPath, STEP_COUNT, STEP_NUMBERS, stepRole, type Device, type Role } from "../scripts/sequence";
import { OVERVIEW_TITLE, STEP_CONTENT } from "../scripts/deck-content";
import { overviewLinks, renderDeck } from "../scripts/sequence-html";
import { DECK_FONTS } from "../scripts/build";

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

  it("has the overview swimlane slide first, then the flow by role, followed by one slide per step in order", () => {
    assert.equal(sections.length, STEP_COUNT + 2, `Expected ${STEP_COUNT + 2} slides (overview, flow by role, ${STEP_COUNT} steps), found ${sections.length}`);
    assert.match(sections[0], /data-slide="overview"/);
    for (const role of Object.values(ROLES)) assert.match(sections[0], new RegExp(`>${role.label}<`), `Overview slide must include the ${role.label} lane`);
    assert.match(sections[1], /data-slide="flow"/);
    STEP_NUMBERS.forEach((step, i) => {
      assert.match(sections[i + 2], new RegExp(`id="step-${step}" data-step="${step}"`), `Slide ${i + 3} must be step ${step}`);
    });
  });

  it("is an onboarding flow of 10 to 14 steps and 20 to 35 frames, with the four roles the user named", () => {
    assert.ok(STEP_COUNT >= 10 && STEP_COUNT <= 14, `${STEP_COUNT} steps`);
    assert.ok(FRAME_COUNT >= 20 && FRAME_COUNT <= 35, `${FRAME_COUNT} frames`);
    assert.deepEqual(Object.keys(ROLES), ["closer", "player", "admin", "funds_approver"]);
    assert.equal(ROLES.funds_approver.label, "Funds Approver");
    for (const role of Object.keys(ROLES) as Role[]) assert.ok(roleFlow(role).length > 0, `${role} has no frames`);
    assert.deepEqual(Object.keys(STEP_CONTENT).map(Number), STEP_NUMBERS, "Every step has its words in deck-content.ts");
  });

  it("the overview is a minimal swimlane: title only, one lane per role, step cards linking to their slides, and the handoff connector layer", () => {
    const overview = sections[0];
    assert.match(overview, new RegExp(`<h1 class="slide-title">${OVERVIEW_TITLE}</h1>`));
    assert.doesNotMatch(overview, /slide-eyebrow|slide-subtitle|swim-cols-head/, "Overview header must stay minimal, with no step header strip");
    assert.deepEqual([...overview.matchAll(/class="swim-lane" data-lane="([a-z_]+)"/g)].map(match => match[1]), Object.keys(ROLES));
    const nodes = [...overview.matchAll(/<a class="swim-node swim-node--(primary|secondary)" href="#\/step-(\d+)" data-step="(\d+)" data-lane="([a-z_]+)"/g)];
    assert.equal(nodes.length, STEP_COUNT, "One card for each step");
    for (const [, , href, step, lane] of nodes) {
      assert.equal(href, step, "A step card must jump to its own slide");
      assert.equal(lane, stepRole(Number(step)), "A step card sits in its role's lane");
    }
    assert.deepEqual(nodes.map(match => Number(match[2])).sort((a, b) => a - b), STEP_NUMBERS, "Every step has a card");
    assert.match(overview, /<svg id="handoff-connectors"/);
    assert.match(overview, /<kbd>Esc<\/kbd> Slide grid/);
    assert.match(themeCss, /\.role-chip\s*\{[^}]*text-transform:\s*uppercase/, "Lane names are Title Case in HTML and uppercase in CSS");
    assert.equal(overviewLinks().length, STEP_COUNT - 1, "A handoff link from each step to the next");
    assert.match(html, /\[2, "closer", 3, "closer", "bottom"\]/);
  });

  it("the flow slide has one tab per role, each with that role's screens across the whole flow in step order", () => {
    const flow = sections[1];
    const roles = Object.keys(ROLES) as Role[];
    assert.deepEqual([...flow.matchAll(/role="tab" id="flow-tab-([a-z_]+)"/g)].map(match => match[1]), roles);
    for (const role of roles) {
      const panel = flow.match(new RegExp(`data-role-panel="${role}"[\\s\\S]*?(?=<div class="flow-panel|<!-- /flow)`));
      assert.ok(panel, `Flow slide missing the ${role} panel`);
      const srcs = [...panel[0].matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)].map(match => match[1]);
      assert.deepEqual(srcs, roleFlow(role).map(({ step, index, frame }) => shotPath(step, index, frame)), `${role} flow out of order`);
      assert.ok(srcs.length > 0, `${role} flow is empty`);
      const steps = roleFlow(role).map(entry => entry.step);
      assert.deepEqual(steps, [...steps].sort((a, b) => a - b), `${role} flow must follow the step order`);
    }
    assert.ok(roleFlow("player").every(({ frame }) => deviceOf(frame) === "mobile"), "Player screens are mobile");
    for (const role of ["closer", "admin", "funds_approver"] as Role[]) {
      assert.ok(roleFlow(role).every(({ frame }) => deviceOf(frame) === "web"), `${role} screens are web`);
    }
    const notes = flow.match(/<aside\s+class="notes">([\s\S]*?)<\/aside>/i);
    assert.ok(notes && notes[1].trim().length >= 40, "Flow slide missing speaker notes");
  });

  it("every <img> in index.html exists in shots/ and is a valid PNG", () => {
    const imgs = [...html.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/gi)].map(match => match[1]);
    const expected = FRAME_COUNT + (Object.keys(ROLES) as Role[]).reduce((sum, role) => sum + roleFlow(role).length, 0);
    assert.equal(imgs.length, expected, `Expected ${expected} images (every step frame, plus each role's flow), found ${imgs.length}`);
    const pngMagic = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    for (const src of imgs) {
      assert.match(src, /^shots\/(web|mobile)\/[^/]+\.png$/, `Image src "${src}" must live under shots/web or shots/mobile`);
      const fullPath = path.join(PKG_ROOT, src);
      assert.equal(existsSync(fullPath), true, `Missing screenshot file: ${src}`);
      const bytes = readFileSync(fullPath);
      assert.ok(bytes.subarray(0, 8).equals(pngMagic), `${src} is not a valid PNG`);
    }
  });

  it("every step <section> has screenshot, role chip, Trigger, Next state, mini swimlane, and speaker notes", () => {
    STEP_NUMBERS.forEach((step, i) => {
      const section = sections[i + 2];
      const srcs = [...section.matchAll(/<img\b[^>]*\bsrc="([^"]+)"/g)].map(match => match[1]);
      assert.deepEqual(srcs, SEQUENCE[step].map((frame, index) => shotPath(step, index, frame)), `Step ${step} screens missing or out of order`);
      assert.match(section, new RegExp(`class="role-chip role-chip--${stepRole(step)}"`), `Step ${step} missing its role chip`);
      assert.match(section, />Trigger</, `Step ${step} missing Trigger label`);
      assert.match(section, />Next state</, `Step ${step} missing Next state label`);
      assert.match(section, /class="mini-swim"/, `Step ${step} missing mini swimlane`);
      assert.match(section, /mini-swim__cell--current/, `Step ${step} missing highlighted current step in mini swimlane`);
      const noteMatch = section.match(/<aside\s+class="notes">([\s\S]*?)<\/aside>/i);
      assert.ok(noteMatch && noteMatch[1].trim().length >= 40, `Step ${step} missing non-empty <aside class="notes">`);
    });
    const overviewNotes = sections[0].match(/<aside\s+class="notes">([\s\S]*?)<\/aside>/i);
    assert.ok(overviewNotes && overviewNotes[1].trim().length >= 40, "Overview slide missing speaker notes");
  });

  it("index.html is the deck sequence.ts and deck-content.ts describe (run pnpm run sequence after editing them)", () => {
    assert.equal(renderDeck(html), html);
  });

  it("shows every mobile screen in an iPhone 11 frame at 414 x 896", () => {
    assert.deepEqual(DEVICES.mobile.viewport, { width: 414, height: 896 });
    const mobileFrames = (html.match(/class="seq__frame seq__frame--mobile"/g) ?? []).length;
    assert.ok(mobileFrames > 0);
    assert.equal((html.match(/<div class="iphone">/g) ?? []).length, mobileFrames, "Every mobile frame needs an iPhone frame");
    assert.match(themeCss, /\.iphone\s*\{[^}]*aspect-ratio:\s*450 \/ 932/);
    assert.match(themeCss, /\.iphone__screen::before\s*\{/, "iPhone 11 notch");
  });

  it("shows a long full-page shot in its frame: the frame scrolls and a click opens it full size", () => {
    assert.match(themeCss, /\.seq__scroll\s*\{[^}]*overflow-y:\s*auto/, "A tall browser-frame shot scrolls inside its frame");
    assert.match(themeCss, /\.seq--mobile \.seq__scroll\s*\{[^}]*flex:\s*1/, "A tall phone shot fills the phone's screen and scrolls inside it");
    assert.match(html, /class="seq__scroll" href="shots\/(web|mobile)\/[^"]+" target="_blank"/, "Every shot links to its full-size file");
  });

  it("has the screen modal: a labelled, scrollable dialog with previous, next and close", () => {
    assert.match(html, /<dialog class="shot-modal" aria-labelledby="shot-modal-title">/);
    assert.match(html, /id="shot-modal-title"/);
    assert.match(html, /class="shot-modal__scroll"/);
    for (const action of ["prev", "next", "close"]) assert.match(html, new RegExp(`data-shot="${action}"`), `Modal missing ${action} button`);
    assert.match(themeCss, /\.shot-modal__scroll\s*\{[^}]*overflow-y:\s*auto/, "Modal image area must scroll");
  });

  it("every shot in shots/ is used by the deck", () => {
    for (const device of Object.keys(DEVICES) as Device[]) {
      const files = readdirSync(path.join(SHOTS_DIR, device)).filter(name => name.endsWith(".png"));
      for (const name of files) assert.match(html, new RegExp(`src="shots/${device}/${name.replace(".", "\\.")}"`), `Unused shot: shots/${device}/${name}`);
    }
  });

  it("uses the portal's fonts, Geist and Geist Mono, from local files", () => {
    for (const family of ["Geist", "Geist Mono"]) {
      assert.match(themeCss, new RegExp(`@font-face\\s*\\{[^}]*font-family:\\s*"${family}"`), `theme.css must load ${family}`);
    }
    for (const file of DECK_FONTS) {
      assert.match(themeCss, new RegExp(`url\\("fonts/${file.replace(".", "\\.")}"\\)`), `theme.css must load fonts/${file}`);
      assert.equal(existsSync(path.join(PKG_ROOT, "node_modules", "geist", "dist", "fonts", file)), true, `Missing font file ${file}`);
    }
    assert.match(themeCss, /--font:\s*"Geist",/);
    assert.match(themeCss, /--font-mono:\s*"Geist Mono",/);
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
