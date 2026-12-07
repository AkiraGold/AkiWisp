import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { currentUserId } from "./authContext.js";
import { db } from "./db.js";
import {
  ANTHROPIC_MODELS,
  ANTHROPIC_PROVIDER,
  getAnthropicModel,
} from "./models/anthropicCatalog.js";
import { getBridgeEndpoint } from "./bridge/discover.js";
import {
  GROQ_MODELS,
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
    throw new Error("Missing Groq API key. Add it in Settings → Keys.");
  }
  return key;
}

export async function requireAnthropicKey(userId = currentUserId()) {
  const key = await resolveAnthropicKey(userId);
  if (!key) {
    throw new Error("Missing Anthropic API key. Add it in Settings → Keys.");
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

async function ensureProviderCredentialAndGrants({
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
        rpd: model.rpd,
        tpd: model.tpd,
        tpm: model.tpm,
      });
    } else {
      await db
        .update(quotaBuckets)
        .set({
          label: model.label,
          rpd: model.rpd,
          tpd: model.tpd,
          tpm: model.tpm,
        })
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

export async function ensureGroqCredentialAndGrants(
  userId = currentUserId()
) {
  const rawKey = await requireGroqKey(userId);
  return ensureProviderCredentialAndGrants({
    userId,
    provider: GROQ_PROVIDER,
    label: "Groq",
    rawKey,
    models: GROQ_MODELS,
  });
}

export async function ensureAnthropicCredentialAndGrants(
  userId = currentUserId()
) {
  const rawKey = await requireAnthropicKey(userId);
  return ensureProviderCredentialAndGrants({
    userId,
    provider: ANTHROPIC_PROVIDER,
    label: "Anthropic",
    rawKey,
    models: ANTHROPIC_MODELS,
  });
}

export async function ensureSiriCredentialAndGrants(
  userId = currentUserId()
) {
  return ensureProviderCredentialAndGrants({
    userId,
    provider: LOCAL_SIRI_PROVIDER,
    label: "Apple on-device (bridge)",
    rawKey: "local-siri-bridge",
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
  const bridge = await getBridgeEndpoint();

  const rows = await db
    .select({
      modelId: modelGrants.modelId,
      enabled: modelGrants.enabled,
      bucketId: modelGrants.bucketId,
      provider: credentials.provider,
      rpd: quotaBuckets.rpd,
      tpd: quotaBuckets.tpd,
      tpm: quotaBuckets.tpm,
      label: quotaBuckets.label,
    })
    .from(modelGrants)
    .innerJoin(quotaBuckets, eq(modelGrants.bucketId, quotaBuckets.id))
    .innerJoin(credentials, eq(modelGrants.credentialId, credentials.id))
    .where(
      and(eq(credentials.userId, userId), eq(modelGrants.enabled, true))
    );

  const defaultId = getDefaultGroqModelId();
  return rows
    .filter(
      (row) => row.modelId !== LOCAL_SIRI_MODEL_ID || Boolean(bridge)
    )
    .map((row) => {
      const meta = catalogMeta(row.modelId);
      return {
        id: row.modelId,
        label: row.label || meta?.label || row.modelId,
        provider: row.provider,
        default: row.modelId === defaultId,
        tools: meta?.tools !== false,
        bucketId: row.bucketId,
        limits: {
          rpd: row.rpd,
          tpd: row.tpd,
          tpm: row.tpm,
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
    .sort(
      (a, b) =>
        Number(b.default) - Number(a.default) || a.label.localeCompare(b.label)
    );
}

export async function resolveModelGrant(
  modelId,
  userId = currentUserId()
) {
  await ensureAllProviderGrants(userId);
  const resolvedId = modelId || getDefaultGroqModelId();

  const rows = await db
    .select({
      modelId: modelGrants.modelId,
      enabled: modelGrants.enabled,
      bucketId: modelGrants.bucketId,
      provider: credentials.provider,
      rpd: quotaBuckets.rpd,
      tpd: quotaBuckets.tpd,
      tpm: quotaBuckets.tpm,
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
