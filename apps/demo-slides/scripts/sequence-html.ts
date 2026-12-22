/**
 * Writes the whole deck into index.html from sequence.ts (the frames) and deck-content.ts (the words):
 * - the overview swimlane, the "flow by role" slide and one slide per step, between <!-- deck --> and <!-- /deck -->;
 * - the handoff links of the overview, between the "links" and "/links" comment markers in the script.
 * Player screens sit in an iPhone 11 frame; staff screens in a browser frame.
 * capture-staging.ts runs it after a capture; `pnpm run sequence` runs it alone. deck.test.ts checks index.html is up to date.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FLOW_NOTES, OVERVIEW_NOTES, OVERVIEW_TITLE, STEP_CONTENT } from "./deck-content";
import { deviceOf, ROLES, roleFlow, SEQUENCE, shotPath, STEP_COUNT, STEP_NUMBERS, stepRole, type Frame, type Role } from "./sequence";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const INDEX_PATH = path.resolve(HERE, "..", "index.html");

/** iPhone 11 status bar: time on the left, signal, Wi-Fi and battery on the right, the notch between them (drawn in theme.css). */
export const IPHONE_STATUS_BAR =
  '<div class="iphone__status" aria-hidden="true"><span class="iphone__time">9:41</span><span class="iphone__icons"><span class="iphone__signal"><i></i><i></i><i></i><i></i></span><span class="iphone__wifi"></span><span class="iphone__battery"></span></span></div>';

const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const ROLE_LIST = Object.keys(ROLES) as Role[];
const pad = (n: number) => String(n).padStart(2, "0");

/** One numbered screen: caption, then the full-page shot (in an iPhone 11 frame when it is a mobile screen). `label` is the number badge. */
function frameMarkup(step: number, index: number, frame: Frame, label: string, caption: string): string[] {
  const src = shotPath(step, index, frame);
  const device = deviceOf(frame);
  const link = `<a class="seq__scroll" href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="Step ${step}, screen ${index + 1}: ${escapeHtml(frame.caption)}" loading="lazy" /></a>`;
  const lines = [
    `<figure class="seq__frame seq__frame--${device}" data-step="${step}" data-device="${device}">`,
    `  <figcaption><span class="seq__num">${label}</span>${caption}</figcaption>`,
  ];
  if (device === "mobile") {
    lines.push(`  <div class="iphone">`, `    <div class="iphone__screen">`, `      ${IPHONE_STATUS_BAR}`, `      ${link}`, `    </div>`, `  </div>`);
  } else {
    lines.push(`  ${link}`);
  }
  lines.push(`</figure>`);
  return lines;
}

const arrow = `<span class="seq__arrow" aria-hidden="true">&rarr;</span>`;
const indentAll = (lines: string[], indent: string) => lines.map(line => indent + line).join("\n");

/** A step slide's screens, in order. */
export function sequenceMarkup(step: number, indent = "            "): string {
  const frames = SEQUENCE[step] ?? [];
  const lines = [`<div class="seq seq--${deviceOf(frames[0])}" data-frames="${frames.length}" aria-label="Step ${step} screens in order">`];
  frames.forEach((frame, index) => {
    if (index > 0) lines.push(`  ${arrow}`);
    lines.push(...frameMarkup(step, index, frame, String(index + 1), escapeHtml(frame.caption)).map(line => `  ${line}`));
  });
  lines.push(`</div>`);
  return indentAll(lines, indent);
}

/** The flow slide: role tabs, and one panel per role with its screens across the whole flow, labelled with their step. */
export function flowMarkup(indent = "        "): string {
  const lines = [
    `<div class="role-tabs" role="tablist" aria-label="Role">`,
    ...ROLE_LIST.map(
      (role, i) =>
        `  <button type="button" role="tab" id="flow-tab-${role}" aria-controls="flow-${role}" aria-selected="${i === 0}" data-role="${role}"><span class="role-tabs__dot role-tabs__dot--${role}"></span>${ROLES[role].label} <span class="role-tabs__count">${roleFlow(role).length}</span></button>`,
    ),
    `</div>`,
  ];
  for (const [i, role] of ROLE_LIST.entries()) {
    const entries = roleFlow(role);
    const device = ROLES[role].device;
    lines.push(
      `<div class="flow-panel seq seq--${device}" role="tabpanel" id="flow-${role}" aria-labelledby="flow-tab-${role}" data-role-panel="${role}" data-frames="${entries.length}"${i === 0 ? "" : " hidden"}>`,
    );
    entries.forEach(({ step, index, frame }, n) => {
      if (n > 0) lines.push(`  ${arrow}`);
      const caption = `<span class="seq__step">Step ${step}</span>${escapeHtml(frame.caption)}`;
      lines.push(...frameMarkup(step, index, frame, String(n + 1), caption).map(line => `  ${line}`));
    });
    lines.push(`</div>`);
  }
  return indentAll(lines, indent);
}

