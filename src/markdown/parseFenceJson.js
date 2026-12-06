function stripBomAndFences(source) {
  let text = String(source ?? "").trim();
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const fenced = text.match(/^```(?:json|ui)?\s*([\s\S]*?)```$/i);
  if (fenced) text = fenced[1].trim();
  return text;
}

function softenModelJson(text) {
  return text
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/,\s*([\]}])/g, "$1")
    .replace(/}\s*,\s*"type"\s*:/g, '},{"type":');
}

function balanceBrackets(text) {
  let out = "";
  let inString = false;
  let escape = false;
  const stack = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === "\\") escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === "{" || ch === "[") {
      stack.push(ch);
      out += ch;
      continue;
    }
    if (ch === "}" || ch === "]") {
      const open = ch === "}" ? "{" : "[";
      const top = stack[stack.length - 1];
      if (top === open) {
        stack.pop();
        out += ch;
      }
      continue;
    }
    out += ch;
  }

  while (stack.length) {
    const open = stack.pop();
    out += open === "{" ? "}" : "]";
  }
  return out;
}

export function parseFenceJson(source) {
  const raw = stripBomAndFences(source);
  const attempts = [raw, softenModelJson(raw)];
  attempts.push(balanceBrackets(softenModelJson(raw)));

  let lastError = null;
  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("Invalid JSON");
}
