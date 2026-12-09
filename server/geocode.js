import { preferredCountryCodes } from "./authContext.js";

const USER_AGENT =
  "AkiWisp/0.1 (local assistant; https://localhost)";

const COMMONS_IMAGE_LIMIT = 5;
const COMMONS_FETCH_TIMEOUT_MS = 2_500;

/** Czech/Slovak declined city forms → nominative (do Brna → Brno). */
const CITY_CASE_FORMS = {
  brna: "Brno",
  brně: "Brno",
  brnie: "Brno", // Polish locative
  brnem: "Brno",
  brněm: "Brno",
  prahy: "Praha",
  praze: "Praha",
  prahou: "Praha",
  ostravy: "Ostrava",
  ostravě: "Ostrava",
  ostravou: "Ostrava",
  plzně: "Plzeň",
  plzni: "Plzeň",
  plzní: "Plzeň",
  olomouce: "Olomouc",
  olomouci: "Olomouc",
  olomoucí: "Olomouc",
  liberce: "Liberec",
  liberci: "Liberec",
  libercem: "Liberec",
  hradce: "Hradec Králové",
  pardubic: "Pardubice",
  pardubicích: "Pardubice",
  českých: "České Budějovice",
  budějovic: "České Budějovice",
  budějovicích: "České Budějovice",
  zlína: "Zlín",
  zlíně: "Zlín",
  jihlavy: "Jihlava",
  jihlavě: "Jihlava",
  bratislavy: "Bratislava",
  bratislave: "Bratislava",
  bratislavou: "Bratislava",
  košíc: "Košice",
  košiciach: "Košice",
  žiliny: "Žilina",
  žiline: "Žilina",
};

function formatAddress(row) {
  const address = row.address || {};
  const parts = [
    address.road && address.house_number
      ? `${address.road} ${address.house_number}`
      : address.road || address.pedestrian || null,
    address.suburb || address.neighbourhood || null,
    address.city || address.town || address.village || address.municipality || null,
    address.postcode || null,
  ].filter(Boolean);
  if (parts.length) return parts.join(", ");
  return row.display_name || "";
}

