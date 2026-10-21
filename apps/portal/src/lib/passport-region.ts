/**
 * Passport region (EU / Non-EU) derived from the passport countries, ported from the legacy admin's
 * js/passport-region.js. The GHL "Passport Region" field is mostly empty, so the legacy page never used it.
 */
const EU_COUNTRY_IDENTIFIERS = new Set<string>([
  // General EU passport labels
  "eu",
  "eu passport",
  "european",
  "european passport",
  "european union",
  "european union passport",

  // Austria
  "austria",
  "austrian",
  "at",
  "aut",

  // Belgium
  "belgium",
  "belgian",
  "be",
  "bel",

  // Bulgaria
  "bulgaria",
  "bulgarian",
  "bg",
  "bgr",

  // Croatia
  "croatia",
  "croatian",
  "hr",
  "hrv",

  // Cyprus
  "cyprus",
  "cypriot",
  "cy",
  "cyp",

  // Czechia
  "czechia",
  "czech republic",
  "czech",
  "cz",
  "cze",

  // Denmark
  "denmark",
  "danish",
  "dk",
  "dnk",

  // Estonia
  "estonia",
  "estonian",
  "ee",
  "est",

  // Finland
  "finland",
  "finnish",
  "fi",
  "fin",

  // France
  "france",
  "french",
  "fr",
  "fra",

  // Germany
  "germany",
  "german",
  "german passport",
  "de",
  "deu",

  // Greece
  "greece",
  "greek",
  "gr",
  "grc",

  // Hungary
  "hungary",
  "hungarian",
  "hu",
  "hun",

  // Ireland
  "ireland",
  "republic of ireland",
  "irish",
  "ie",
  "irl",

  // Italy
  "italy",
  "italian",
  "it",
  "ita",

  // Latvia
  "latvia",
  "latvian",
  "lv",
  "lva",

  // Lithuania
  "lithuania",
  "lithuanian",
  "lt",
  "ltu",

  // Luxembourg
  "luxembourg",
  "luxembourgish",
  "luxembourger",
  "lu",
  "lux",

  // Malta
  "malta",
  "maltese",
  "mt",
  "mlt",

  // Netherlands
  "netherlands",
  "the netherlands",
  "holland",
  "dutch",
  "nl",
  "nld",

  // Poland
  "poland",
  "polish",
  "pl",
  "pol",

  // Portugal
  "portugal",
  "portuguese",
  "pt",
  "prt",

  // Romania
  "romania",
  "romanian",
  "ro",
  "rou",

  // Slovakia
  "slovakia",
  "slovak",
  "slovakian",
  "sk",
  "svk",

  // Slovenia
  "slovenia",
  "slovenian",
  "si",
  "svn",

  // Spain
  "spain",
  "spanish",
  "es",
  "esp",

  // Sweden
  "sweden",
  "swedish",
  "se",
  "swe"
]);

function normalizeCountryName(value: unknown) {
  return String(value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Splits free text or lists of countries into unique entries. */
export function parsePassportCountries(value: unknown): string[] {
  const parts = Array.isArray(value) ? value.map(item => String(item || "")) : [String(value || "")];
  return [...new Set(parts.flatMap(part => part.split(/[,;|\n/&+]+/)).map(country => country.trim()).filter(Boolean))];
}

export function isEuPassportCountry(country: string) {
  const normalized = normalizeCountryName(country);
  if (!normalized) return false;
  if (EU_COUNTRY_IDENTIFIERS.has(normalized)) return true;
  // A standalone "EU" anywhere in the answer wins, e.g. "German Passport (EU Passport)".
  if (normalized.split(" ").includes("eu")) return true;
  // Country and nationality names inside longer free text. Short codes (IT, AT, ES, SE) are not searched in long answers.
  const padded = ` ${normalized} `;
  return [...EU_COUNTRY_IDENTIFIERS].some(identifier => { const id = normalizeCountryName(identifier); return id.length >= 4 && padded.includes(` ${id} `); });
}

/** EU if any passport is EU, Non-EU otherwise, empty when no passport is recorded. */
export function getPassportRegion(countries: unknown): "EU" | "Non-EU" | "" {
  const list = parsePassportCountries(countries);
  if (!list.length) return "";
  return list.some(isEuPassportCountry) ? "EU" : "Non-EU";
}
