import { apiAuthHeaders } from "./accessToken";

async function api(path, { method = "GET", body } = {}) {
  const response = await fetch(path, {
    method,
    credentials: "include",
    headers: {
      ...apiAuthHeaders(),
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      data?.error?.message ||
      data?.message ||
      `API ${method} ${path} failed (${response.status})`;
    const error = new Error(message);
    error.status = response.status;
    throw error;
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

export function fetchModels() {
  return api("/api/models").then((data) => ({
    models: data.models || [],
    defaultModelId: data.defaultModelId || null,
    memoryModelId: data.memoryModelId || null,
  }));
}

export function putMemoryModel(modelId) {
  return api("/api/settings/memory-model", {
    method: "PUT",
    body: { modelId },
  }).then((data) => data.memoryModelId || null);
}

export function fetchGeocode(query) {
  return api(`/api/geocode?q=${encodeURIComponent(query)}`).then(
    (data) => data.result || null
  );
}

export function fetchProviderKeys() {
  return api("/api/settings/keys").then((data) => data.keys || null);
}

export function putProviderKeys(patch) {
  return api("/api/settings/keys", { method: "PUT", body: patch }).then(
    (data) => data.keys || null
  );
}

export function discoverProviderModels(body) {
  return api("/api/settings/discover-models", {
    method: "POST",
    body,
  }).then((data) => data.models || []);
}

export function fetchProviderModels({ kind, id } = {}) {
  const params = new URLSearchParams({ kind });
  if (id) params.set("id", id);
  return api(`/api/settings/provider-models?${params}`);
}

export function putProviderModels({ kind, id, modelIds } = {}) {
  return api("/api/settings/provider-models", {
    method: "PUT",
    body: { kind, id, modelIds },
  });
}

export function fetchOpenAiEndpoints() {
  return api("/api/settings/endpoints").then((data) => data.endpoints || []);
}

export function createOpenAiEndpoint(body) {
  return api("/api/settings/endpoints", { method: "POST", body }).then(
    (data) => data.endpoint || null
  );
}

export function updateOpenAiEndpoint(id, body) {
  return api(`/api/settings/endpoints/${encodeURIComponent(id)}`, {
    method: "PUT",
    body,
  }).then((data) => data.endpoint || null);
}

export function deleteOpenAiEndpoint(id) {
  return api(`/api/settings/endpoints/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function fetchBridgeStatus() {
  return api("/api/settings/bridge").then((data) => data.bridge || null);
}

export function putBridgeToken(token) {
  return api("/api/settings/bridge", {
    method: "PUT",
    body: { token },
  }).then((data) => data.bridge || null);
}

export async function downloadBridgeBinary() {
  const response = await fetch("/api/settings/bridge/download", {
    credentials: "include",
    headers: { ...apiAuthHeaders() },
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(
      data?.error?.message || `Download failed (${response.status})`
    );
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "AkiWisp-Bridge.zip";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
