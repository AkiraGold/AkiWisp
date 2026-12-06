/** Map BCP-47 language → Nominatim countrycodes (ISO 3166-1 alpha-2). */
const LANG_TO_COUNTRY = {
  cs: "cz",
  sk: "sk",
  pl: "pl",
  de: "de",
  at: "at",
  ch: "ch",
  hu: "hu",
  fr: "fr",
  it: "it",
  es: "es",
  pt: "pt",
  nl: "nl",
  be: "be",
  da: "dk",
  sv: "se",
  no: "no",
  nb: "no",
  nn: "no",
  fi: "fi",
  uk: "ua",
  ru: "ru",
  ja: "jp",
  ko: "kr",
  zh: "cn",
};

/**
 * Best-effort country bias from Accept-Language.
 * Uses a region subtag when present (en-US → us); otherwise a small language map
 * (cs → cz). Plain `en` / unknown → null (no country filter).
 */
export function countrycodesFromAcceptLanguage(header) {
  const raw = String(header || "").trim();
  if (!raw) return null;

  for (const part of raw.split(",")) {
    const tag = part.trim().split(";")[0].trim().toLowerCase();
    if (!tag) continue;
    const [lang, region] = tag.split("-");
    if (region && /^[a-z]{2}$/.test(region)) {
      if (region === "uk") return "gb";
      return region;
    }
    if (LANG_TO_COUNTRY[lang]) return LANG_TO_COUNTRY[lang];
  }
  return null;
}
