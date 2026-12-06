import { getBridgeEndpoint } from "./discover.js";

function bridgeHeaders(token, extra = {}) {
  return {
    "Content-Type": "application/json",
    ...(token ? { "X-AkiWisp-Bridge-Token": token } : {}),
    ...extra,
  };
}

export async function bridgeChatCompletion(
  messages,
  { signal, max_tokens, enable_tools = true } = {}
) {
  const endpoint = await getBridgeEndpoint();
  if (!endpoint) {
    const error = new Error("Siri bridge offline");
    error.status = 503;
    error.code = "bridge_offline";
    throw error;
  }

  const response = await fetch(`${endpoint.baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: bridgeHeaders(endpoint.token),
    body: JSON.stringify({
      model: "local_siri",
      messages,
      stream: false,
      max_tokens,
      enable_tools,
    }),
    signal,
  });

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(
      data?.error?.message || `Bridge request failed (${response.status})`
    );
    error.status = response.status;
    error.code = data?.error?.code;
    throw error;
  }

  return { data, endpoint };
}

export async function bridgeChatCompletionStream(
  messages,
  { signal, max_tokens, enable_tools = true } = {}
) {
  const endpoint = await getBridgeEndpoint();
  if (!endpoint) {
    const error = new Error("Siri bridge offline");
    error.status = 503;
    error.code = "bridge_offline";
    throw error;
  }

  const response = await fetch(`${endpoint.baseUrl}/v1/chat/completions`, {
    method: "POST",
    headers: bridgeHeaders(endpoint.token),
    body: JSON.stringify({
      model: "local_siri",
      messages,
      stream: true,
      max_tokens,
      enable_tools,
    }),
    signal,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(
      data?.error?.message || `Bridge request failed (${response.status})`
    );
    error.status = response.status;
    error.code = data?.error?.code;
    throw error;
  }

  return { response, endpoint };
}
