/**
 * The made-up player of one capture run (Faker, seeded): name, @example.test address, +1 202 555 01xx test number and the letter words.
 * `capture.mjs` imports it; run it on its own to print the GHL stub arguments and the search row for the same SEED before the capture:
 *
 *   SEED=527233 node capture/player.mjs
 */
import { faker } from "@faker-js/faker";
import { fileURLToPath } from "node:url";

export function makePlayer(seed) {
  faker.seed(seed);
  const ascii = s => s.normalize("NFKD").replace(/[^A-Za-z]/g, "");
  const first = ascii(faker.person.firstName("male")) || "Leo", last = ascii(faker.person.lastName()) || "Marin";
  const email = `${first}.${last}.${faker.number.int({ min: 100, max: 999 })}@example.test`.toLowerCase();
  const phone = `20255501${String(faker.number.int({ min: 0, max: 99 })).padStart(2, "0")}`; // +1 202 555 01xx test range
  const name = `${first} ${last}`;
  return {
    seed, first, last, name, email, phone, contactId: `demo-${seed}`,
    password: `Demo-${faker.string.alphanumeric(10)}-2026!`,
    goalMove: "Sign my first paid contract",
    goalPurposes: ["Get regular men's minutes", "Get seen by clubs at a higher level"],
    targetRegions: ["scandinavia", "central_europe"],
    struggles: ["weak_video", "no_network"],
    levelDetail: faker.helpers.arrayElement(["US college, NCAA Division II", "US college, NAIA", "USL League Two"]),
    birthPlace: faker.helpers.arrayElement(["Austin, USA", "Denver, USA", "Charlotte, USA"]),
    dob: `200${faker.number.int({ min: 3, max: 6 })}-0${faker.number.int({ min: 1, max: 9 })}-1${faker.number.int({ min: 0, max: 9 })}`,
    height: `${faker.number.int({ min: 176, max: 190 })} cm`,
    club: faker.helpers.arrayElement(["Austin Lions FC", "Rocky Mountain United", "Carolina Rapids SC"]),
    // The CV's About me needs 200 characters or more.
    aboutMe: "A quick striker who presses from the front, attacks the near post and finishes early. I lead the line, hold the ball up under pressure and bring others into play. I want senior minutes abroad and to keep improving every season.",
    clipTitle: faker.helpers.arrayElement(["Near-post finish from a cross", "Header goal from a corner", "Run in behind and finish"]),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const p = makePlayer(Number(process.env.SEED ?? Date.now() % 1_000_000));
  console.log(JSON.stringify({ seed: p.seed, stub: ["--contact", p.contactId, "--email", p.email, "--name", p.name], search: { id: p.contactId, first: p.first, last: p.last, email: p.email } }, null, 2));
}
