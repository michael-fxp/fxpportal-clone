import { z } from "zod";
import { CV_LIMITS } from "@/lib/cv-answers";
import { CV_IMPORT_FIELDS, factFields } from "@/lib/cv-import";
import type { CvFacts, CvImportField } from "@/lib/cv-import";
import { cvTextForModel, modelClub, modelFact, modelPassports } from "@/lib/cv-model-text";
import { cvAiOn } from "./cv-ai-setting";
import { withinRateLimit } from "./onboarding";

/**
 * Issue #817: "Read my CV" asks a Cloudflare Workers AI model for the facts the field rules missed, only while the admin setting is on.
 * The model is an extraction model: it answers typed values (text answers are spans of the CV) and writes no free text. Its answer is still untrusted: only the fields asked for are
 * read, each by the rules a typed value passes (`lib/cv-model-text.ts`), and what does not pass is dropped. Nothing is stored here, and a log line holds counts and a reason, never CV text or an answer.
 * https://developers.cloudflare.com/workers-ai/models/clairic/ ($0.24 per million input tokens, no output charge, read 27 Dec 2026).
 */
export const CV_AI_MODEL = "@cf/cloudflare/clairic";
/** The most CV text sent, about two full pages. The model reads the text once for each `text` field asked and once for the others together, and each reading is billed. */
export const CV_AI_MAX_CHARS = 8_000;
export const CV_AI_TIMEOUT_MS = 10_000;
/** AI reads for each player a day (UTC), the uploads and the pre-call import together. */
export const CV_AI_DAILY_LIMIT = 5;
const DAY_SECONDS = 86_400;

/** The part of the `AI` binding used here (`env.AI`); a stub in tests. */
export type CvAi = { run(model: string, input: Record<string, unknown>, options: { signal: AbortSignal }): Promise<unknown> };

/** What is asked for each fact. Only keys of the model's input schema: it refuses a request with an unknown one. */
const ASK: Record<CvImportField, Record<string, unknown>> = {
  dob: { type: "date", source_only: true, instructions: "The football player's own date of birth, as printed" },
  passport: { type: "list", items: "text", max_items: 5, instructions: "Each nationality, citizenship or passport country the player holds. Not a passport number, and not a country they only played in" },
  currentClub: { type: "text", maxLength: 120, instructions: "The club or team the player plays for now. Null when the player has no club or has left the last one" },
  height: { type: "text", maxLength: 20, instructions: "The player's height with its unit, as printed. One measurement only" },
  weight: { type: "text", maxLength: 20, instructions: "The player's weight with its unit, as printed. One measurement only" },
  foot: { type: "enum", enum: ["Right", "Left", "Both"], instructions: "The player's preferred or stronger foot" },
  clubs: { type: "list", max_items: CV_LIMITS.clubs, items: { type: "object", properties: { name: { type: "text" }, country: { type: "text" }, years: { type: "text" } } }, instructions: "Each club or team the player has played for, with its country and the years there. Not schools, opponents, or clubs of a coach or referee" },
};

const text = z.string().max(300), blank = z.preprocess(value => value ?? "", text);
const answersSchema = z.object({ answers: z.record(z.string(), z.unknown()) });
const scalarSchema = z.object({ value: blank, printed_value: blank });
const listSchema = z.object({ value: z.array(z.unknown()).max(100) });
const clubSchema = z.object({ name: text, country: blank, years: blank });

/** The facts in a model answer: only the `asked` fields, only values that pass their rule. Throws when it is not an answer at all. */
export function readAiFacts(answer: unknown, asked: readonly CvImportField[]): CvFacts {
  const { answers } = answersSchema.parse(answer), facts: CvFacts = {};
  for (const field of asked) {
    if (field === "clubs" || field === "passport") {
      const items = listSchema.safeParse(answers[field]).data?.value ?? [];
      if (field === "passport") { const passport = modelPassports(items.filter(item => typeof item === "string")); if (passport) facts.passport = passport; continue; }
      const clubs = items.flatMap(item => { const club = clubSchema.safeParse(item).data; return (club && modelClub(club)) || []; }).slice(0, CV_LIMITS.clubs);
      if (clubs.length) facts.clubs = clubs;
      continue;
    }
    const found = scalarSchema.safeParse(answers[field]).data;
    const value = found && modelFact(field, found.value, found.printed_value);
    if (value) (facts as Record<string, string>)[field] = value;
  }
  return facts;
}

