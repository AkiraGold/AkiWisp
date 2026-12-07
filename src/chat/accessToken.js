const STORAGE_KEY = "akiwisp_api_access_token";

export function getApiAccessToken() {
  try {
    return String(sessionStorage.getItem(STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function setApiAccessToken(token) {
  const value = String(token || "").trim();
  try {
    if (value) sessionStorage.setItem(STORAGE_KEY, value);
    else sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    /* sessionStorage unavailable */
  }
  return value;
}

export function apiAuthHeaders() {
  const token = getApiAccessToken();
  return token ? { "X-AkiWisp-Api-Token": token } : {};
}
