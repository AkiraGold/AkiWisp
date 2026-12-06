const STRING_FIELDS = [
  "phone",
  "mobile",
  "website",
  "email",
  "facebook",
  "instagram",
  "openingHours",
  "category",
  "cuisine",
  "brand",
  "operator",
  "description",
  "wheelchair",
  "outdoorSeating",
  "takeaway",
  "delivery",
  "driveThrough",
  "internetAccess",
  "smoking",
  "fee",
  "reservation",
  "level",
  "wikipedia",
  "imageUrl",
  "imageAttribution",
];

function str(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function asPlace(raw) {
  if (!raw || typeof raw !== "object") return null;
  const lat = Number(raw.lat ?? raw.latitude);
  const lng = Number(raw.lng ?? raw.lon ?? raw.longitude);
  const name = String(raw.name || raw.label || raw.title || "").trim();
  const address = String(raw.address || raw.query || raw.place || "").trim();
  if (!name && !address && !(Number.isFinite(lat) && Number.isFinite(lng))) {
    return null;
  }

  const place = {
    name: name || address || "Place",
    address,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  };

  for (const key of STRING_FIELDS) {
    const alt =
      key === "openingHours"
        ? raw.opening_hours || raw.hours
        : key === "website"
          ? raw.url
          : key === "phone"
            ? raw.telephone
            : key === "category"
              ? raw.cuisine || raw.type || raw.class
              : key === "imageUrl"
                ? raw.image || raw.thumb
                : key === "imageAttribution"
                  ? raw.attribution
                  : null;
    place[key] = str(raw[key] ?? alt);
  }

  if (!place.category) {
    place.category = str(raw.type || raw.class);
  }

  return place;
}

function directionsHref(place) {
  if (place.address) {
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
      place.address
    )}&travelmode=driving`;
  }
  if (place.lat != null && place.lng != null) {
    return `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lng}&travelmode=driving`;
  }
  return null;
}

function socialHref(kind, value) {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  if (kind === "facebook") {
    return `https://facebook.com/${value.replace(/^@/, "")}`;
  }
  if (kind === "instagram") {
    return `https://instagram.com/${value.replace(/^@/, "")}`;
  }
  return null;
}

function wikipediaHref(value) {
  if (!value) return null;
  if (/^https?:\/\//i.test(value)) return value;
  const match = String(value).match(/^([a-z]{2,3}):(.+)$/i);
  if (match) {
    return `https://${match[1]}.wikipedia.org/wiki/${encodeURIComponent(
      match[2].replace(/ /g, "_")
    )}`;
  }
  return `https://en.wikipedia.org/wiki/${encodeURIComponent(
    value.replace(/ /g, "_")
  )}`;
}

const FACT_LABELS = [
  ["brand", "Brand"],
  ["operator", "Operator"],
  ["cuisine", "Cuisine"],
  ["level", "Floor"],
  ["wheelchair", "Wheelchair"],
  ["outdoorSeating", "Outdoor seating"],
  ["takeaway", "Takeaway"],
  ["delivery", "Delivery"],
  ["driveThrough", "Drive-through"],
  ["internetAccess", "Internet"],
  ["smoking", "Smoking"],
  ["fee", "Fee"],
  ["reservation", "Reservation"],
];

export function placeFacts(place) {
  const facts = [];
  for (const [key, label] of FACT_LABELS) {
    const value = place[key];
    if (!value) continue;
    facts.push({ key, label, value });
  }
  if (place.description) {
    facts.push({
      key: "description",
      label: "Notes",
      value: place.description,
    });
  }
  return facts;
}

export function parsePlacesPayload(source) {
  const data = JSON.parse(source);
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.places)
      ? data.places
      : Array.isArray(data?.results)
        ? data.results
        : null;
  if (!list) throw new Error("Places payload needs a places array");

  const places = list.map(asPlace).filter(Boolean);
  if (!places.length) throw new Error("No valid places");

  return {
    title: typeof data?.title === "string" ? data.title.trim() : "",
    places: places.map((place) => ({
      ...place,
      directionsHref: directionsHref(place),
      facebookHref: socialHref("facebook", place.facebook),
      instagramHref: socialHref("instagram", place.instagram),
      wikipediaHref: wikipediaHref(place.wikipedia),
      facts: placeFacts(place),
    })),
  };
}
