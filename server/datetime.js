export function getTimeZone() {
  return (
    process.env.TZ ||
    Intl.DateTimeFormat().resolvedOptions().timeZone ||
    "UTC"
  );
}

export function getCurrentDateTime() {
  const now = new Date();
  const timeZone = getTimeZone();
  const local = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
    timeZoneName: "short",
  }).format(now);

  return {
    iso: now.toISOString(),
    unix: Math.floor(now.getTime() / 1000),
    timeZone,
    local,
  };
}

export function formatDateTimeSystemLine() {
  const { iso, timeZone, local } = getCurrentDateTime();
  return `Current date/time: ${local} (${iso}, timezone ${timeZone}). Treat this as authoritative for "today" / "now" questions.`;
}

export function injectDateTimeIntoMessages(messages = []) {
  const line = formatDateTimeSystemLine();
  const next = messages.map((message) => ({ ...message }));
  const systemIndex = next.findIndex((message) => message.role === "system");
  if (systemIndex === -1) {
    next.unshift({ role: "system", content: line });
    return next;
  }
  const content = String(next[systemIndex].content || "");
  if (content.includes("Current date/time:")) {
    next[systemIndex] = {
      ...next[systemIndex],
      content: content.replace(/Current date\/time:[^\n]*/g, line.trim()),
    };
  } else {
    next[systemIndex] = {
      ...next[systemIndex],
      content: `${content.trim()}\n\n${line}`,
    };
  }
  return next;
}
