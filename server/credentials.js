import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "./db.js";
import {
  GROQ_MODELS,
  GROQ_PROVIDER,
  getDefaultGroqModelId,
  getGroqModel,
} from "./models/groqCatalog.js";
import {
  credentials,
  modelGrants,
  quotaBuckets,
  usageDaily,
} from "./schema.js";
import { LOCAL_USER_ID } from "./user.js";

export function requireGroqKey() {
  const key = process.env.GROQ_API_KEY || process.env.VITE_GROQ_API_KEY;
  if (!key) {
    throw new Error(
      "Missing GROQ_API_KEY. Add it to .env and restart the API server."
    );
  }
  return key;
}

export function apiKeyFingerprint(rawKey = requireGroqKey()) {
  return createHash("sha256").update(String(rawKey)).digest("hex").slice(0, 24);
}

function credentialIdForFingerprint(fingerprint) {
  return `cred-groq-${fingerprint}`;
}

function bucketIdForModel(fingerprint, modelId) {
  const safe = String(modelId).replace(/[^a-zA-Z0-9._-]/g, "_");
  return `bucket-${fingerprint}-${safe}`;
}

function grantIdForModel(fingerprint, modelId) {
  const safe = String(modelId).replace(/[^a-zA-Z0-9._-]/g, "_");
  return `grant-${fingerprint}-${safe}`;
}

export async function ensureGroqCredentialAndGrants() {
  const fingerprint = apiKeyFingerprint();
  const credentialId = credentialIdForFingerprint(fingerprint);

  const existingCred = await db
    .select()
    .from(credentials)
    .where(eq(credentials.id, credentialId))
    .limit(1);

  if (!existingCred.length) {
    await db.insert(credentials).values({
      id: credentialId,
      userId: LOCAL_USER_ID,
      provider: GROQ_PROVIDER,
      label: "Groq (env)",
      keyFingerprint: fingerprint,
    });
  } else if (existingCred[0].keyFingerprint !== fingerprint) {
    await db
      .update(credentials)
      .set({ keyFingerprint: fingerprint, label: "Groq (env)" })
      .where(eq(credentials.id, credentialId));
  }

  const catalogIds = new Set(GROQ_MODELS.map((model) => model.id));

  for (const model of GROQ_MODELS) {
    const bucketId = bucketIdForModel(fingerprint, model.id);
    const grantId = grantIdForModel(fingerprint, model.id);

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

  return { credentialId, fingerprint };
}

export async function listEnabledModels() {
  await ensureGroqCredentialAndGrants();
  const fingerprint = apiKeyFingerprint();
  const credentialId = credentialIdForFingerprint(fingerprint);

  const rows = await db
    .select({
      modelId: modelGrants.modelId,
      enabled: modelGrants.enabled,
      bucketId: modelGrants.bucketId,
      rpd: quotaBuckets.rpd,
      tpd: quotaBuckets.tpd,
      tpm: quotaBuckets.tpm,
      label: quotaBuckets.label,
    })
    .from(modelGrants)
    .innerJoin(quotaBuckets, eq(modelGrants.bucketId, quotaBuckets.id))
    .where(
      and(
        eq(modelGrants.credentialId, credentialId),
        eq(modelGrants.enabled, true)
      )
    );

  const defaultId = getDefaultGroqModelId();
  return rows
    .map((row) => ({
      id: row.modelId,
      label: row.label || getGroqModel(row.modelId)?.label || row.modelId,
      provider: GROQ_PROVIDER,
      default: row.modelId === defaultId,
      tools: getGroqModel(row.modelId)?.tools !== false,
      bucketId: row.bucketId,
      limits: {
        rpd: row.rpd,
        tpd: row.tpd,
        tpm: row.tpm,
      },
    }))
    .sort((a, b) => Number(b.default) - Number(a.default) || a.label.localeCompare(b.label));
}

export async function resolveModelGrant(modelId) {
  await ensureGroqCredentialAndGrants();
  const resolvedId = modelId || getDefaultGroqModelId();
  const fingerprint = apiKeyFingerprint();
  const credentialId = credentialIdForFingerprint(fingerprint);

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
        eq(modelGrants.credentialId, credentialId),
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

export async function migrateLegacyApiUsageIfPresent() {
  try {
    const fingerprint = apiKeyFingerprint();
    const defaultModel = getDefaultGroqModelId();
    const bucketId = bucketIdForModel(fingerprint, defaultModel);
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

    await ensureGroqCredentialAndGrants();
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
