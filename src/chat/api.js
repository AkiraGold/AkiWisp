async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      data?.error?.message || data?.message || `API ${method} ${path} failed (${response.status})`;
    throw new Error(message);
  }
  return data;
}

export function fetchChats() {
  return api("/api/chats").then((data) => data.chats || []);
}

export function putChats(chats) {
  return api("/api/chats", { method: "PUT", body: { chats } }).then(
    (data) => data.chats || []
  );
}

export function fetchMemoryEntries() {
  return api("/api/memory").then((data) => data.entries || []);
}

export function putMemoryEntries(entries) {
  return api("/api/memory", { method: "PUT", body: { entries } }).then(
    (data) => data.entries || []
  );
}

export function importLocalData({ chats = [], entries = [] } = {}) {
  return api("/api/import/local", {
    method: "POST",
    body: { chats, entries },
  });
}

export function fetchHealth() {
  return api("/api/health");
}

export function fetchUsage(modelId = null) {
  const query = modelId
    ? `?model=${encodeURIComponent(modelId)}`
    : "";
  return api(`/api/usage${query}`).then((data) => data.usage || null);
}

export function fetchModels() {
  return api("/api/models").then((data) => ({
    models: data.models || [],
    defaultModelId: data.defaultModelId || null,
  }));
}

export function fetchGeocode(query) {
  return api(`/api/geocode?q=${encodeURIComponent(query)}`).then(
    (data) => data.result || null
  );
}
