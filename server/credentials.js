import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { currentUserId } from "./authContext.js";
import { db } from "./db.js";
import {
  ANTHROPIC_PROVIDER,
  getAnthropicModel,
} from "./models/anthropicCatalog.js";
import { getBridgeEndpoint } from "./bridge/discover.js";
import {
  GROQ_PROVIDER,
  getDefaultGroqModelId,
  getGroqModel,
} from "./models/groqCatalog.js";
import {
  LOCAL_SIRI_MODEL_ID,
  LOCAL_SIRI_PROVIDER,
  SIRI_MODELS,
  getSiriModel,
} from "./models/siriCatalog.js";
import {
  credentials,
  modelGrants,
  quotaBuckets,
  usageDaily,
} from "./schema.js";
import {
  comparePickerModels,
  humanizeModelLabel,
  providerGroupLabel,
} from "./modelDiscovery.js";
import { resolveProviderKey } from "./secretsStore.js";

function safeUserSegment(userId) {
  return String(userId || "local").replace(/[^a-zA-Z0-9._-]/g, "_");
}

export async function resolveGroqKey(userId = currentUserId()) {
  return resolveProviderKey("groq", userId);
}

export async function resolveAnthropicKey(userId = currentUserId()) {
  return resolveProviderKey("anthropic", userId);
}

export async function requireGroqKey(userId = currentUserId()) {
  const key = await resolveGroqKey(userId);
  if (!key) {
    throw new Error("Missing Groq API key. Add it in Connections.");
  }
  return key;
}

export async function requireAnthropicKey(userId = currentUserId()) {
  const key = await resolveAnthropicKey(userId);
  if (!key) {
    throw new Error("Missing Anthropic API key. Add it in Connections.");
  }
  return key;
}

export async function hasGroqKey(userId = currentUserId()) {
  return Boolean(await resolveGroqKey(userId));
}

export async function hasAnthropicKey(userId = currentUserId()) {
  return Boolean(await resolveAnthropicKey(userId));
}

export function apiKeyFingerprint(rawKey) {
  if (!rawKey) {
    throw new Error("Cannot fingerprint an empty API key");
  }
  return createHash("sha256").update(String(rawKey)).digest("hex").slice(0, 24);
}

function credentialIdForProvider(userId, provider, fingerprint) {
  return `cred-${safeUserSegment(userId)}-${provider}-${fingerprint}`;
}

function bucketIdForModel(userId, fingerprint, modelId) {
  const safe = String(modelId).replace(/[^a-zA-Z0-9._-]/g, "_");
  return `bucket-${safeUserSegment(userId)}-${fingerprint}-${safe}`;
}

function grantIdForModel(userId, fingerprint, modelId) {
  const safe = String(modelId).replace(/[^a-zA-Z0-9._-]/g, "_");
  return `grant-${safeUserSegment(userId)}-${fingerprint}-${safe}`;
}

