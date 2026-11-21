import type { ContactValue } from "../src/contract";

/** The fake player of the fixtures (plan 0113 decision 6): every value is invented. example.com/.org are reserved domains; the numbers are not real lines. */
export const FAKE = {
  name: "Jordan Example",
  email: "jordan.example@example.com",
  phoneDisplay: "+63 917 123 4567",
  phoneD1: "+639171234567",
  whatsapp: "+63 918 765 4321",
  address: "12 Sample Street, Fakeville, Testshire",
  postal: "4021",
  instagram: "jordan_example10",
  referenceName: "Coach Riley Sample",
  referencePhone: "0922 333 4444",
  referenceEmail: "riley.coach@example.org",
};

/** What the portal would send for this player (D1 values, phones stored differently from the CV). */
export const VALUES: ContactValue[] = [
  { kind: "email", value: FAKE.email },
  { kind: "phone", value: FAKE.phoneD1 },
  { kind: "phone", value: "+639187654321" },
  { kind: "address", value: FAKE.address },
  { kind: "postal", value: FAKE.postal },
  { kind: "handle", value: FAKE.instagram },
  { kind: "phone", value: "09223334444" },
  { kind: "email", value: FAKE.referenceEmail },
];
