const LOWER_IS_BETTER =
  /\b(power|watt|watts|\bw\b|draw|consumption|usage|latency|ping|rtt|delay|temp|temperature|heat|error|errors|loss|noise|cost|price|load|queue|jam|drop|drops|packet\s*loss)\b/i;

function signedDirection(delta) {
  const text = String(delta || "").trim();
  if (!text) return 0;
  if (/^[+\u2191]/.test(text) || /\b(up|gain|increase|higher)\b/i.test(text)) {
    return 1;
  }
  if (
    /^[-\u2212\u2193]/.test(text) ||
    /\b(down|drop|decrease|lower)\b/i.test(text)
  ) {
    return -1;
  }
  const n = Number(text.replace(/[^0-9.+-]/g, ""));
  if (Number.isFinite(n) && n > 0) return 1;
  if (Number.isFinite(n) && n < 0) return -1;
  return 0;
}

function explicitTone(raw) {
  const value = String(raw || "")
    .trim()
    .toLowerCase();
  if (!value) return null;
  if (["up", "good", "ok", "positive", "green", "success"].includes(value)) {
    return "rich-stats__delta--up";
  }
  if (
    ["down", "bad", "danger", "negative", "red", "error", "warn"].includes(value)
  ) {
    return "rich-stats__delta--down";
  }
  if (["neutral", "muted", "none", "flat"].includes(value)) return "";
  return null;
}

export function deltaToneClass(delta, label = "", toneOverride = null) {
  const override = explicitTone(toneOverride);
  if (override !== null) return override;

  const text = String(delta || "").trim();
  if (!text) return "";

  if (/\b(good|better|improved)\b/i.test(text) && !/^[+\u2191-\u2212\u2193]/.test(text)) {
    return "rich-stats__delta--up";
  }
  if (/\b(bad|worse|degraded)\b/i.test(text) && !/^[+\u2191-\u2212\u2193]/.test(text)) {
    return "rich-stats__delta--down";
  }

  const dir = signedDirection(text);
  if (!dir) return "";

  const invert = LOWER_IS_BETTER.test(String(label || ""));
  const good = invert ? dir < 0 : dir > 0;
  return good ? "rich-stats__delta--up" : "rich-stats__delta--down";
}