function pickTag(tags, keys) {
  if (!tags || typeof tags !== "object") return null;
  for (const key of keys) {
    const value = tags[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function categoryFrom(row, tags) {
  return (
    pickTag(tags, ["cuisine", "amenity", "shop", "tourism", "leisure", "office"]) ||
    row.type ||
    row.class ||
    null
  );
}

function commonsFileTitle(raw) {
  const value = String(raw || "").trim();
  if (!value || /^https?:\/\//i.test(value)) return null;
  // Categories / paths are not a single place photo.
  if (/^Category:/i.test(value) || value.includes("/")) return null;
  const file = value.replace(/^File:/i, "").trim();
  if (!file) return null;
  return `File:${file}`;
}

function imageFromTags(tags) {
  const direct = pickTag(tags, ["image", "image:0"]);
  if (direct && /^https?:\/\//i.test(direct)) {
    return { imageUrl: direct, imageAttribution: null, commonsTitle: null };
  }
  const commons = pickTag(tags, ["wikimedia_commons"]);
  if (commons && /^https?:\/\//i.test(commons)) {
    return { imageUrl: commons, imageAttribution: null, commonsTitle: null };
  }
  const title = commonsFileTitle(commons);
  if (title) {
    return { imageUrl: null, imageAttribution: title, commonsTitle: title };
  }
  return { imageUrl: null, imageAttribution: null, commonsTitle: null };
}

function flagTag(tags, keys) {
  const value = pickTag(tags, keys);
  if (!value) return null;
  const low = value.toLowerCase();
  if (["yes", "true", "1", "only", "designated"].includes(low)) return "yes";
  if (["no", "false", "0"].includes(low)) return "no";
  return value;
}

function mapPlace(row, query) {
  const tags = row.extratags || {};
  const name =
    row.name ||
    row.namedetails?.name ||
    String(row.display_name || "").split(",")[0] ||
    query;
  const image = imageFromTags(tags);
  return {
    name,
    address: formatAddress(row),
    label: row.display_name || name,
    lat: Number(row.lat),
    lng: Number(row.lon),
    type: row.type || null,
    class: row.class || null,
    countryCode: String(row.address?.country_code || "").toLowerCase() || null,
    importance: Number(row.importance) || 0,
    osmId: row.osm_id ?? null,
    phone: pickTag(tags, ["phone", "contact:phone", "telephone"]),
    mobile: pickTag(tags, ["mobile", "contact:mobile"]),
    website: pickTag(tags, ["website", "contact:website", "url"]),
    email: pickTag(tags, ["email", "contact:email"]),
    facebook: pickTag(tags, ["facebook", "contact:facebook"]),
    instagram: pickTag(tags, ["instagram", "contact:instagram"]),
    openingHours: pickTag(tags, ["opening_hours", "opening_hours:covid19"]),
    cuisine: pickTag(tags, ["cuisine"]),
    brand: pickTag(tags, ["brand", "brand:en"]),
    operator: pickTag(tags, ["operator"]),
    category: categoryFrom(row, tags),
    description: pickTag(tags, ["description", "description:en"]),
    wheelchair: flagTag(tags, ["wheelchair"]),
    outdoorSeating: flagTag(tags, ["outdoor_seating"]),
    takeaway: flagTag(tags, ["takeaway"]),
    delivery: flagTag(tags, ["delivery"]),
    driveThrough: flagTag(tags, ["drive_through"]),
    internetAccess: flagTag(tags, ["internet_access", "wifi"]),
    smoking: flagTag(tags, ["smoking"]),
    fee: flagTag(tags, ["fee"]),
    reservation: flagTag(tags, ["reservation"]),
    level: pickTag(tags, ["level", "addr:floor"]),
    wikipedia: pickTag(tags, ["wikipedia"]),
    imageUrl: image.imageUrl,
    imageAttribution: image.imageAttribution,
    commonsTitle: image.commonsTitle,
  };
}

const GENERIC_PLACE_TOKEN =
  /^(restaurants?|shops?|stores?|cafes?|places?|locations?|food|bars?|hotels?|pois?|near|nearby)$/i;

function brandToken(query) {
  let first = String(query || "")
    .trim()
    .split(/\s+/)[0]
    ?.toLowerCase()
    .replace(/[^a-z0-9áéíóúýčďěňřšťžüöä]/gi, "");
  if (!first || first.length < 3 || GENERIC_PLACE_TOKEN.test(first)) return null;
  if (first.length > 4 && first.endsWith("s")) first = first.slice(0, -1);
  if (GENERIC_PLACE_TOKEN.test(first)) return null;
  return first;
}

function matchesBrand(place, brand) {
  if (!brand) return true;
  const name = String(place.name || "").toLowerCase();
  const compact = name.replace(/[^a-z0-9]/gi, "");
  return name.includes(brand) || brand.includes(compact);
}

function stripPlaceStopWords(query) {
  return String(query || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/[?？]+/g, " ")
    .replace(
      /\b(which|what|where|show|find|list|me|please|are|is|there|the|a|an|in|of|for|near|around|locations?|places?|restaurants?|shops?|stores?|cafes?)\b/gi,
      " "
    )
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeCityToken(token) {
  const key = String(token || "")
    .trim()
    .toLowerCase()
    .normalize("NFC");
  return CITY_CASE_FORMS[key] || null;
}

/** Soft query variants so chatty / declined tool args still hit Nominatim. */
function placeQueryVariants(query) {
  const q = String(query || "").trim();
  if (!q) return [];
  const preferred = [];
  const rest = [];
  const push = (value, { first = false } = {}) => {
    const next = String(value || "").trim();
    if (!next) return;
    if (preferred.includes(next) || rest.includes(next)) return;
    if (first) preferred.push(next);
    else rest.push(next);
  };

  const cleaned = stripPlaceStopWords(q);
  // Declined city forms first (Brna → Brno) so Nominatim doesn't stick on villages.
  for (const base of [q, cleaned].filter(Boolean)) {
    const parts = base.split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    const city = normalizeCityToken(parts[parts.length - 1]);
    if (city) {
      push(parts.length === 1 ? city : [...parts.slice(0, -1), city].join(" "), {
        first: true,
      });
      push(city, { first: true });
    }
  }

  push(q);
  push(cleaned);

  for (const base of [q, cleaned].filter(Boolean)) {
    const parts = base.split(/\s+/).filter(Boolean);
    if (parts[0] && parts[0].length > 4 && /s$/i.test(parts[0])) {
      push([parts[0].slice(0, -1), ...parts.slice(1)].join(" "));
    }
  }

  return [...preferred, ...rest];
}

function scorePlace(place, preferredCountries = []) {
  let score = Number(place.importance) || 0;
  const type = String(place.type || "").toLowerCase();
  const klass = String(place.class || "").toLowerCase();
  if (klass === "place" && ["city", "town", "municipality"].includes(type)) {
    score += 1.5;
  }
  if (klass === "boundary" && type === "administrative") score += 0.8;
  if (klass === "place" && ["village", "hamlet", "suburb"].includes(type)) {
    score -= 0.4;
  }
  if (
    preferredCountries.length &&
    place.countryCode &&
    preferredCountries.includes(place.countryCode)
  ) {
    score += 2;
  }
  return score;
}

function rankPlaces(places, preferredCountries = []) {
  return [...places].sort(
    (a, b) => scorePlace(b, preferredCountries) - scorePlace(a, preferredCountries)
  );
}

async function nominatimSearch(params, signal) {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  for (const [key, value] of Object.entries(params)) {
    if (value == null || value === "") continue;
    url.searchParams.set(key, String(value));
  }

  const response = await fetch(url, {
    headers: {
      Accept: "application/json",
      "User-Agent": USER_AGENT,
    },
    signal,
  });
  if (!response.ok) {
    throw new Error(`Nominatim failed (${response.status})`);
  }
  return response.json();
}

async function resolveCommonsThumb(title, outerSignal) {
  if (!title) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), COMMONS_FETCH_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  outerSignal?.addEventListener?.("abort", onAbort);

  try {
    const url = new URL("https://commons.wikimedia.org/w/api.php");
    url.searchParams.set("action", "query");
    url.searchParams.set("format", "json");
    url.searchParams.set("origin", "*");
    url.searchParams.set("titles", title);
    url.searchParams.set("prop", "imageinfo");
    url.searchParams.set("iiprop", "url");
    url.searchParams.set("iiurlwidth", "480");

    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/json" },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const data = await response.json();
    const pages = data?.query?.pages;
    if (!pages || typeof pages !== "object") return null;
    const page = Object.values(pages)[0];
    if (!page || page.missing != null) return null;
    const info = page?.imageinfo?.[0];
    const thumb = info?.thumburl || info?.url;
    if (!thumb) return null;
    return {
      imageUrl: thumb,
      imageAttribution: page?.title || title,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    outerSignal?.removeEventListener?.("abort", onAbort);
  }
}

/** Only OSM-tagged photos (image / wikimedia_commons File:). No nearby geosearch. */
async function attachTaggedImages(places, signal) {
  const targets = places
    .filter((place) => place.commonsTitle && !place.imageUrl)
    .slice(0, COMMONS_IMAGE_LIMIT);
  for (const place of targets) {
    if (signal?.aborted) break;
    const image = await resolveCommonsThumb(place.commonsTitle, signal);
    delete place.commonsTitle;
    if (!image) continue;
    place.imageUrl = image.imageUrl;
    place.imageAttribution = image.imageAttribution;
  }
  for (const place of places) delete place.commonsTitle;
  return places;
}

export async function geocodePlace(
  query,
  { signal, limit = 1, countrycodes = null } = {}
) {
  const q = String(query || "").trim();
  if (!q) return { ok: false, error: "Missing query" };

  // null/omit → locale bias; "" → worldwide; "cz" → filter
  const preferred =
    countrycodes == null
      ? preferredCountryCodes()
      : countrycodes === ""
        ? undefined
        : String(countrycodes).trim().toLowerCase() || undefined;
  const preferredList = preferred
    ? preferred.split(",").map((c) => c.trim()).filter(Boolean)
    : [];

  try {
    let results = [];
    let usedQuery = q;

    const trySearch = async (countries) => {
      for (const variant of placeQueryVariants(q)) {
        const rows = await nominatimSearch(
          {
            q: variant,
            format: "json",
            addressdetails: 1,
            extratags: 1,
            limit: Math.min(8, Math.max(3, limit)),
            countrycodes: countries,
          },
          signal
        );
        const mapped = (Array.isArray(rows) ? rows : [])
          .map((row) => mapPlace(row, variant))
          .filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lng));
        if (mapped.length) {
          results = rankPlaces(mapped, preferredList);
          usedQuery = variant;
          return true;
        }
      }
      return false;
    };

    if (!(await trySearch(preferred))) {
      await trySearch(undefined);
    }

    if (!results.length) {
      return { ok: false, query: q, error: "No geocode results" };
    }

    const top = results.slice(0, Math.min(5, Math.max(1, limit)));
    return {
      ok: true,
      query: usedQuery,
      result: top[0],
      results: top,
      maps_hint: {
        navigation:
          "If the user asked for directions, call show_nav with this result's name, address, lat, lng. Then one short confirmation only — never map links/URLs, never ask for JSON.",
      },
    };
  } catch (error) {
    return { ok: false, query: q, error: error?.message || "Geocode failed" };
  }
}

async function searchPlacesOnce(q0, { signal, limit, countries }) {
  let results = [];
  let usedQuery = q0;

  for (const q of placeQueryVariants(q0)) {
    const rows = await nominatimSearch(
      {
        q,
        format: "json",
        addressdetails: 1,
        namedetails: 1,
        extratags: 1,
        limit: Math.min(20, Math.max(1, Number(limit) || 10)),
        countrycodes: countries,
      },
      signal
    );

    const mapped = (Array.isArray(rows) ? rows : [])
      .map((row) => mapPlace(row, q))
      .filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lng));

    const brand = brandToken(q);
    const branded = mapped.filter((place) => matchesBrand(place, brand));
    const pool = brand ? branded : mapped;
    const next = pool.slice(0, Math.min(10, Math.max(1, Number(limit) || 10)));
    if (next.length) {
      results = next;
      usedQuery = q;
      break;
    }
  }

  return { results, usedQuery };
}

export async function searchPlaces(
  query,
  { signal, limit = 10, countrycodes = null } = {}
) {
  const q0 = String(query || "").trim();
  if (!q0) return { ok: false, error: "Missing query" };

  const countries =
    countrycodes == null
      ? preferredCountryCodes()
      : countrycodes === ""
        ? undefined
        : String(countrycodes).trim().toLowerCase() || undefined;
  const preferredList = countries
    ? countries.split(",").map((c) => c.trim()).filter(Boolean)
    : [];

  try {
    let { results, usedQuery } = await searchPlacesOnce(q0, {
      signal,
      limit,
      countries,
    });

    if (!results.length && countries) {
      ({ results, usedQuery } = await searchPlacesOnce(q0, {
        signal,
        limit,
        countries: undefined,
      }));
    }

    if (results.length) {
      results = rankPlaces(results, preferredList).slice(
        0,
        Math.min(10, Math.max(1, Number(limit) || 10))
      );
    }

    if (!results.length) {
      return { ok: false, query: q0, error: "No places found", results: [] };
    }

    // shortcut: image attach can hang on slow commons; cap wait
    await Promise.race([
      attachTaggedImages(results, signal),
      new Promise((resolve) => setTimeout(resolve, 2_500)),
    ]);

    return {
      ok: true,
      query: usedQuery,
      count: results.length,
      results,
      maps_hint: {
        markers: results.map((place) => ({
          lat: place.lat,
          lng: place.lng,
          label: place.name,
          query: place.address,
        })),
        places_fence:
          "For listings, the UI can render these results as place cards. Do not invent ratings or photos. Short confirmation is enough.",
        navigation:
          "For directions to one of these, call show_nav with that place's name, address, lat, lng. Then one short confirmation — never hand-write map URLs/links.",
      },
    };
  } catch (error) {
    return {
      ok: false,
      query: q0,
      error: error?.message || "Place search failed",
      results: [],
    };
  }
}