export async function ensureProviderCredentialAndGrants({
  userId,
  provider,
  label,
  rawKey,
  models,
}) {
  const fingerprint = apiKeyFingerprint(rawKey);
  const credentialId = credentialIdForProvider(userId, provider, fingerprint);

  const existingCred = await db
    .select()
    .from(credentials)
    .where(eq(credentials.id, credentialId))
    .limit(1);

  if (!existingCred.length) {
    await db.insert(credentials).values({
      id: credentialId,
      userId,
      provider,
      label,
      keyFingerprint: fingerprint,
    });
  } else if (existingCred[0].keyFingerprint !== fingerprint) {
    await db
      .update(credentials)
      .set({ keyFingerprint: fingerprint, label })
      .where(eq(credentials.id, credentialId));
  }

  const catalogIds = new Set(models.map((model) => model.id));

  for (const model of models) {
    const bucketId = bucketIdForModel(userId, fingerprint, model.id);
    const grantId = grantIdForModel(userId, fingerprint, model.id);

    const existingBucket = await db
      .select()
      .from(quotaBuckets)
      .where(eq(quotaBuckets.id, bucketId))
      .limit(1);

    if (!existingBucket.length) {
      await db.insert(quotaBuckets).values({
        id: bucketId,
        credentialId,
        scope: "per_model",
        label: model.label,
      });
    } else {
      await db
        .update(quotaBuckets)
        .set({ label: model.label })
        .where(eq(quotaBuckets.id, bucketId));
    }

    const existingGrant = await db
      .select()
      .from(modelGrants)
      .where(eq(modelGrants.id, grantId))
      .limit(1);

    if (!existingGrant.length) {
      await db.insert(modelGrants).values({
        id: grantId,
        credentialId,
        bucketId,
        modelId: model.id,
        enabled: true,
      });
    } else {
      await db
        .update(modelGrants)
        .set({
          bucketId,
          enabled: true,
        })
        .where(eq(modelGrants.id, grantId));
    }
  }

  const existingGrants = await db
    .select({ id: modelGrants.id, modelId: modelGrants.modelId })
    .from(modelGrants)
    .where(eq(modelGrants.credentialId, credentialId));

  for (const grant of existingGrants) {
    if (catalogIds.has(grant.modelId)) continue;
    await db
      .update(modelGrants)
      .set({ enabled: false })
      .where(eq(modelGrants.id, grant.id));
  }

  const siblingCreds = await db
    .select({ id: credentials.id })
    .from(credentials)
    .where(
      and(eq(credentials.userId, userId), eq(credentials.provider, provider))
    );

  for (const sibling of siblingCreds) {
    if (sibling.id === credentialId) continue;
    await db
      .update(modelGrants)
      .set({ enabled: false })
      .where(eq(modelGrants.credentialId, sibling.id));
  }

  return { credentialId, fingerprint };
}

export async function disableProviderGrants(
  provider,
  userId = currentUserId()
) {
  const creds = await db
    .select({ id: credentials.id })
    .from(credentials)
    .where(
      and(eq(credentials.userId, userId), eq(credentials.provider, provider))
    );

  for (const cred of creds) {
    await db
      .update(modelGrants)
      .set({ enabled: false })
      .where(eq(modelGrants.credentialId, cred.id));
  }
}

async function enabledModelIdsForProvider(provider, userId) {
  const rows = await db
    .select({ modelId: modelGrants.modelId })
    .from(modelGrants)
    .innerJoin(credentials, eq(modelGrants.credentialId, credentials.id))
    .where(
      and(
        eq(credentials.userId, userId),
        eq(credentials.provider, provider),
        eq(modelGrants.enabled, true)
      )
    );
  return rows.map((row) => row.modelId);
}

function grantModelsForIds(ids, discovered, catalogGet) {
  const byId = new Map(
    (Array.isArray(discovered) ? discovered : []).map((row) => [row.id, row])
  );
  return ids.map((id) => {
    const known = catalogGet?.(id);
    const row = byId.get(id);
    if (known) {
      return {
        ...known,
        label: row?.label || known.label || id,
      };
    }
    return {
      id,
      label: row?.label || id,
      default: false,
      tools: true,
    };
  });
}

async function resolveGrantModelIds({ modelIds, provider, userId }) {
  if (Array.isArray(modelIds) && modelIds.length) {
    return [...new Set(modelIds.map((id) => String(id).trim()).filter(Boolean))];
  }
  // Background refresh keeps the current enabled set.
  return enabledModelIdsForProvider(provider, userId);
}

