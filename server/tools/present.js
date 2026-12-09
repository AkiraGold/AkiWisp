/** Presentation tools: model → UI. No network; args are the render payload. */

function asObject(raw) {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) return { ...raw };
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return { ...parsed };
      }
    } catch {
      /* ignore */
    }
  }
  return {};
}

function parseTraceArgs(entry) {
  const fromArgs = asObject(entry?.arguments);
  if (Object.keys(fromArgs).length) return fromArgs;
  const result = entry?.result;
  if (result && typeof result === "object" && result.ok !== false) {
    const { ok: _ok, present: _present, error: _error, ...rest } = result;
    if (Object.keys(rest).length) return rest;
  }
  return {};
}

export function executeShowNav(args = {}) {
  const payload = asObject(args.payload ?? args);
  const stops = Array.isArray(payload.stops) ? payload.stops : [];
  if (!stops.length) {
    return { ok: false, error: "show_nav needs stops[]" };
  }
  return {
    ok: true,
    present: "nav",
    title: typeof payload.title === "string" ? payload.title : undefined,
    mode: payload.mode || "driving",
    providers: Array.isArray(payload.providers) ? payload.providers : ["google"],
    origin: payload.origin ?? "my_location",
    stops,
  };
}

export function executeShowPlaces(args = {}) {
  const payload = asObject(args.payload ?? args);
  const places = Array.isArray(payload.places)
    ? payload.places
    : Array.isArray(payload.results)
      ? payload.results
      : Array.isArray(payload)
        ? payload
        : [];
  if (!places.length) {
    return { ok: false, error: "show_places needs places[]" };
  }
  return {
    ok: true,
    present: "places",
    ...(typeof payload.title === "string" ? { title: payload.title } : {}),
    places,
  };
}

/** Build ```nav / ```places(+map) fences from presentation tool calls. */
export function fencesFromPresentationTrace(trace = []) {
  if (!Array.isArray(trace) || !trace.length) return "";
  const blocks = [];
  let sawNav = false;
  let sawPlaces = false;

  for (const entry of trace) {
    const name = String(entry?.name || "");
    if (name === "show_nav" && !sawNav) {
      const result = executeShowNav(parseTraceArgs(entry));
      if (!result.ok) continue;
      const { ok: _ok, present: _p, ...payload } = result;
      blocks.push(`\`\`\`nav\n${JSON.stringify(payload)}\n\`\`\``);
      sawNav = true;
      continue;
    }
    if (name === "show_places" && !sawPlaces) {
      const result = executeShowPlaces(parseTraceArgs(entry));
      if (!result.ok) continue;
      const { ok: _ok, present: _p, places, title } = result;
      const placesPayload = title ? { title, places } : { places };
      blocks.push(`\`\`\`places\n${JSON.stringify(placesPayload)}\n\`\`\``);
      const markers = places
        .map((place) => {
          const lat = Number(place?.lat ?? place?.latitude);
          const lng = Number(place?.lng ?? place?.lon ?? place?.longitude);
          if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
          const marker = { lat, lng };
          if (place?.name) marker.label = place.name;
          if (place?.address) marker.query = place.address;
          return marker;
        })
        .filter(Boolean);
      if (markers.length) {
        blocks.push(`\`\`\`map\n${JSON.stringify({ markers })}\n\`\`\``);
      }
      sawPlaces = true;
    }
  }

  return blocks.join("\n\n");
}

export function appendPresentationFences(content, trace) {
  const fences = fencesFromPresentationTrace(trace);
  if (!fences) return content;
  const text = String(content || "");
  const hasNav = /```nav\b/i.test(text);
  const hasPlaces = /```places?\b/i.test(text);
  const needed = fences
    .split(/\n\n+/)
    .filter((block) => {
      if (/^```nav\b/i.test(block)) return !hasNav;
      if (/^```places?\b/i.test(block)) return !hasPlaces;
      if (/^```map\b/i.test(block)) return !hasPlaces && !/```map\b/i.test(text);
      return true;
    })
    .join("\n\n");
  if (!needed) return text;
  const trimmed = text.trim();
  return trimmed ? `${trimmed}\n\n${needed}` : needed;
}
