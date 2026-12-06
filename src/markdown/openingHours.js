const DAY_INDEX = {
  su: 0,
  mo: 1,
  tu: 2,
  we: 3,
  th: 4,
  fr: 5,
  sa: 6,
};

function parseDayToken(token) {
  const key = String(token || "")
    .trim()
    .slice(0, 2)
    .toLowerCase();
  return DAY_INDEX[key] ?? null;
}

function expandDays(spec) {
  const value = String(spec || "").trim().toLowerCase();
  if (!value || value === "ph") return [];
  if (value.includes("-")) {
    const [startRaw, endRaw] = value.split("-");
    const start = parseDayToken(startRaw);
    const end = parseDayToken(endRaw);
    if (start == null || end == null) return [];
    const days = [];
    let cursor = start;
    for (let i = 0; i < 7; i += 1) {
      days.push(cursor);
      if (cursor === end) break;
      cursor = (cursor + 1) % 7;
    }
    return days;
  }
  const day = parseDayToken(value);
  return day == null ? [] : [day];
}

function parseTime(token) {
  const match = String(token || "")
    .trim()
    .match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 24 || minutes > 59) return null;
  if (hours === 24 && minutes !== 0) return null;
  return hours * 60 + minutes;
}

function parseTimeRange(spec) {
  const value = String(spec || "").trim().toLowerCase();
  if (!value || value === "off" || value === "closed") return { off: true };
  if (value === "open" || value === "24/7") {
    return { start: 0, end: 24 * 60 };
  }
  const [startRaw, endRaw] = value.split("-");
  const start = parseTime(startRaw);
  const end = parseTime(endRaw);
  if (start == null || end == null) return null;
  return { start, end: end === 0 ? 24 * 60 : end };
}

/**
 * Best-effort OSM opening_hours → likely open/closed.
 * Handles common forms like `Mo-Fr 08:00-21:00; Sa-Su 09:00-21:00` and `24/7`.
 * Returns null when the string is too complex / unparseable.
 */
export function openingStatus(openingHours, now = new Date()) {
  const raw = String(openingHours || "").trim();
  if (!raw) return null;
  if (/^24\/7$/i.test(raw)) {
    return { open: true, label: "Likely open now", confidence: "low" };
  }

  // Skip rules we don't try to interpret.
  if (/\|/.test(raw) || /\b(?:sunrise|sunset|dawn|dusk|SH|PH)\b/i.test(raw)) {
    return null;
  }

  const day = now.getDay(); // 0=Sun
  const minutes = now.getHours() * 60 + now.getMinutes();
  const rules = raw.split(";").map((part) => part.trim()).filter(Boolean);
  if (!rules.length) return null;

  let matched = false;
  let open = false;
  let understoodAny = false;

  for (const rule of rules) {
    if (/^24\/7$/i.test(rule)) {
      understoodAny = true;
      matched = true;
      open = true;
      continue;
    }

    const bits = rule.split(/\s+/).filter(Boolean);
    if (bits.length < 2) return null;

    const daySpecs = bits[0].split(",").map((part) => part.trim());
    const days = daySpecs.flatMap(expandDays);
    if (!days.length) return null;

    const ranges = [];
    for (const timeSpec of bits.slice(1).join(" ").split(",")) {
      const range = parseTimeRange(timeSpec.trim());
      if (!range) return null;
      ranges.push(range);
    }
    if (!ranges.length) return null;
    understoodAny = true;

    if (!days.includes(day)) continue;
    matched = true;

    for (const range of ranges) {
      if (range.off) {
        open = false;
        continue;
      }
      if (range.end < range.start) {
        if (minutes >= range.start || minutes < range.end) open = true;
      } else if (minutes >= range.start && minutes < range.end) {
        open = true;
      }
    }
  }

  if (!understoodAny || !matched) {
    if (understoodAny) {
      return { open: false, label: "Likely closed now", confidence: "low" };
    }
    return null;
  }

  return {
    open,
    label: open ? "Likely open now" : "Likely closed now",
    confidence: "low",
  };
}