export async function ensureGroqCredentialAndGrants(
  userId = currentUserId(),
  { modelIds = null } = {}
) {
  const rawKey = await requireGroqKey(userId);
  let discovered = [];
  try {
    const { discoverOpenAiCompatibleModels } = await import(
      "./modelDiscovery.js"
    );
    discovered = await discoverOpenAiCompatibleModels({
      baseUrl: "https://api.groq.com/openai/v1",
      apiKey: rawKey,
      cacheKey: `groq:${userId}`,
    });
  } catch (error) {
    console.warn("Groq live model list failed; using catalog:", error?.message);
  }
  const ids = await resolveGrantModelIds({
    modelIds,
    provider: GROQ_PROVIDER,
    userId,
  });
  const models = ids.length
    ? grantModelsForIds(ids, discovered, getGroqModel)
    : [];
  return ensureProviderCredentialAndGrants({
    userId,
    provider: GROQ_PROVIDER,
    label: "Groq",
    rawKey,
    models,
  });
}

export async function ensureAnthropicCredentialAndGrants(
  userId = currentUserId(),
  { modelIds = null } = {}
) {
  const rawKey = await requireAnthropicKey(userId);
  let discovered = [];
  try {
    const { discoverAnthropicModels } = await import("./modelDiscovery.js");
    discovered = await discoverAnthropicModels(rawKey);
  } catch (error) {
    console.warn(
      "Anthropic live model list failed; using catalog:",
      error?.message
    );
  }
  const ids = await resolveGrantModelIds({
    modelIds,
    provider: ANTHROPIC_PROVIDER,
    userId,
  });
  const models = ids.length
    ? grantModelsForIds(ids, discovered, getAnthropicModel)
    : [];
  return ensureProviderCredentialAndGrants({
    userId,
    provider: ANTHROPIC_PROVIDER,
    label: "Anthropic",
    rawKey,
    models,
  });
}

export async function listProviderModelOptions(
  target,
  userId = currentUserId()
) {
  const kind = String(target?.kind || "").trim();
  if (kind === "groq") {
    const rawKey = await requireGroqKey(userId);
    const { discoverOpenAiCompatibleModels } = await import(
      "./modelDiscovery.js"
    );
    const discovered = await discoverOpenAiCompatibleModels({
      baseUrl: "https://api.groq.com/openai/v1",
      apiKey: rawKey,
      cacheKey: `groq:${userId}`,
    });
    const enabled = new Set(
      await enabledModelIdsForProvider(GROQ_PROVIDER, userId)
    );
    return {
      kind: "groq",
      label: "Groq",
      models: mergeEnabledOptions(discovered, enabled),
    };
  }
  if (kind === "anthropic") {
    const rawKey = await requireAnthropicKey(userId);
    const { discoverAnthropicModels } = await import("./modelDiscovery.js");
    const discovered = await discoverAnthropicModels(rawKey);
    const enabled = new Set(
      await enabledModelIdsForProvider(ANTHROPIC_PROVIDER, userId)
    );
    return {
      kind: "anthropic",
      label: "Anthropic",
      models: mergeEnabledOptions(discovered, enabled),
    };
  }
  if (kind === "endpoint") {
    const endpointId = String(target?.id || "").trim();
    const { resolveOpenAiEndpointAuth } = await import("./openaiEndpoints.js");
    const auth = await resolveOpenAiEndpointAuth(endpointId, userId);
    if (!auth) {
      throw Object.assign(new Error("Endpoint not found"), { status: 404 });
    }
    const { discoverOpenAiCompatibleModels } = await import(
      "./modelDiscovery.js"
    );
    const discovered = await discoverOpenAiCompatibleModels({
      baseUrl: auth.baseUrl,
      apiKey: auth.apiKey,
      cacheKey: `oc:${endpointId}`,
    });
    const enabled = new Set((auth.models || []).map((row) => row.id));
    return {
      kind: "endpoint",
      id: endpointId,
      label: auth.label,
      models: mergeEnabledOptions(discovered, enabled),
    };
  }
  throw Object.assign(new Error("Unknown provider"), { status: 400 });
}

