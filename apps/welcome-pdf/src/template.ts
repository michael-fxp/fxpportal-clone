import { TEMPLATE_TEXT } from "./template-text";
import type { WelcomeValues } from "./types";
import { ValidationError } from "./validate";

/**
 * The Welcome PDF template (plan 0067): src/welcome-template.md, a copy of the Welcome PDF tab of the Google Doc (text, heading levels, bold and italic only; fonts and colours were not in
 * the source). Parsed into blocks here, drawn in render.ts. Pure.
 * Markup: "# " title, "### " subtitle (or the closing heading), "## " section heading, one paragraph per line, "- " bullet, "-----" rule, **bold**, *italic*, and a `<!-- centered -->`
 * line starts the centered closing block. Other comment lines are notes for the editor and are dropped.
 */
export type Run = { text: string; bold?: boolean; italic?: boolean };
export type Block =
  | { kind: "title" | "subtitle" | "heading" | "paragraph" | "bullet"; runs: Run[]; centered: boolean }
  | { kind: "rule"; centered: boolean };

/** `**bold**` and `*italic*` inside one line. */
export function parseRuns(line: string): Run[] {
  const runs: Run[] = [];
  const pattern = /\*\*(.+?)\*\*|\*(.+?)\*/g;
  let last = 0;
  for (let match = pattern.exec(line); match; match = pattern.exec(line)) {
    if (match.index > last) runs.push({ text: line.slice(last, match.index) });
    runs.push(match[1] !== undefined ? { text: match[1], bold: true } : { text: match[2], italic: true });
    last = match.index + match[0].length;
  }
  if (last < line.length) runs.push({ text: line.slice(last) });
  return runs;
}

export function parseTemplate(source: string): Block[] {
  const blocks: Block[] = [];
  let centered = false;
  for (const raw of source.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line === "<!-- centered -->") { centered = true; continue; }
    if (line.startsWith("<!--")) continue;
    if (/^-{5,}$/.test(line)) blocks.push({ kind: "rule", centered });
    else if (line.startsWith("### ")) blocks.push({ kind: blocks.length === 0 || blocks[blocks.length - 1].kind === "title" ? "subtitle" : "heading", runs: parseRuns(line.slice(4)), centered });
    else if (line.startsWith("## ")) blocks.push({ kind: "heading", runs: parseRuns(line.slice(3)), centered });
    else if (line.startsWith("# ")) blocks.push({ kind: "title", runs: parseRuns(line.slice(2)), centered });
    else if (line.startsWith("- ")) blocks.push({ kind: "bullet", runs: parseRuns(line.slice(2)), centered });
    else blocks.push({ kind: "paragraph", runs: parseRuns(line), centered });
  }
  return blocks;
}

/** The four placeholders and the value each one gets. */
export const PLACEHOLDERS = [
  { token: "[Player or Guardian Name]", value: (values: WelcomeValues) => values.recipientName },
  { token: "[Insert Portal Link]", value: (values: WelcomeValues) => values.portalUrl },
  { token: "[Player Email]", value: (values: WelcomeValues) => values.playerEmail },
  { token: "[Insert Contact Information]", value: (values: WelcomeValues) => values.contact },
] as const;
const ANY_PLACEHOLDER = /\[(?:Insert [^\]]*|Player Email|Player or Guardian Name)\]/;

/**
 * The template with the four placeholders replaced in one pass (a value that itself looks like a placeholder is not replaced again). Throws a ValidationError if a value is empty, or if
 * anything that looks like a placeholder is left in the result, so a PDF with a `[...]` in it is never made.
 */
export function resolveTemplate(values: WelcomeValues, source: string = TEMPLATE_TEXT): Block[] {
  const lookup = new Map<string, string>(PLACEHOLDERS.map(item => [item.token, item.value(values).trim()]));
  for (const [token, value] of lookup) if (!value) throw new ValidationError(`${token} has no value`);
  const replace = (value: string) => value.replace(/\[(?:Player or Guardian Name|Insert Portal Link|Player Email|Insert Contact Information)\]/g, token => lookup.get(token)!);
  const blocks = parseTemplate(source).map(block => block.kind === "rule" ? block : { ...block, runs: block.runs.map(run => ({ ...run, text: replace(run.text) })) });
  for (const block of blocks) if (block.kind !== "rule" && ANY_PLACEHOLDER.test(block.runs.map(run => run.text).join(""))) throw new ValidationError("a placeholder was left in the text");
  return blocks;
}

/** The plain text of a block. */
export const blockText = (block: Block) => (block.kind === "rule" ? "" : block.runs.map(run => run.text).join(""));