const LATE = Symbol("late");
/** The model's answer, or `LATE` after `ms`. The wait ends then whether or not the binding honours the signal. */
async function ask(ai: CvAi, input: Record<string, unknown>, ms: number): Promise<unknown> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof LATE>(resolve => { timer = setTimeout(() => { resolve(LATE); controller.abort(); }, ms); });
  try { return await Promise.race([ai.run(CV_AI_MODEL, input, { signal: controller.signal }), late]); } finally { clearTimeout(timer); }
}

export type CvAiRead = { accountId: string; rows: readonly (readonly string[])[]; facts: CvFacts; /** The player is recorded as a free agent, so the current club stays blank. */ freeAgent: boolean };

/** The facts the rules left blank that the model may be asked for. */
export function missingFacts({ rows, facts, freeAgent }: Omit<CvAiRead, "accountId">): CvImportField[] {
  const have = factFields(facts);
  // A CV that says "Free agent" has no current club to find: the rules left it blank on purpose.
  const noClub = freeAgent || rows.some(row => row.some(segment => /free\s*agent|unattached|without\s+(?:a\s+)?club/i.test(segment)));
  return CV_IMPORT_FIELDS.filter(field => !have.includes(field) && !(field === "currentClub" && noClub));
}

/** What the model could look for if the person asks: nothing without a binding or while the setting is off. Makes no call and uses none of the daily limit. */
export const cvAiOffer = async (database: D1Database, ai: CvAi | undefined, read: Omit<CvAiRead, "accountId">): Promise<CvImportField[]> => (ai && await cvAiOn(database) ? missingFacts(read) : []);

/**
 * The rules' facts, plus the model's for the fields the rules left blank. The rules' facts always win. Never throws: with the setting off, nothing missing, the player's limit reached, an
 * error, a timeout or an unusable answer, it is the rules' facts. Call it only for a person who asked for the CV to be read (an upload, or the button for the pre-call CV).
 */
export async function completeCvFacts(database: D1Database, ai: CvAi | undefined, { accountId, rows, facts, freeAgent }: CvAiRead, options: { now?: number; timeoutMs?: number } = {}): Promise<CvFacts> {
  if (!(await cvAiOn(database))) return facts;
  const skipped = (reason: string) => { console.log(JSON.stringify({ event: "cv_ai_skipped", reason })); return facts; };
  const asked = missingFacts({ rows, facts, freeAgent });
  if (!asked.length) return skipped("nothing_missing");
  if (!ai) return skipped("no_binding");
  try {
    const input = { model: "clairic", state: cvTextForModel(rows, CV_AI_MAX_CHARS), fields: Object.fromEntries(asked.map(field => [field, ASK[field]])) };
    if (!(await withinRateLimit(database, accountId, options.now ?? Date.now(), "player-cv-ai", CV_AI_DAILY_LIMIT, DAY_SECONDS))) return skipped("limit");
    // Read again, last of all: an admin may have turned it off since. Nothing may wait between this and the call.
    if (!(await cvAiOn(database))) return skipped("switched_off");
    const answer = await ask(ai, input, options.timeoutMs ?? CV_AI_TIMEOUT_MS);
    if (answer === LATE) return skipped("timeout");
    const read = readAiFacts(answer, asked);
    console.log(JSON.stringify({ event: "cv_ai_read", asked: asked.length, filled: factFields(read).length }));
    return { ...read, ...facts };
  } catch { return skipped("error"); }
}
