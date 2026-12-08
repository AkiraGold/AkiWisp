import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { currentUserId } from "./authContext.js";
import {
  disableProviderGrants,
  ensureProviderCredentialAndGrants,
} from "./credentials.js";
import { db } from "./db.js";
import { humanizeModelLabel } from "./modelDiscovery.js";
import { normalizeOpenAiBaseUrl } from "./openaiCompatible.js";
import { openaiEndpoints } from "./schema.js";
import {
  decryptSecret,
  encryptSecret,
  hintFor,
  loadMasterKey,
  normalizeKey,
} from "./secretsStore.js";

export const OC_PROVIDER_PREFIX = "openai_compat:";

export function ocProviderId(endpointId) {
  return `${OC_PROVIDER_PREFIX}${endpointId}`;
}

export function isOcProvider(provider) {
  return String(provider || "").startsWith(OC_PROVIDER_PREFIX);
}

export function ocEndpointIdFromProvider(provider) {
  if (!isOcProvider(provider)) return null;
  return String(provider).slice(OC_PROVIDER_PREFIX.length) || null;
}

export function ocModelId(endpointId, upstreamModel) {
  return `oc:${endpointId}:${upstreamModel}`;
}

export function parseOcModelId(modelId) {
  const raw = String(modelId || "");
  if (!raw.startsWith("oc:")) return null;
  const rest = raw.slice(3);
  const idx = rest.indexOf(":");
  if (idx <= 0) return null;
  const endpointId = rest.slice(0, idx);
  const upstreamModel = rest.slice(idx + 1).trim();
  if (!endpointId || !upstreamModel) return null;
  return { endpointId, upstreamModel };
}

function normalizeModels(models) {
  const list = Array.isArray(models) ? models : [];
  const out = [];
  const seen = new Set();
  for (const entry of list) {
    const id =
      typeof entry === "string"
        ? entry.trim()
        : String(entry?.id || entry?.model || "").trim();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const preferred =
      typeof entry === "string" ? "" : String(entry?.label || "").trim();
    out.push({ id, label: humanizeModelLabel(id, preferred) });
  }
  return out;
}

function publicEndpoint(row) {
  return {
    id: row.id,
    label: row.label,
    baseUrl: row.baseUrl,
    models: normalizeModels(row.models),
    hint: row.hint || null,
    configured: true,
    updatedAt: row.updatedAt,
  };
}

async function syncEndpointGrants(row, rawKey, userId) {
  const models = normalizeModels(row.models).map((model) => ({
    id: ocModelId(row.id, model.id),
    label: `${row.label}: ${model.label}`,
    rpd: null,
    tpd: null,
    tpm: null,
  }));
  if (!models.length) {
    await disableProviderGrants(ocProviderId(row.id), userId);
    return;
  }
  await ensureProviderCredentialAndGrants({
    userId,
    provider: ocProviderId(row.id),
    label: row.label,
    rawKey,
    models,
  });
}

export async function listOpenAiEndpoints(userId = currentUserId()) {
  const rows = await db
    .select()
    .from(openaiEndpoints)
    .where(eq(openaiEndpoints.userId, userId));
  return rows
    .map(publicEndpoint)
    .sort((a, b) => a.label.localeCompare(b.label));
}

export async function getOpenAiEndpointRow(id, userId = currentUserId()) {
  const rows = await db
    .select()
    .from(openaiEndpoints)
    .where(
      and(eq(openaiEndpoints.id, id), eq(openaiEndpoints.userId, userId))
    )
    .limit(1);
  return rows[0] || null;
}

export async function resolveOpenAiEndpointAuth(
  endpointId,
  userId = currentUserId()
) {
  const row = await getOpenAiEndpointRow(endpointId, userId);
  if (!row) return null;
  try {
    const apiKey = normalizeKey(decryptSecret(row.ciphertext, row.nonce));
    if (!apiKey) return null;
    return {
      id: row.id,
      label: row.label,
      baseUrl: row.baseUrl,
      apiKey,
      models: normalizeModels(row.models),
    };
  } catch (error) {
    console.error(`Failed to decrypt OpenAI endpoint ${endpointId}:`, error);
    return null;
  }
}

