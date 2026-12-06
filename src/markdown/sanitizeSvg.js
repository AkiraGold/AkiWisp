const BLOCKED_TAGS = new Set([
  "script",
  "foreignobject",
  "iframe",
  "object",
  "embed",
  "link",
  "meta",
  "base",
]);

export function sanitizeSvg(source) {
  const trimmed = String(source || "").trim();
  if (!trimmed) throw new Error("Empty SVG");

  const doc = new DOMParser().parseFromString(trimmed, "image/svg+xml");
  const parseError = doc.querySelector("parsererror");
  if (parseError) throw new Error("Invalid SVG");

  const root = doc.documentElement;
  if (!root || root.tagName.toLowerCase() !== "svg") {
    throw new Error("Root element must be <svg>");
  }

  const walk = (node) => {
    const children = [...node.children];
    for (const child of children) {
      const tag = child.tagName.toLowerCase();
      if (BLOCKED_TAGS.has(tag)) {
        child.remove();
        continue;
      }
      for (const attr of [...child.attributes]) {
        const name = attr.name.toLowerCase();
        const value = attr.value || "";
        if (name.startsWith("on") || name === "href" || name === "xlink:href") {
          if (/^\s*javascript:/i.test(value) || name.startsWith("on")) {
            child.removeAttribute(attr.name);
          }
        }
      }
      walk(child);
    }
  };

  walk(root);
  root.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  return new XMLSerializer().serializeToString(root);
}
