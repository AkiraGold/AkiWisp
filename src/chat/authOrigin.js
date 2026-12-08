// WebAuthn rejects IP rpIDs — keep loopback traffic on `localhost`.
export function preferLocalhostHref(href = window.location.href) {
  try {
    const url = new URL(href);
    if (
      url.hostname === "127.0.0.1" ||
      url.hostname === "[::1]" ||
      url.hostname === "::1"
    ) {
      url.hostname = "localhost";
      return url.href;
    }
  } catch {
    /* ignore */
  }
  return href;
}

export function authAppOrigin() {
  return new URL(preferLocalhostHref()).origin;
}

export function redirectLoopbackIpToLocalhost() {
  const next = preferLocalhostHref();
  if (next !== window.location.href) {
    window.location.replace(next);
    return true;
  }
  return false;
}