export async function createOpenAiEndpoint(
  { label, baseUrl, models, apiKey } = {},
  userId = currentUserId()
) {
  loadMasterKey();
  const name = String(label || "").trim();
  const key = normalizeKey(apiKey);
  const modelList = normalizeModels(models);
  if (!name) throw Object.assign(new Error("Label required"), { status: 400 });
  if (!key) throw Object.assign(new Error("API key required"), { status: 400 });
  if (!modelList.length) {
    throw Object.assign(new Error("Add at least one model id"), { status: 400 });
  }
  const storedBase = String(baseUrl || "").trim().replace(/\/+$/, "");
  try {
    normalizeOpenAiBaseUrl(storedBase);
  } catch (error) {
    throw Object.assign(new Error(error.message || "Invalid base URL"), {
      status: 400,
    });
  }

  const id = randomUUID().replace(/-/g, "").slice(0, 16);
  const { ciphertext, nonce } = encryptSecret(key);
  const row = {
    id,
    userId,
    label: name,
    baseUrl: storedBase,
    models: modelList,
    ciphertext,
    nonce,
    hint: hintFor(key),
    updatedAt: new Date(),
  };
  await db.insert(openaiEndpoints).values(row);
  await syncEndpointGrants(row, key, userId);
  return publicEndpoint(row);
}

export async function updateOpenAiEndpoint(
  id,
  { label, baseUrl, models, apiKey } = {},
  userId = currentUserId()
) {
  loadMasterKey();
  const existing = await getOpenAiEndpointRow(id, userId);
  if (!existing) {
    throw Object.assign(new Error("Endpoint not found"), { status: 404 });
  }

  const next = {
    ...existing,
    label:
      label !== undefined ? String(label || "").trim() : existing.label,
    baseUrl:
      baseUrl !== undefined
        ? String(baseUrl || "").trim().replace(/\/+$/, "")
        : existing.baseUrl,
    models:
      models !== undefined ? normalizeModels(models) : normalizeModels(existing.models),
    updatedAt: new Date(),
  };
  if (!next.label) {
    throw Object.assign(new Error("Label required"), { status: 400 });
  }
  if (!next.models.length) {
    throw Object.assign(new Error("Add at least one model id"), { status: 400 });
  }
  normalizeOpenAiBaseUrl(next.baseUrl);

  let rawKey = normalizeKey(decryptSecret(existing.ciphertext, existing.nonce));
  if (apiKey !== undefined) {
    const key = normalizeKey(apiKey);
    if (key) {
      const sealed = encryptSecret(key);
      next.ciphertext = sealed.ciphertext;
      next.nonce = sealed.nonce;
      next.hint = hintFor(key);
      rawKey = key;
    }
  }
  if (!rawKey) {
    throw Object.assign(new Error("API key required"), { status: 400 });
  }

  await db
    .update(openaiEndpoints)
    .set({
      label: next.label,
      baseUrl: next.baseUrl,
      models: next.models,
      ciphertext: next.ciphertext,
      nonce: next.nonce,
      hint: next.hint,
      updatedAt: next.updatedAt,
    })
    .where(
      and(eq(openaiEndpoints.id, id), eq(openaiEndpoints.userId, userId))
    );

  await syncEndpointGrants(next, rawKey, userId);
  return publicEndpoint(next);
}

export async function deleteOpenAiEndpoint(id, userId = currentUserId()) {
  const existing = await getOpenAiEndpointRow(id, userId);
  if (!existing) {
    throw Object.assign(new Error("Endpoint not found"), { status: 404 });
  }
  await disableProviderGrants(ocProviderId(id), userId);
  await db
    .delete(openaiEndpoints)
    .where(
      and(eq(openaiEndpoints.id, id), eq(openaiEndpoints.userId, userId))
    );
  return { ok: true };
}

export async function ensureAllOpenAiEndpointGrants(userId = currentUserId()) {
  const rows = await db
    .select()
    .from(openaiEndpoints)
    .where(eq(openaiEndpoints.userId, userId));
  for (const row of rows) {
    try {
      const key = normalizeKey(decryptSecret(row.ciphertext, row.nonce));
      if (!key) {
        await disableProviderGrants(ocProviderId(row.id), userId);
        continue;
      }
      await syncEndpointGrants(row, key, userId);
    } catch (error) {
      console.error(`OpenAI endpoint grant sync failed (${row.id}):`, error);
    }
  }
}
