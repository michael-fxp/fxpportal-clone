/**
 * Writes the screen sequences into index.html from sequence.ts:
 * - each step slide, between <!-- sequence:N --> and <!-- /sequence:N -->: that step's screens in order;
 * - the "flow by role" slide, between <!-- flow --> and <!-- /flow -->: one tab per role with that role's screens across the whole flow.
 * Player screens sit in an iPhone 11 frame; staff and System screens are web size.
 * capture.ts runs it after a capture; `pnpm run sequence` runs it alone. deck.test.ts checks index.html is up to date.
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deviceOf, ROLES, roleFlow, SEQUENCE, shotPath, type Frame, type Role } from "./sequence";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const INDEX_PATH = path.resolve(HERE, "..", "index.html");

/** iPhone 11 status bar: time on the left, signal, Wi-Fi and battery on the right, the notch between them (drawn in theme.css). */
export const IPHONE_STATUS_BAR =
  '<div class="iphone__status" aria-hidden="true"><span class="iphone__time">9:41</span><span class="iphone__icons"><span class="iphone__signal"><i></i><i></i><i></i><i></i></span><span class="iphone__wifi"></span><span class="iphone__battery"></span></span></div>';

const escapeHtml = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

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
  const roles = Object.keys(ROLES) as Role[];
  const lines = [
    `<div class="role-tabs" role="tablist" aria-label="Role">`,
    ...roles.map(
      (role, i) =>
        `  <button type="button" role="tab" id="flow-tab-${role}" aria-controls="flow-${role}" aria-selected="${i === 0}" data-role="${role}"><span class="role-tabs__dot role-tabs__dot--${role}"></span>${ROLES[role].label} <span class="role-tabs__count">${roleFlow(role).length}</span></button>`,
    ),
    `</div>`,
  ];
  for (const [i, role] of roles.entries()) {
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

const between = (open: string, close: string) => new RegExp(`<!-- ${open} -->[\\s\\S]*?<!-- ${close} -->`);

/** index.html with every generated block rewritten. Throws when a marker is missing. */
export function renderSequences(html: string): string {
  let out = html;
  for (const step of Object.keys(SEQUENCE).map(Number)) {
    const marker = between(`sequence:${step}`, `/sequence:${step}`);
    if (!marker.test(out)) throw new Error(`index.html has no <!-- sequence:${step} --> markers`);
    out = out.replace(marker, () => `<!-- sequence:${step} -->\n${sequenceMarkup(step)}\n            <!-- /sequence:${step} -->`);
  }
  const flow = between("flow", "/flow");
  if (!flow.test(out)) throw new Error("index.html has no <!-- flow --> markers");
  return out.replace(flow, () => `<!-- flow -->\n${flowMarkup()}\n        <!-- /flow -->`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  writeFileSync(INDEX_PATH, renderSequences(readFileSync(INDEX_PATH, "utf8")), "utf8");
  console.log("Wrote the step sequences and the flow by role into index.html.");
}