function mergeEnabledOptions(discovered, enabledIds) {
  const enabled = enabledIds instanceof Set ? enabledIds : new Set(enabledIds);
  const rows = (Array.isArray(discovered) ? discovered : []).map((row) => ({
    id: row.id,
    label: row.label || row.id,
    chat: row.chat !== false,
    enabled: enabled.has(row.id),
  }));
  const seen = new Set(rows.map((row) => row.id));
  for (const id of enabled) {
    if (seen.has(id)) continue;
    rows.push({ id, label: id, chat: true, enabled: true });
  }
  return rows;
}

export async function setProviderEnabledModels(
  target,
  modelIds,
  userId = currentUserId()
) {
  const ids = Array.isArray(modelIds)
    ? [...new Set(modelIds.map((id) => String(id || "").trim()).filter(Boolean))]
    : [];
  if (!ids.length) {
    throw Object.assign(new Error("Select at least one model"), { status: 400 });
  }
  const kind = String(target?.kind || "").trim();
  if (kind === "groq") {
    await ensureGroqCredentialAndGrants(userId, { modelIds: ids });
    return listProviderModelOptions({ kind: "groq" }, userId);
  }
  if (kind === "anthropic") {
    await ensureAnthropicCredentialAndGrants(userId, { modelIds: ids });
    return listProviderModelOptions({ kind: "anthropic" }, userId);
  }
  if (kind === "endpoint") {
    const endpointId = String(target?.id || "").trim();
    const { updateOpenAiEndpoint } = await import("./openaiEndpoints.js");
    await updateOpenAiEndpoint(endpointId, { models: ids }, userId);
    return listProviderModelOptions({ kind: "endpoint", id: endpointId }, userId);
  }
  throw Object.assign(new Error("Unknown provider"), { status: 400 });
}

export async function ensureSiriCredentialAndGrants(
  userId = currentUserId()
) {
  const { getBridgeToken } = await import("./secretsStore.js");
  const token = await getBridgeToken(userId);
  if (!token) {
    await disableProviderGrants(LOCAL_SIRI_PROVIDER, userId);
    return null;
  }
  return ensureProviderCredentialAndGrants({
    userId,
    provider: LOCAL_SIRI_PROVIDER,
    label: "Apple on-device (bridge)",
    rawKey: token,
    models: SIRI_MODELS,
  });
}

async function ensureAllProviderGrants(userId = currentUserId()) {
  if (await hasGroqKey(userId)) {
    await ensureGroqCredentialAndGrants(userId);
  } else {
    await disableProviderGrants(GROQ_PROVIDER, userId);
  }
  if (await hasAnthropicKey(userId)) {
    await ensureAnthropicCredentialAndGrants(userId);
  } else {
    await disableProviderGrants(ANTHROPIC_PROVIDER, userId);
  }
  const { ensureAllOpenAiEndpointGrants } = await import(
    "./openaiEndpoints.js"
  );
  await ensureAllOpenAiEndpointGrants(userId);
  await ensureSiriCredentialAndGrants(userId);
}

function catalogMeta(modelId) {
  return (
    getGroqModel(modelId) ||
    getAnthropicModel(modelId) ||
    getSiriModel(modelId) ||
    null
  );
}

