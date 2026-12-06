const PROVIDER_ORDER = ["google", "apple", "waze", "here", "mapy"];

function asStop(raw) {
  if (!raw || typeof raw !== "object") return null;
  const lat = Number(raw.lat ?? raw.latitude);
  const lng = Number(raw.lng ?? raw.lon ?? raw.longitude);
  const name = String(raw.name || raw.label || raw.title || "").trim();
  const address = String(
    raw.address || raw.query || raw.place || raw.description || ""
  ).trim();
  if (!name && !address && !(Number.isFinite(lat) && Number.isFinite(lng))) {
    return null;
  }
  return {
    name: name || address || "Stop",
    address,
    lat: Number.isFinite(lat) ? lat : null,
    lng: Number.isFinite(lng) ? lng : null,
  };
}

function stopLabel(stop) {
  if (stop.address && stop.address !== stop.name) {
    return `${stop.name} · ${stop.address}`;
  }
  return stop.name;
}

function stopAddress(stop) {
  return stop.address || stop.name;
}

function enc(value) {
  return encodeURIComponent(String(value || "").trim());
}

function hasCoords(stop) {
  return stop?.lat != null && stop?.lng != null;
}

function parseOrigin(raw) {
  if (raw == null || raw === "my_location" || raw === "me" || raw === true) {
    return { kind: "my_location" };
  }
  if (typeof raw === "string") {
    const text = raw.trim();
    if (!text || /^(my[_\s-]?location|current([_\s-]?location)?|me)$/i.test(text)) {
      return { kind: "my_location" };
    }
    return { kind: "place", place: { name: text, address: text, lat: null, lng: null } };
  }
  const place = asStop(raw);
  return place ? { kind: "place", place } : { kind: "my_location" };
}

function googleOrigin(origin) {
  if (origin.kind === "my_location") return "My+Location";
  if (hasCoords(origin.place)) return `${origin.place.lat},${origin.place.lng}`;
  return enc(stopAddress(origin.place)).replace(/%20/g, "+");
}

function appleOrigin(origin) {
  if (origin.kind === "my_location") return "Current+Location";
  if (hasCoords(origin.place)) return `${origin.place.lat},${origin.place.lng}`;
  return enc(stopAddress(origin.place));
}

function buildGoogle(stops, origin, mode) {
  const travelmode = mode === "walking" ? "walking" : mode === "transit" ? "transit" : "driving";
  const last = stops[stops.length - 1];
  const destination = enc(stopAddress(last));
  const params = [
    "api=1",
    `origin=${googleOrigin(origin)}`,
    `destination=${destination}`,
    `travelmode=${travelmode}`,
  ];
  if (stops.length > 1) {
    const middles = stops.slice(0, -1).map((stop) => enc(stopAddress(stop))).join("%7C");
    params.splice(3, 0, `waypoints=${middles}`);
  }
  return [
    {
      id: "google",
      label: "Open in Google Maps",
      href: `https://www.google.com/maps/dir/?${params.join("&")}`,
    },
  ];
}

function buildApple(stops, origin, mode) {
  const travel =
    mode === "walking" ? "walking" : mode === "transit" ? "transit" : "driving";
  const last = stops[stops.length - 1];
  const params = [
    `source=${appleOrigin(origin)}`,
    `destination=${enc(stopAddress(last))}`,
    `mode=${travel}`,
  ];
  for (const stop of stops.slice(0, -1)) {
    params.push(`waypoint=${enc(stopAddress(stop))}`);
  }
  return [
    {
      id: "apple",
      label: "Open in Apple Maps",
      href: `https://maps.apple.com/directions?${params.join("&")}`,
    },
  ];
}

function wazeLiveMap(from, to) {
  return (
    `https://www.waze.com/live-map/directions?` +
    `from=ll.${from.lat},${from.lng}&to=ll.${to.lat},${to.lng}`
  );
}

