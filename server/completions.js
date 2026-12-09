import {
  anthropicChatCompletion,
  anthropicChatCompletionStream,
  anthropicTextFromContent,
  anthropicToolCallsToOpenAi,
  consumeAnthropicSseAsOpenAi,
  toAnthropicTools,
} from "./anthropic.js";
import {
  bridgeChatCompletion,
  bridgeChatCompletionStream,
} from "./bridge/client.js";
import { toBridgeMessages } from "./bridge/siriTools.js";
import { resolveModelGrant } from "./credentials.js";
import { injectDateTimeIntoMessages } from "./datetime.js";
import {
  getModel,
  groqChatCompletion,
  groqChatCompletionStream,
  headerMap,
} from "./groq.js";
import {
  openAiChatCompletion,
  openAiChatCompletionStream,
} from "./openaiCompatible.js";
import {
  isOcProvider,
  ocEndpointIdFromProvider,
  parseOcModelId,
  resolveOpenAiEndpointAuth,
} from "./openaiEndpoints.js";
import { ANTHROPIC_PROVIDER } from "./models/anthropicCatalog.js";
import { GROQ_PROVIDER, modelSupportsTools } from "./models/groqCatalog.js";
import { LOCAL_SIRI_MODEL_ID, LOCAL_SIRI_PROVIDER } from "./models/siriCatalog.js";
import {
  TOOL_DEFINITIONS,
  appendPresentationFences,
  executeToolCall,
  fencesFromPresentationTrace,
} from "./tools/index.js";
import { formatCzk, formatUsd } from "./pricing.js";
import { clampMaxTokens } from "./requestGuard.js";
import {
  getUsageSnapshot,
  recordFromAnthropicUsage,
  recordFromBridgeUsage,
  recordFromGroqUsage,
} from "./usage.js";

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

function withTurnCost(appUsage, turnCostUsd) {
  if (!appUsage) return null;
  return {
    ...appUsage,
    lastRequestCostUsd: turnCostUsd,
    lastRequestCost: {
      costUsd: turnCostUsd,
      costLabel: formatUsd(turnCostUsd),
      costCzkLabel: formatCzk(turnCostUsd),
    },
  };
}

async function runGroqToolRounds(
  messages,
  { signal, enableTools, modelId, upstreamModelId, onProgress, complete }
) {
  let working = [...messages];
  let lastUsage = null;
  let lastHeaders = null;
  let appUsage = null;
  let turnCostUsd = 0;
  const trace = [];
  const runCompletion = complete || groqChatCompletion;
  const requestModel = upstreamModelId || modelId;

  if (!enableTools) {
    return {
      messages: working,
      trace,
      usage: null,
      headers: null,
      appUsage: null,
      turnCostUsd: 0,
      doneContent: null,
    };
  }

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    onProgress?.({ type: "status", status: "tools", round: round + 1 });
    const { data, headers } = await runCompletion(
      {
        messages: working,
        tools: TOOL_DEFINITIONS,
        tool_choice: "auto",
        temperature: 0.2,
      },
      { signal, model: requestModel }
    );

    lastUsage = data.usage || lastUsage;
    lastHeaders = headers;
    appUsage = await recordFromGroqUsage(data.usage || {}, headers, modelId);
    turnCostUsd += Number(appUsage?.lastRequestCostUsd) || 0;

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
        appUsage: withTurnCost(appUsage, turnCostUsd),
        turnCostUsd,
        doneContent: content,
      };
    }

    working.push({
      role: "assistant",
      content: message.content || null,
      tool_calls: toolCalls,
    });

    for (const call of toolCalls) {
      const result = await executeToolCall(call);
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
    appUsage: withTurnCost(appUsage, turnCostUsd),
    turnCostUsd,
    doneContent: null,
  };
}

