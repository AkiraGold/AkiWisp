import { resolveModelGrant } from "./credentials.js";
import { injectDateTimeIntoMessages } from "./datetime.js";
import {
  getModel,
  groqChatCompletion,
  groqChatCompletionStream,
  headerMap,
} from "./groq.js";
import { GROQ_PROVIDER, modelSupportsTools } from "./models/groqCatalog.js";
import { countrycodesFromAcceptLanguage } from "./locale.js";
import { TOOL_DEFINITIONS, executeToolCall } from "./tools/index.js";
import { getUsageSnapshot, recordFromGroqUsage } from "./usage.js";

const MAX_TOOL_ROUNDS = 4;
const MAX_TOOL_RESULT_CHARS = 3_500;

function sseWrite(controller, encoder, payload) {
  controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
}

function compactToolResult(result) {
  const raw = JSON.stringify(result ?? null);
  if (raw.length <= MAX_TOOL_RESULT_CHARS) return raw;

  if (result && typeof result === "object") {
    const next = { ...result };
    if (typeof next.text === "string" && next.text.length > 1_500) {
      next.text = `${next.text.slice(0, 1_500)}…`;
    }
    if (Array.isArray(next.results)) {
      next.results = next.results.slice(0, 5).map((item) => ({
        title: item?.title,
        url: item?.url,
        snippet: String(item?.snippet || "").slice(0, 180),
      }));
    }
    const trimmed = JSON.stringify(next);
    if (trimmed.length <= MAX_TOOL_RESULT_CHARS) return trimmed;
  }

  return `${raw.slice(0, MAX_TOOL_RESULT_CHARS - 1)}…`;
}

function flattenMessagesForFinalAnswer(messages, trace = []) {
  const base = [];
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    if (message.role === "tool") continue;
    if (message.role === "assistant" && Array.isArray(message.tool_calls)) {
      continue;
    }
    base.push({
      role: message.role,
      content:
        typeof message.content === "string"
          ? message.content
          : message.content == null
            ? ""
            : String(message.content),
    });
  }

  if (trace.length) {
    const lines = trace.map((item, index) => {
      const args =
        typeof item.arguments === "string"
          ? item.arguments
          : JSON.stringify(item.arguments || {});
      const result = compactToolResult(item.result);
      return `${index + 1}. ${item.name || "tool"}(${args}) → ${result}`;
    });
    base.push({
      role: "assistant",
      content: `Tool results:\n${lines.join("\n")}`,
    });
  }

  base.push({
    role: "user",
    content:
      "Using the tool results above, give the final answer to my latest question now. Do not call tools.",
  });
  return base;
}

async function runToolRounds(
  messages,
  { signal, enableTools, modelId, onProgress, defaultCountrycodes = null }
) {
  let working = [...messages];
  let lastUsage = null;
  let lastHeaders = null;
  let appUsage = null;
  const trace = [];

  if (!enableTools) {
    return {
      messages: working,
      trace,
      usage: null,
      headers: null,
      appUsage: null,
      doneContent: null,
    };
  }

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    onProgress?.({ type: "status", status: "tools", round: round + 1 });
    const { data, headers } = await groqChatCompletion(
      {
        messages: working,
        tools: TOOL_DEFINITIONS,
        tool_choice: "auto",
        temperature: 0.2,
      },
      { signal, model: modelId }
    );

    lastUsage = data.usage || lastUsage;
    lastHeaders = headers;
    appUsage = await recordFromGroqUsage(data.usage || {}, headers, modelId);

    const message = data.choices?.[0]?.message;
    if (!message) break;

    const toolCalls = message.tool_calls;
    if (!Array.isArray(toolCalls) || toolCalls.length === 0) {
      const content = message.content || "";
      return {
        messages: working,
        trace,
        usage: lastUsage,
        headers: lastHeaders,
        appUsage,
        doneContent: content,
      };
    }

    working.push({
      role: "assistant",
      content: message.content || null,
      tool_calls: toolCalls,
    });

    for (const call of toolCalls) {
      const result = await executeToolCall(call, { defaultCountrycodes });
      const content = compactToolResult(result);
      trace.push({
        name: call.function?.name,
        arguments: call.function?.arguments,
        result,
      });
      working.push({
        role: "tool",
        tool_call_id: call.id,
        content,
      });
    }
  }

  return {
    messages: working,
    trace,
    usage: lastUsage,
    headers: lastHeaders,
    appUsage,
    doneContent: null,
  };
}