/** The handoff links of the overview: [from step, from lane, to step, to lane, shape], each step to the next. */
export function overviewLinks(): [number, Role, number, Role, string][] {
  const links: [number, Role, number, Role, string][] = [];
  let sameLane = 0;
  for (let i = 0; i < STEP_NUMBERS.length - 1; i++) {
    const from = STEP_NUMBERS[i], to = STEP_NUMBERS[i + 1];
    const a = stepRole(from), b = stepRole(to);
    let shape: string;
    if (a === b) shape = sameLane++ % 2 === 0 ? "top" : "bottom";
    else {
      sameLane = 0;
      shape = ROLE_LIST.indexOf(b) > ROLE_LIST.indexOf(a) ? "down" : "up";
    }
    links.push([from, a, to, b, shape]);
  }
  return links;
}

function overviewMarkup(): string {
  const lanes = ROLE_LIST.map(role => {
    const cards = STEP_NUMBERS.filter(step => stepRole(step) === role).map(
      step =>
        `<a class="swim-node swim-node--primary" href="#/step-${step}" data-step="${step}" data-lane="${role}" style="grid-column: ${step + 1}"><span class="swim-node__num">${pad(step)}</span><span class="swim-node__label">${STEP_CONTENT[step].short}</span></a>`,
    );
    return [
      `<div class="swim-lane" data-lane="${role}">`,
      `  <div class="swim-lane__role"><span class="role-chip role-chip--${role}">${ROLES[role].label}</span></div>`,
      ...cards.map(card => `  ${card}`),
      `</div>`,
    ].join("\n");
  });
  return `<section id="overview" data-slide="overview">
  <div class="slide-head slide-head--minimal">
    <h1 class="slide-title">${OVERVIEW_TITLE}</h1>
  </div>

  <div class="swimlane" id="swimlane-matrix" role="region" aria-label="Onboarding workflow swimlane: ${ROLE_LIST.length} roles across ${STEP_COUNT} steps" style="--steps: ${STEP_COUNT}">
    <!-- Handoff connectors, drawn by the script at the end from the card positions (behind the cards). -->
    <svg id="handoff-connectors" class="swimlane__connectors" aria-hidden="true" focusable="false">
      <defs>
        <marker id="conn-dot" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="4" markerHeight="4"><circle class="conn-marker" cx="4" cy="4" r="2.2" /></marker>
        <marker id="conn-dot-active" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="4.5" markerHeight="4.5"><circle class="conn-marker conn-marker--active" cx="4" cy="4" r="2.4" /></marker>
        <marker id="conn-arrow" viewBox="0 0 12 12" refX="9.2" refY="6" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path class="conn-marker" d="M 1.5 2 L 10.5 6 L 1.5 10 L 3.8 6 Z" /></marker>
        <marker id="conn-arrow-active" viewBox="0 0 12 12" refX="9.2" refY="6" markerWidth="8.5" markerHeight="8.5" orient="auto-start-reverse"><path class="conn-marker conn-marker--active" d="M 1.5 2 L 10.5 6 L 1.5 10 L 3.8 6 Z" /></marker>
      </defs>
      <g id="connector-paths"></g>
    </svg>

${indentAll(lanes.join("\n").split("\n"), "    ")}
  </div>

  <div class="deck-footer" aria-label="Keyboard shortcuts">
    <span class="deck-footer__hint"><kbd>&larr;</kbd><kbd>&rarr;</kbd> Navigate</span>
    <span class="deck-footer__hint"><kbd>S</kbd> Notes</span>
    <span class="deck-footer__hint"><kbd>Esc</kbd> Slide grid</span>
  </div>

  <aside class="notes">
${OVERVIEW_NOTES.map(line => `    ${escapeHtml(line)}`).join("\n")}
  </aside>
</section>`;
}

function flowSlideMarkup(): string {
  return `<section id="flow" data-slide="flow">
  <div class="slide-head">
    <div class="slide-head__left">
      <p class="slide-eyebrow">The whole flow by role · Steps 1 to ${STEP_COUNT}</p>
      <h2 class="slide-title">What each role sees, in order</h2>
    </div>
    <div class="slide-head__right">
      <span class="route-pill">Player on iPhone 11 · staff on web</span>
    </div>
  </div>

  <div class="flow-body">
  <!-- flow -->
${flowMarkup("  ")}
  <!-- /flow -->
  </div>

  <aside class="notes">
${FLOW_NOTES.map(line => `    ${escapeHtml(line)}`).join("\n")}
  </aside>
</section>`;
}