async function runAnthropicToolRounds(
  messages,
  { signal, enableTools, modelId, onProgress }
) {
  let working = [...messages];
  let lastUsage = null;
  let lastHeaders = null;
  let appUsage = null;
  let turnCostUsd = 0;
  const trace = [];

  if (!enableTools) {
    return {
      messages: working,
      trace,
      usage: null,
      headers: null,
      appUsage: null,
      turnCostUsd: 0,
      doneContent: null,
    };
  }

  const tools = toAnthropicTools(TOOL_DEFINITIONS);

  for (let round = 0; round < MAX_TOOL_ROUNDS; round += 1) {
    onProgress?.({ type: "status", status: "tools", round: round + 1 });
    const { data, headers } = await anthropicChatCompletion(
      {
        model: modelId,
        messages: working,
        tools,
      },
      { signal }
    );

    lastUsage = data.usage || lastUsage;
    lastHeaders = headers;
    appUsage = await recordFromAnthropicUsage(data.usage || {}, headers, modelId);
    turnCostUsd += Number(appUsage?.lastRequestCostUsd) || 0;

    const toolCalls = anthropicToolCallsToOpenAi(data.content);
    if (!toolCalls.length) {
      return {
        messages: working,
        trace,
        usage: lastUsage,
        headers: lastHeaders,
        appUsage: withTurnCost(appUsage, turnCostUsd),
        turnCostUsd,
        doneContent: anthropicTextFromContent(data.content),
      };
    }

    working.push({
      role: "assistant",
      content: anthropicTextFromContent(data.content) || null,
      tool_calls: toolCalls,
    });

    for (const call of toolCalls) {
      const result = await executeToolCall(call);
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
    appUsage: withTurnCost(appUsage, turnCostUsd),
    turnCostUsd,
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

function emitDoneContent(controller, encoder, text) {
  const chunkSize = 48;
  for (let i = 0; i < text.length; i += chunkSize) {
    const delta = text.slice(i, i + chunkSize);
    sseWrite(controller, encoder, {
      choices: [{ delta: { content: delta } }],
    });
  }
}

async function forwardBridgeSse(response, controller, encoder) {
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
        if (parsed?.error?.message) {
          throw new Error(parsed.error.message);
        }
      } catch (error) {
        if (error instanceof SyntaxError) {
          // ignore partial JSON
        } else {
          throw error;
        }
      }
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

async function handleSiriCompletions(
  c,
  {
    messages,
    wantStream,
    maxTokens,
    modelId,
    signal,
    enableTools,
  }
) {
  const bridgeOpts = {
    signal,
    max_tokens: maxTokens,
    enable_tools: enableTools,
  };

  const bridgeMessages = toBridgeMessages(messages);

  try {
    if (!wantStream) {
      const { data } = await bridgeChatCompletion(bridgeMessages, bridgeOpts);
      const appUsage = await recordFromBridgeUsage(data.usage || {}, null, modelId);
      return c.json({
        ...data,
        model: data.model || modelId,
        app_usage: appUsage,
      });
    }

    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      async start(controller) {
        try {
          sseWrite(controller, encoder, { type: "status", status: "start" });
          if (enableTools) {
            sseWrite(controller, encoder, {
              type: "status",
              status: "tools",
              round: 1,
            });
          }
          const { response } = await bridgeChatCompletionStream(
            bridgeMessages,
            bridgeOpts
          );
          const usagePayload = await forwardBridgeSse(
            response,
            controller,
            encoder
          );
          const appUsage = await recordFromBridgeUsage(
            usagePayload || {},
            null,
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
          const message =
            error?.code === "bridge_offline" ||
            /bridge offline/i.test(error?.message || "")
              ? "Siri bridge offline"
              : error?.message || "Chat failed";
          sseWrite(controller, encoder, {
            error: {
              message,
              code: error?.code || "bridge_offline",
            },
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
    const offline =
      error?.code === "bridge_offline" ||
      /bridge offline/i.test(error?.message || "");
    return c.json(
      {
        error: {
          message: offline
            ? "Siri bridge offline"
            : error?.message || "Chat failed",
          code: offline ? "bridge_offline" : undefined,
        },
      },
      error?.status || (offline ? 503 : 500)
    );
  }
}

export async function handleChatCompletions(c) {
  const body = await c.req.json().catch(() => ({}));
  const incoming = Array.isArray(body.messages) ? body.messages : [];
  if (!incoming.length) {
    return c.json({ error: { message: "messages required" } }, 400);
  }

  if (body.model === LOCAL_SIRI_MODEL_ID) {
    return c.json(
      {
        error: {
          message:
            "The Apple helper is not a chat model. Cloud models call it through the ask_helper tool.",
        },
      },
      400
    );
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

  if (
    grant.provider !== GROQ_PROVIDER &&
    grant.provider !== ANTHROPIC_PROVIDER &&
    grant.provider !== LOCAL_SIRI_PROVIDER &&
    !isOcProvider(grant.provider)
  ) {
    return c.json(
      { error: { message: `Unsupported provider: ${grant.provider}` } },
      400
    );
  }

  const modelId = grant.modelId;
  const isAnthropic = grant.provider === ANTHROPIC_PROVIDER;
  const isSiri = grant.provider === LOCAL_SIRI_PROVIDER;
  const isOc = isOcProvider(grant.provider);
  let openAiOpts = null;
  if (isOc) {
    const parsed = parseOcModelId(modelId);
    const endpointId =
      parsed?.endpointId || ocEndpointIdFromProvider(grant.provider);
    const auth = endpointId
      ? await resolveOpenAiEndpointAuth(endpointId)
      : null;
    if (!auth || !parsed?.upstreamModel) {
      return c.json(
        { error: { message: "OpenAI-compatible endpoint missing or invalid" } },
        400
      );
    }
    openAiOpts = {
      baseUrl: auth.baseUrl,
      apiKey: auth.apiKey,
      model: parsed.upstreamModel,
    };
  }
  const completeOpenAi = (reqBody, opts = {}) =>
    openAiChatCompletion(reqBody, { ...opts, ...openAiOpts });
  const streamOpenAi = (reqBody, opts = {}) =>
    openAiChatCompletionStream(reqBody, { ...opts, ...openAiOpts });
  const enableTools =
    body.enable_tools !== false &&
    body.stream === true &&
    modelSupportsTools(modelId);
  const wantStream = Boolean(body.stream);
  const maxTokens = clampMaxTokens(body.max_tokens);
  const messages = injectDateTimeIntoMessages(incoming);
  const signal = c.req.raw.signal;
  try {
    if (isSiri) {
      return await handleSiriCompletions(c, {
        messages,
        wantStream,
        maxTokens,
        modelId,
        signal,
        enableTools,
      });
    }

    if (!wantStream) {
      if (isAnthropic) {
        const { data, headers } = await anthropicChatCompletion(
          {
            model: modelId,
            messages,
            max_tokens: maxTokens,
          },
          { signal }
        );
        const appUsage = await recordFromAnthropicUsage(
          data.usage || {},
          headers,
          modelId
        );
        return c.json({
          id: data.id,
          model: data.model || modelId,
          choices: [
            {
              message: {
                role: "assistant",
                content: anthropicTextFromContent(data.content),
              },
            },
          ],
          usage: {
            prompt_tokens: Number(data.usage?.input_tokens) || 0,
            completion_tokens: Number(data.usage?.output_tokens) || 0,
            total_tokens:
              (Number(data.usage?.input_tokens) || 0) +
              (Number(data.usage?.output_tokens) || 0),
          },
          app_usage: appUsage,
        });
      }

      const { data, headers } = isOc
        ? await completeOpenAi(
            {
              messages,
              max_tokens: maxTokens,
              temperature: body.temperature,
            },
            { signal }
          )
        : await groqChatCompletion(
            {
              messages,
              max_tokens: maxTokens,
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
          model: data.model || (isOc ? openAiOpts.model : getModel(modelId)),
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
          const toolPass = isAnthropic
            ? await runAnthropicToolRounds(messages, {
                signal,
                enableTools,
                modelId,
                onProgress: (event) => sseWrite(controller, encoder, event),
              })
            : await runGroqToolRounds(messages, {
                signal,
                enableTools,
                modelId,
                upstreamModelId: isOc ? openAiOpts.model : undefined,
                onProgress: (event) => sseWrite(controller, encoder, event),
                complete: isOc ? completeOpenAi : undefined,
              });

          if (toolPass.trace.length) {
            sseWrite(controller, encoder, {
              type: "tool_trace",
              trace: toolPass.trace,
            });
          }

          if (typeof toolPass.doneContent === "string") {
            emitDoneContent(
              controller,
              encoder,
              appendPresentationFences(
                toolPass.doneContent,
                toolPass.trace
              )
            );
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

          if (isAnthropic) {
            const response = await anthropicChatCompletionStream(
              {
                model: modelId,
                messages: finalMessages,
                max_tokens: maxTokens,
              },
              { signal }
            );
            const usagePayload = await consumeAnthropicSseAsOpenAi(
              response,
              controller,
              encoder
            );
            const appUsage = await recordFromAnthropicUsage(
              usagePayload || {},
              response.headers,
              modelId
            );
            const turnCostUsd =
              (Number(toolPass.turnCostUsd) || 0) +
              (Number(appUsage.lastRequestCostUsd) || 0);
            const presentationSuffix = fencesFromPresentationTrace(
              toolPass.trace
            );
            if (presentationSuffix) {
              emitDoneContent(
                controller,
                encoder,
                `\n\n${presentationSuffix}`
              );
            }
            sseWrite(controller, encoder, {
              type: "app_usage",
              usage: withTurnCost(appUsage, turnCostUsd),
            });
          } else {
            const response = isOc
              ? await streamOpenAi(
                  {
                    messages: finalMessages,
                    temperature: body.temperature,
                    max_tokens: maxTokens,
                  },
                  { signal }
                )
              : await groqChatCompletionStream(
                  {
                    messages: finalMessages,
                    temperature: body.temperature,
                    max_tokens: maxTokens,
                  },
                  { signal, model: modelId }
                );

            const usagePayload = await consumeGroqSseAndForward(
              response,
              controller,
              encoder
            );
            const presentationSuffix = fencesFromPresentationTrace(
              toolPass.trace
            );
            if (presentationSuffix) {
              emitDoneContent(
                controller,
                encoder,
                `\n\n${presentationSuffix}`
              );
            }
            const appUsage = await recordFromGroqUsage(
              usagePayload || {},
              response.headers,
              modelId
            );
            const turnCostUsd =
              (Number(toolPass.turnCostUsd) || 0) +
              (Number(appUsage.lastRequestCostUsd) || 0);
            sseWrite(controller, encoder, {
              type: "app_usage",
              usage: withTurnCost(appUsage, turnCostUsd),
            });
          }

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