function buildWaze(stops, origin) {
  // Place→place (or multi-leg tour): Live Map from=ll.&to=ll.
  if (origin.kind === "place" && hasCoords(origin.place)) {
    const points = [origin.place, ...stops].filter(hasCoords);
    if (points.length < 2) return [];
    const links = [];
    for (let i = 0; i < points.length - 1; i += 1) {
      const from = points[i];
      const to = points[i + 1];
      links.push({
        id: `waze-leg-${i}`,
        label:
          points.length === 2
            ? `Open in Waze`
            : `Waze: ${from.name || "Start"} → ${to.name}`,
        href: wazeLiveMap(from, to),
      });
    }
    return links;
  }

  // From phone GPS → each stop (official ul deeplink).
  return stops
    .map((stop, index) => {
      if (!hasCoords(stop)) return null;
      return {
        id: `waze-${index}`,
        label: `Waze → ${stop.name}`,
        href: `https://waze.com/ul?ll=${stop.lat},${stop.lng}&navigate=yes`,
      };
    })
    .filter(Boolean);
}

function buildHere(stops, origin) {
  if (!stops.every(hasCoords)) return [];
  const parts = [
    origin.kind === "my_location"
      ? "mylocation"
      : hasCoords(origin.place)
        ? `${origin.place.lat},${origin.place.lng},${enc(origin.place.name)}`
        : null,
  ];
  if (!parts[0]) return [];
  for (const stop of stops) {
    parts.push(`${stop.lat},${stop.lng},${enc(stop.name)}`);
  }
  return [
    {
      id: "here",
      label: "Open in HERE WeGo",
      href: `https://share.here.com/r/${parts.join("/")}?m=d`,
    },
  ];
}

function buildMapy(stops, origin) {
  if (!stops.every(hasCoords)) return [];

  let start;
  let middles;
  const end = stops[stops.length - 1];
  if (origin.kind === "place" && hasCoords(origin.place)) {
    start = origin.place;
    middles = stops.slice(0, -1);
  } else {
    // No GPS — route the stops in order (start=first, end=last, middles only).
    start = stops[0];
    middles = stops.slice(1, -1);
  }

  const params = [
    `start=${start.lng},${start.lat}`,
    `end=${end.lng},${end.lat}`,
    "routeType=car_fast_traffic",
  ];
  if (middles.length) {
    params.splice(
      2,
      0,
      `waypoints=${middles.map((stop) => `${stop.lng},${stop.lat}`).join(";")}`
    );
  }
  return [
    {
      id: "mapy",
      label: "Open in Mapy.com",
      href: `https://mapy.com/fnc/v1/route?${params.join("&")}`,
    },
  ];
}

const BUILDERS = {
  google: buildGoogle,
  apple: buildApple,
  waze: buildWaze,
  here: buildHere,
  mapy: buildMapy,
};

export function parseNavPayload(source) {
  const data = JSON.parse(source);
  const stops = (Array.isArray(data.stops) ? data.stops : [])
    .map(asStop)
    .filter(Boolean);
  if (!stops.length) throw new Error("Nav needs at least one stop");

  const requested = Array.isArray(data.providers)
    ? data.providers.map((p) => String(p || "").toLowerCase().trim())
    : ["google"];
  const providers = PROVIDER_ORDER.filter((id) => requested.includes(id));
  if (!providers.length) providers.push("google");

  const origin = parseOrigin(data.origin ?? data.from ?? "my_location");
  const mode = String(data.mode || data.travelmode || "driving").toLowerCase();

  const links = [];
  for (const id of providers) {
    const builder = BUILDERS[id];
    if (!builder) continue;
    links.push(...builder(stops, origin, mode));
  }

  const fromLabel =
    origin.kind === "my_location"
      ? "Current location"
      : stopLabel(origin.place);

  const notes = [];
  if (
    origin.kind === "place" &&
    !hasCoords(origin.place) &&
    providers.includes("waze") &&
    !links.some((link) => String(link.id).startsWith("waze"))
  ) {
    notes.push(
      "Waze place→place needs coordinates on the start place — geocode origin when possible."
    );
  }
  if (
    origin.kind === "place" &&
    !hasCoords(origin.place) &&
    providers.some((id) => id === "here" || id === "mapy") &&
    !links.some((link) => link.id === "here" || link.id === "mapy")
  ) {
    notes.push(
      "HERE/Mapy need coordinates for the start place — geocode origin when possible."
    );
  }

  if (!links.length) {
    links.push(...buildGoogle(stops, origin, mode));
  }

  return {
    title: typeof data.title === "string" ? data.title.trim() : "",
    stops,
    origin,
    fromLabel,
    mode,
    providers,
    links,
    notes,
    itinerary: stops.map(stopLabel),
  };
}
