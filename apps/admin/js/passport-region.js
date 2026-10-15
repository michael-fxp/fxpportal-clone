const EU_COUNTRY_IDENTIFIERS = new Set([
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

function normalizeCountryName(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parsePassportCountries(value) {
  if (Array.isArray(value)) {
    return [
      ...new Set(
        value
          .flatMap((country) =>
            String(country || "").split(
              /[,;|\n/&+]+/
            )
          )
          .map((country) => country.trim())
          .filter(Boolean)
      )
    ];
  }

  const text = String(value || "").trim();

  if (!text) {
    return [];
  }

  return [
    ...new Set(
      text
        .split(/[,;|\n/&+]+/)
        .map((country) => country.trim())
        .filter(Boolean)
    )
  ];
}

export function getPlayerPassportCountries(player) {
  if (
    !player ||
    typeof player !== "object"
  ) {
    return [];
  }

  if (
    Array.isArray(player.passportCountries) &&
    player.passportCountries.length
  ) {
    return parsePassportCountries(
      player.passportCountries
    );
  }

  return parsePassportCountries(
    player.passportCountry
  );
}

export function isEuPassportCountry(country) {
  const normalizedCountry =
    normalizeCountryName(country);

  if (!normalizedCountry) {
    return false;
  }

  /*
   * First check for an exact country, nationality,
   * country code or general EU label.
   */
  if (
    EU_COUNTRY_IDENTIFIERS.has(
      normalizedCountry
    )
  ) {
    return true;
  }

  /*
   * A standalone "EU" anywhere in the answer
   * takes priority.
   *
   * Examples:
   * "EU / US"
   * "German Passport (EU Passport)"
   * "EU and Colombian"
   */
  const words =
    normalizedCountry.split(" ");

  if (words.includes("eu")) {
    return true;
  }

  /*
   * Search for country names and nationality names
   * inside longer free-text GHL answers.
   *
   * Short codes such as IT, AT, ES and SE are not
   * searched inside longer answers because that
   * could create incorrect matches.
   */
  const paddedCountry =
    ` ${normalizedCountry} `;

  return [...EU_COUNTRY_IDENTIFIERS].some(
    (identifier) => {
      const normalizedIdentifier =
        normalizeCountryName(identifier);

      if (
        normalizedIdentifier.length < 4
      ) {
        return false;
      }

      return paddedCountry.includes(
        ` ${normalizedIdentifier} `
      );
    }
  );
}

export function getPassportRegion(countries) {
  const passportCountries =
    parsePassportCountries(countries);

  if (!passportCountries.length) {
    return "Not recorded";
  }

  /*
   * EU always takes priority.
   *
   * If at least one passport is an EU passport,
   * the player is classified as EU.
   */
  const hasEuPassport =
    passportCountries.some(
      isEuPassportCountry
    );

  return hasEuPassport
    ? "EU"
    : "Non-EU";
}

export function formatPassportCountries(countries) {
  const passportCountries =
    parsePassportCountries(countries);

  return passportCountries.length
    ? passportCountries.join(", ")
    : "Not recorded";
}