async function consumeGroqSseAndForward(response, controller, encoder) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let usagePayload = null;

  const forwardEvent = (rawEvent) => {
    const lines = rawEvent.split("\n");
    let skip = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (payload === "[DONE]") {
        skip = true;
        continue;
      }
      if (!payload) continue;
      try {
        const parsed = JSON.parse(payload);
        if (parsed?.usage) usagePayload = parsed.usage;
      } catch {}
    }
    if (!skip && rawEvent.trim()) {
      controller.enqueue(encoder.encode(`${rawEvent}\n\n`));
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
      forwardEvent(event);
      separatorIndex = buffer.indexOf("\n\n");
    }
  }
  if (buffer.trim()) forwardEvent(buffer);

  return usagePayload;
}

export async function handleChatCompletions(c) {
  const body = await c.req.json().catch(() => ({}));
  const incoming = Array.isArray(body.messages) ? body.messages : [];
  if (!incoming.length) {
    return c.json({ error: { message: "messages required" } }, 400);
  }

  let grant;
  try {
    grant = await resolveModelGrant(body.model);
  } catch (error) {
    return c.json(
      { error: { message: error?.message || "Invalid model" } },
      error?.status || 400
    );
  }

  if (grant.provider === "local_siri") {
    return c.json(
      { error: { message: "Siri bridge offline", code: "bridge_offline" } },
      503
    );
  }

  if (grant.provider !== GROQ_PROVIDER) {
    return c.json(
      { error: { message: `Unsupported provider: ${grant.provider}` } },
      400
    );
  }

  const modelId = grant.modelId;
  const enableTools =
    body.enable_tools !== false &&
    body.stream === true &&
    modelSupportsTools(modelId);
  const wantStream = Boolean(body.stream);
  const messages = injectDateTimeIntoMessages(incoming);
  const signal = c.req.raw.signal;
  const defaultCountrycodes = countrycodesFromAcceptLanguage(
    c.req.header("accept-language")
  );

  try {
    if (!wantStream) {
      const { data, headers } = await groqChatCompletion(
        {
          messages,
          max_tokens: body.max_tokens,
          temperature: body.temperature,
        },
        { signal, model: modelId }
      );
      const appUsage = await recordFromGroqUsage(
        data.usage || {},
        headers,
        modelId
      );
      return c.json(
        {
          ...data,
          model: data.model || getModel(modelId),
          app_usage: appUsage,
        },
        200,
        Object.fromEntries(
          Object.entries(headerMap(headers)).filter(([key]) =>
            key.toLowerCase().startsWith("x-ratelimit")
          )
        )
      );
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          sseWrite(controller, encoder, { type: "status", status: "start" });
          const toolPass = await runToolRounds(messages, {
            signal,
            enableTools,
            modelId,
            defaultCountrycodes,
            onProgress: (event) => sseWrite(controller, encoder, event),
          });

          if (toolPass.trace.length) {
            sseWrite(controller, encoder, {
              type: "tool_trace",
              trace: toolPass.trace,
            });
          }

          if (typeof toolPass.doneContent === "string") {
            const chunkSize = 48;
            const text = toolPass.doneContent;
            for (let i = 0; i < text.length; i += chunkSize) {
              const delta = text.slice(i, i + chunkSize);
              sseWrite(controller, encoder, {
                choices: [{ delta: { content: delta } }],
              });
            }
            if (toolPass.usage) {
              sseWrite(controller, encoder, { usage: toolPass.usage });
            }
            const appUsage =
              toolPass.appUsage ||
              (await getUsageSnapshot(modelId, toolPass.headers));
            sseWrite(controller, encoder, {
              type: "app_usage",
              usage: appUsage,
            });
            controller.enqueue(encoder.encode("data: [DONE]\n\n"));
            controller.close();
            return;
          }

          const finalMessages = flattenMessagesForFinalAnswer(
            toolPass.messages,
            toolPass.trace
          );
          const response = await groqChatCompletionStream(
            {
              messages: finalMessages,
              temperature: body.temperature,
              max_tokens: body.max_tokens,
            },
            { signal, model: modelId }
          );

          const usagePayload = await consumeGroqSseAndForward(
            response,
            controller,
            encoder
          );
          const appUsage = await recordFromGroqUsage(
            usagePayload || {},
            response.headers,
            modelId
          );
          sseWrite(controller, encoder, {
            type: "app_usage",
            usage: appUsage,
          });
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        } catch (error) {
          if (error?.name === "AbortError") {
            controller.close();
            return;
          }
          sseWrite(controller, encoder, {
            error: { message: error?.message || "Chat failed" },
          });
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          controller.close();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    return c.json(
      { error: { message: error?.message || "Chat failed" } },
      error?.status || 500
    );
  }
}
