import { requireAnthropicKey } from "./credentials.js";
import { TOOL_DEFINITIONS } from "./tools/index.js";

const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";
const ANTHROPIC_VERSION = "2026-10-21";
const DEFAULT_MAX_TOKENS = 8_192;

export function toAnthropicTools(definitions = TOOL_DEFINITIONS) {
  return definitions.map((item) => ({
    name: item.function.name,
    description: item.function.description,
    input_schema: item.function.parameters || {
      type: "object",
      properties: {},
    },
  }));
}

export function splitSystemMessages(messages = []) {
  const systemParts = [];
  const rest = [];
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    if (message.role === "system") {
      const text =
        typeof message.content === "string"
          ? message.content
          : message.content == null
            ? ""
            : String(message.content);
      if (text.trim()) systemParts.push(text);
      continue;
    }
    rest.push(message);
  }
  return {
    system: systemParts.join("\n\n"),
    messages: rest,
  };
}

function asTextContent(content) {
  if (typeof content === "string") return content;
  if (content == null) return "";
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        if (typeof block === "string") return block;
        if (block?.type === "text") return block.text || "";
        return "";
      })
      .join("");
  }
  return String(content);
}

export function toAnthropicMessages(messages = []) {
  const out = [];
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    if (message.role === "system") continue;

    if (message.role === "tool") {
      const toolResult = {
        type: "tool_result",
        tool_use_id: message.tool_call_id,
        content: asTextContent(message.content),
      };
      const last = out[out.length - 1];
      if (last?.role === "user" && Array.isArray(last.content)) {
        last.content.push(toolResult);
      } else {
        out.push({ role: "user", content: [toolResult] });
      }
      continue;
    }

    if (message.role === "assistant" && Array.isArray(message.tool_calls)) {
      const blocks = [];
      const text = asTextContent(message.content).trim();
      if (text) blocks.push({ type: "text", text });
      for (const call of message.tool_calls) {
        let input = {};
        try {
          input =
            typeof call.function?.arguments === "string"
              ? JSON.parse(call.function.arguments || "{}")
              : call.function?.arguments || {};
        } catch {
          input = {};
        }
        blocks.push({
          type: "tool_use",
          id: call.id,
          name: call.function?.name,
          input,
        });
      }
      out.push({ role: "assistant", content: blocks });
      continue;
    }

    if (message.role === "user" || message.role === "assistant") {
      out.push({
        role: message.role,
        content: asTextContent(message.content),
      });
    }
  }

  const merged = [];
  for (const message of out) {
    const prev = merged[merged.length - 1];
    if (!prev || prev.role !== message.role) {
      merged.push(message);
      continue;
    }
    if (typeof prev.content === "string" && typeof message.content === "string") {
      prev.content = `${prev.content}\n\n${message.content}`;
      continue;
    }
    const prevBlocks = Array.isArray(prev.content)
      ? prev.content
      : [{ type: "text", text: String(prev.content || "") }];
    const nextBlocks = Array.isArray(message.content)
      ? message.content
      : [{ type: "text", text: String(message.content || "") }];
    prev.content = [...prevBlocks, ...nextBlocks];
  }

  if (merged[0]?.role === "assistant") {
    merged.unshift({ role: "user", content: "(continued)" });
  }

  return merged;
}

export function anthropicToolCallsToOpenAi(content = []) {
  return (Array.isArray(content) ? content : [])
    .filter((block) => block?.type === "tool_use")
    .map((block) => ({
      id: block.id,
      type: "function",
      function: {
        name: block.name,
        arguments: JSON.stringify(block.input ?? {}),
      },
    }));
}

export function anthropicTextFromContent(content = []) {
  return (Array.isArray(content) ? content : [])
    .filter((block) => block?.type === "text")
    .map((block) => block.text || "")
    .join("");
}

async function fetchAnthropic(body, { signal, stream = false } = {}) {
  const key = await requireAnthropicKey();
  const response = await fetch(ANTHROPIC_URL, {
    method: "POST",
    headers: {
      "x-api-key": key,
      "anthropic-version": ANTHROPIC_VERSION,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ ...body, stream }),
    signal,
  });

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const message =
      data?.error?.message || `Anthropic request failed (${response.status})`;
    throw Object.assign(new Error(message), {
      status: response.status,
      payload: data,
    });
  }

  return response;
}

export async function anthropicChatCompletion(
  {
    messages,
    tools,
    max_tokens = DEFAULT_MAX_TOKENS,
    model,
  },
  { signal } = {}
) {
  const { system, messages: withoutSystem } = splitSystemMessages(messages);
  const body = {
    model,
    max_tokens,
    messages: toAnthropicMessages(withoutSystem),
    ...(system ? { system } : {}),
    ...(tools?.length ? { tools, tool_choice: { type: "auto" } } : {}),
    output_config: { effort: "low" },
    cache_control: { type: "ephemeral" },
  };

  const response = await fetchAnthropic(body, { signal, stream: false });
  const data = await response.json();
  return { data, headers: response.headers };
}

export async function anthropicChatCompletionStream(
  {
    messages,
    max_tokens = DEFAULT_MAX_TOKENS,
    model,
  },
  { signal } = {}
) {
  const { system, messages: withoutSystem } = splitSystemMessages(messages);
  const body = {
    model,
    max_tokens,
    messages: toAnthropicMessages(withoutSystem),
    ...(system ? { system } : {}),
    output_config: { effort: "low" },
    cache_control: { type: "ephemeral" },
  };
  return fetchAnthropic(body, { signal, stream: true });
}

export async function consumeAnthropicSseAsOpenAi(
  response,
  controller,
  encoder
) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let usagePayload = null;

  const emitText = (text) => {
    if (!text) return;
    controller.enqueue(
      encoder.encode(
        `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`
      )
    );
  };

  const handleEvent = (rawEvent) => {
    const lines = rawEvent.split("\n");
    let eventType = "message";
    let dataLine = "";
    for (const line of lines) {
      if (line.startsWith("event:")) eventType = line.slice(6).trim();
      if (line.startsWith("data:")) dataLine += line.slice(5).trim();
    }
    if (!dataLine) return;
    let parsed;
    try {
      parsed = JSON.parse(dataLine);
    } catch {
      return;
    }

    if (
      eventType === "content_block_delta" &&
      parsed?.delta?.type === "text_delta"
    ) {
      emitText(parsed.delta.text || "");
    }
    if (eventType === "message_delta" && parsed?.usage) {
      usagePayload = {
        ...(usagePayload || {}),
        ...parsed.usage,
      };
    }
    if (eventType === "message_start" && parsed?.message?.usage) {
      usagePayload = {
        ...(usagePayload || {}),
        ...parsed.message.usage,
      };
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let separatorIndex = buffer.indexOf("\n\n");
    while (separatorIndex !== -1) {
      const event = buffer.slice(0, separatorIndex);
      buffer = buffer.slice(separatorIndex + 2);
      handleEvent(event);
      separatorIndex = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) handleEvent(buffer);

  return usagePayload;
}