export async function listEnabledModels(userId = currentUserId()) {
  await ensureAllProviderGrants(userId);
  const bridge = await getBridgeEndpoint(userId);
  const bridgeReady = Boolean(bridge?.token && bridge);

  const rows = await db
    .select({
      modelId: modelGrants.modelId,
      enabled: modelGrants.enabled,
      bucketId: modelGrants.bucketId,
      provider: credentials.provider,
      credentialLabel: credentials.label,
      label: quotaBuckets.label,
    })
    .from(modelGrants)
    .innerJoin(quotaBuckets, eq(modelGrants.bucketId, quotaBuckets.id))
    .innerJoin(credentials, eq(modelGrants.credentialId, credentials.id))
    .where(
      and(eq(credentials.userId, userId), eq(modelGrants.enabled, true))
    );

  const models = rows
    .filter(
      (row) => row.modelId !== LOCAL_SIRI_MODEL_ID || bridgeReady
    )
    .map((row) => {
      const meta = catalogMeta(row.modelId);
      const stored = String(row.label || "");
      const group = providerGroupLabel(row.provider, row.credentialLabel);
      let label;
      if (row.modelId.startsWith("oc:") && stored.includes(": ")) {
        const modelPart = stored.slice(stored.indexOf(": ") + 2);
        label = humanizeModelLabel(row.modelId, modelPart);
      } else {
        label = humanizeModelLabel(
          row.modelId,
          meta?.label || stored || row.modelId
        );
      }
      return {
        id: row.modelId,
        label,
        group,
        provider: row.provider,
        default: false,
        tools: meta?.tools !== false,
        bucketId: row.bucketId,
        limits: {
          packTokens: meta?.packTokens ?? null,
          packMessages: meta?.packMessages ?? null,
        },
        ...(row.modelId === LOCAL_SIRI_MODEL_ID
          ? {
              bridge: {
                source: bridge?.source || null,
                modelAvailable: bridge?.modelAvailable !== false,
              },
            }
          : {}),
      };
    })
    .sort(comparePickerModels);

  // Prefer the Groq catalog default if enabled, else the smallest enabled model.
  const preferredId = getDefaultGroqModelId();
  const smallestId = [...models].sort(
    (a, b) => (a.limits.packTokens ?? Infinity) - (b.limits.packTokens ?? Infinity)
  )[0]?.id;
  const defaultId =
    models.find((model) => model.id === preferredId)?.id || smallestId || null;
  return models.map((model) => ({
    ...model,
    default: Boolean(defaultId) && model.id === defaultId,
  }));
}

export async function resolveModelGrant(
  modelId,
  userId = currentUserId()
) {
  await ensureAllProviderGrants(userId);
  const resolvedId = String(modelId || "").trim();
  if (!resolvedId) {
    const error = new Error("Model required");
    error.status = 400;
    throw error;
  }

  const rows = await db
    .select({
      modelId: modelGrants.modelId,
      enabled: modelGrants.enabled,
      bucketId: modelGrants.bucketId,
      provider: credentials.provider,
      label: quotaBuckets.label,
    })
    .from(modelGrants)
    .innerJoin(quotaBuckets, eq(modelGrants.bucketId, quotaBuckets.id))
    .innerJoin(credentials, eq(modelGrants.credentialId, credentials.id))
    .where(
      and(
        eq(credentials.userId, userId),
        eq(modelGrants.modelId, resolvedId),
        eq(modelGrants.enabled, true)
      )
    )
    .limit(1);

  if (!rows.length) {
    const error = new Error(`Model not allowed: ${resolvedId}`);
    error.status = 400;
    throw error;
  }

  return rows[0];
}

export async function migrateLegacyApiUsageIfPresent(
  userId = currentUserId()
) {
  try {
    const rawKey = await resolveGroqKey(userId);
    if (!rawKey) return;
    const fingerprint = apiKeyFingerprint(rawKey);
    const defaultModel = getDefaultGroqModelId();
    const bucketId = bucketIdForModel(userId, fingerprint, defaultModel);
    const day = new Date().toISOString().slice(0, 10);

    const legacy = await db.execute(sql`
      select day, tokens, requests
      from api_usage
      where key_fingerprint = ${fingerprint}
      limit 1
    `);
    const row = Array.isArray(legacy)
      ? legacy[0]
      : legacy?.rows?.[0] || null;
    if (!row) return;

    await ensureGroqCredentialAndGrants(userId);
    const existing = await db
      .select()
      .from(usageDaily)
      .where(
        and(
          eq(usageDaily.bucketId, bucketId),
          eq(usageDaily.day, row.day || day)
        )
      )
      .limit(1);

    if (!existing.length) {
      await db.insert(usageDaily).values({
        bucketId,
        day: row.day || day,
        tokens: Number(row.tokens) || 0,
        requests: Number(row.requests) || 0,
        updatedAt: new Date(),
      });
    }
  } catch {}
}
