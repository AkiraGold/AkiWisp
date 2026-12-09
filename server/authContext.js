import { AsyncLocalStorage } from "node:async_hooks";

const storage = new AsyncLocalStorage();

const LANG_TO_COUNTRY = {
  cs: "cz",
  sk: "sk",
  pl: "pl",
  de: "de",
  at: "at",
  hu: "hu",
  hr: "hr",
  sl: "si",
  uk: "ua",
  ru: "ru",
  fr: "fr",
  es: "es",
  it: "it",
  pt: "pt",
  nl: "nl",
  da: "dk",
  sv: "se",
  fi: "fi",
  nb: "no",
  nn: "no",
  no: "no",
  ja: "jp",
  ko: "kr",
  zh: "cn",
};

export function getRequestUserId(c) {
  const fromContext = c?.get?.("userId");
  if (fromContext) return fromContext;
  return currentUserId();
}

export function runWithUserId(userId, fn) {
  if (!userId) {
    throw new Error("runWithUserId requires a user id");
  }
  const prev = storage.getStore() || {};
  return storage.run({ ...prev, userId }, fn);
}

/** Merge request-scoped fields (Accept-Language, etc.) for geocode bias. */
export function runWithRequestContext(fields, fn) {
  const prev = storage.getStore() || {};
  return storage.run({ ...prev, ...fields }, fn);
}

export function currentUserId() {
  const userId = storage.getStore()?.userId;
  if (!userId) {
    throw new Error("No authenticated user in request context");
  }
  return userId;
}

export function currentAcceptLanguage() {
  return String(storage.getStore()?.acceptLanguage || "").trim();
}

/** ISO country codes inferred from Accept-Language (cs → cz). */
export function preferredCountryCodes() {
  const raw = currentAcceptLanguage().toLowerCase();
  if (!raw) return undefined;
  const codes = [];
  const seen = new Set();
  for (const part of raw.split(",")) {
    const tag = part.trim().split(";")[0]?.trim();
    if (!tag) continue;
    const [lang, region] = tag.split("-");
    if (region && /^[a-z]{2}$/i.test(region)) {
      const code = region.toLowerCase();
      if (!seen.has(code)) {
        seen.add(code);
        codes.push(code);
      }
    }
    const mapped = LANG_TO_COUNTRY[String(lang || "").toLowerCase()];
    if (mapped && !seen.has(mapped)) {
      seen.add(mapped);
      codes.push(mapped);
    }
  }
  return codes.length ? codes.join(",") : undefined;
}