function miniSwimMarkup(step: number): string {
  const stepNums = STEP_NUMBERS.map(n => `<span class="mini-swim__stepnum${n === step ? " mini-swim__stepnum--current" : ""}">${n}</span>`).join("");
  const lanes = ROLE_LIST.map(lane => {
    const cells = STEP_NUMBERS.map(n => {
      const here = stepRole(n) === lane;
      const cls = here && n === step ? " mini-swim__cell--current" : here ? " mini-swim__cell--active" : "";
      return `<span class="mini-swim__cell${cls}"></span>`;
    }).join("");
    return `    <span class="mini-swim__lane">${ROLES[lane].label}</span>\n    ${cells}`;
  });
  return `  <div class="mini-swim" aria-label="Workflow position: Step ${step} of ${STEP_COUNT}" style="--steps: ${STEP_COUNT}">
    <span class="mini-swim__lane">Step</span>
    ${stepNums}
${lanes.join("\n")}
  </div>`;
}

function stepSlideMarkup(step: number): string {
  const content = STEP_CONTENT[step];
  const role = stepRole(step);
  return `<section id="step-${step}" data-step="${step}">
  <div class="slide-head">
    <div class="slide-head__left">
      <p class="slide-eyebrow">Step ${pad(step)} of ${STEP_COUNT} · ${content.phase}</p>
      <h2 class="slide-title">${content.title}</h2>
    </div>
    <div class="slide-head__right">
${content.routes.map(route => `      <span class="route-pill">${route}</span>`).join("\n")}
      <span class="role-chip role-chip--${role}">${ROLES[role].label}</span>
    </div>
  </div>

  <div class="step-body">
    <div class="shot-frame shot-frame--sequence">
      <div class="shot-frame__bar">
        <span>${content.bar}</span>
        <span>Click to enlarge</span>
      </div>
${sequenceMarkup(step, "      ")}
    </div>

    <div class="step-meta">
      <div class="meta-card">
        <p class="meta-label">Trigger</p>
        <p class="meta-value">${content.trigger}</p>
      </div>
      <div class="meta-card meta-card--highlight">
        <p class="meta-label">Next state</p>
        <p class="meta-value">${content.next}</p>
      </div>
      <div class="meta-card">
        <p class="meta-label">${content.detailLabel}</p>
        <ul class="meta-list">
${content.details.map(item => `          <li>${item}</li>`).join("\n")}
        </ul>
      </div>
      <p class="edge-hint"><strong>Speaker notes (S):</strong> ${content.edge}</p>
    </div>
  </div>

${miniSwimMarkup(step)}

  <aside class="notes">
${content.notes.map(line => `    ${line}`).join("\n")}
  </aside>
</section>`;
}

/** Everything between <!-- deck --> and <!-- /deck -->: overview, flow, then one slide per step. */
export function deckMarkup(): string {
  const slides = [overviewMarkup(), flowSlideMarkup(), ...STEP_NUMBERS.map(stepSlideMarkup)];
  return slides.map(slide => indentAll(slide.split("\n"), "      ")).join("\n\n");
}

/** The overview's LINKS array, one row per step. */
export function linksMarkup(): string {
  return overviewLinks()
    .map(([from, fromLane, to, toLane, shape], i, all) => `        [${from}, "${fromLane}", ${to}, "${toLane}", "${shape}"]${i < all.length - 1 ? "," : ""}`)
    .join("\n");
}

const between = (open: string, close: string) => new RegExp(`${open}[\\s\\S]*?${close}`);

/** index.html with the deck and the links rewritten. Throws when a marker is missing. */
export function renderDeck(html: string): string {
  const deck = between("<!-- deck -->", "<!-- /deck -->");
  if (!deck.test(html)) throw new Error("index.html has no <!-- deck --> markers");
  const links = between("/\\* links \\*/", "/\\* /links \\*/");
  if (!links.test(html)) throw new Error("index.html has no /* links */ markers");
  return html
    .replace(deck, () => `<!-- deck -->\n${deckMarkup()}\n      <!-- /deck -->`)
    .replace(links, () => `/* links */\n${linksMarkup()}\n        /* /links */`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(INDEX_PATH, renderDeck(readFileSync(INDEX_PATH, "utf8")), "utf8");
  console.log("Wrote the deck (overview, flow by role and step slides) into index.html.");
}
