import { z } from "zod";

/**
 * The starting password of an Admin, Staff or Closer account (issue #900): one per new account and one per admin reset, in place of the shared default. This module owns the
 * rule. The browser makes the value with `generatePassword` when the Invite user form or the Reset password modal opens; the two routes check what they are sent with
 * `generatedPasswordSchema`, so a direct request cannot start an account on a weak password. A password a user chooses for themselves keeps the 8 to 256 rule (server/password.ts).
 */
export const GENERATED_PASSWORD_LENGTH = 16;

/** The four groups. Each password holds at least one character of each. Left out, because they are misread when a password is read out or retyped: `I O l 0 1`. */
export const PASSWORD_GROUPS = [
  { name: "uppercase", characters: "ABCDEFGHJKLMNPQRSTUVWXYZ" },
  { name: "lowercase", characters: "abcdefghijkmnopqrstuvwxyz" },
  { name: "number", characters: "23456789" },
  { name: "special", characters: "!@#$%^&*" },
] as const;

/** Every character a generated password can hold: the 65 of the four groups. */
export const PASSWORD_CHARACTERS = PASSWORD_GROUPS.map(group => group.characters).join("");

/** The one answer of both routes to a missing or refused password. It never holds the value sent. */
export const GENERATED_PASSWORD_REFUSED = "This password does not meet the rule. Press Regenerate and try again.";

export type GeneratedPasswordCheck = { ok: true } | { ok: false; reason: "length" | "charset" | "missing-group" };

/** Whether `value` is a password the generator could have made. */
export function checkGeneratedPassword(value: string): GeneratedPasswordCheck {
  if (value.length !== GENERATED_PASSWORD_LENGTH) return { ok: false, reason: "length" };
  const characters = [...value];
  if (characters.some(character => !PASSWORD_CHARACTERS.includes(character))) return { ok: false, reason: "charset" };
  if (PASSWORD_GROUPS.some(group => !characters.some(character => group.characters.includes(character)))) return { ok: false, reason: "missing-group" };
  return { ok: true };
}

/** Parses a request's `password`. The output is branded, so only a checked value reaches `createUser` and the admin reset. */
export const generatedPasswordSchema = z.string().refine(value => checkGeneratedPassword(value).ok).brand<"GeneratedPassword">();
export type GeneratedPassword = z.infer<typeof generatedPasswordSchema>;

/**
 * A whole number from 0 to `below - 1`, each as likely as the others (`below` is 256 at most). A random byte is cut to the fewest bits that hold `below - 1`, and a value of
 * `below` or more is thrown away and drawn again: a remainder would favour the low values.
 */
function randomBelow(below: number): number {
  let mask = 1;
  while (mask < below) mask <<= 1;
  mask -= 1;
  const byte = new Uint8Array(1);
  do crypto.getRandomValues(byte); while ((byte[0]! & mask) >= below);
  return byte[0]! & mask;
}

const pick = (characters: string) => characters[randomBelow(characters.length)]!;

/** A new password: one character of each group, the rest from the whole set, then every position shuffled (Fisher–Yates), so no position always holds the same group. */
export function generatePassword(): GeneratedPassword {
  const characters = [...PASSWORD_GROUPS.map(group => pick(group.characters)), ...Array.from({ length: GENERATED_PASSWORD_LENGTH - PASSWORD_GROUPS.length }, () => pick(PASSWORD_CHARACTERS))];
  for (let last = characters.length - 1; last > 0; last--) {
    const other = randomBelow(last + 1);
    [characters[last], characters[other]] = [characters[other]!, characters[last]!];
  }
  return characters.join("") as GeneratedPassword;
}
