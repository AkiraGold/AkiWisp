import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { and, eq } from "drizzle-orm";
import { currentUserId } from "./authContext.js";
import { db } from "./db.js";
import { tokensMatch } from "./requestGuard.js";
import { providerSecrets } from "./schema.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const LEGACY_KEYS_PATH = path.join(__dirname, "data", "provider-keys.json");
const LEGACY_MIGRATED_PATH = `${LEGACY_KEYS_PATH}.migrated`;

const PROVIDERS = ["groq", "anthropic", "local_siri"];
export const BRIDGE_SECRET_PROVIDER = "local_siri";

let migratePromise = null;

export function normalizeKey(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

export function hintFor(raw) {
  const key = normalizeKey(raw);
  if (!key) return null;
  if (key.length <= 8) return "••••";
  return `${key.slice(0, 4)}…${key.slice(-4)}`;
}

export function loadMasterKey() {
  const raw = String(process.env.AKI_WISP_SECRETS_KEY || "").trim();
  if (!raw) {
    const error = new Error(
      "Missing AKI_WISP_SECRETS_KEY. Generate a 32-byte key (base64) and add it to .env."
    );
    error.code = "SECRETS_KEY_MISSING";
    throw error;
  }

  let key;
  try {
    key = Buffer.from(raw, "base64");
  } catch {
    key = null;
  }
  if (!key || key.length !== 32) {
    const hex = Buffer.from(raw, "hex");
    if (hex.length === 32) key = hex;
  }
  if (!key || key.length !== 32) {
    const error = new Error(
      "AKI_WISP_SECRETS_KEY must be 32 bytes (base64 or hex)."
    );
    error.code = "SECRETS_KEY_INVALID";
    throw error;
  }
  return key;
}

export function encryptSecret(plaintext) {
  const key = loadMasterKey();
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, nonce);
  const encrypted = Buffer.concat([
    cipher.update(String(plaintext), "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return {
    ciphertext: Buffer.concat([encrypted, tag]).toString("base64"),
    nonce: nonce.toString("base64"),
  };
}

export function decryptSecret(ciphertextB64, nonceB64) {
  const key = loadMasterKey();
  const blob = Buffer.from(String(ciphertextB64), "base64");
  const nonce = Buffer.from(String(nonceB64), "base64");
  if (blob.length < 17) {
    throw new Error("Invalid provider secret ciphertext");
  }
  const tag = blob.subarray(blob.length - 16);
  const encrypted = blob.subarray(0, blob.length - 16);
  const decipher = createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAuthTag(tag);
  return Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]).toString("utf8");
}

async function readLegacyFileKeys() {
  try {
    const raw = await readFile(LEGACY_KEYS_PATH, "utf8");
    const parsed = JSON.parse(raw);
    return {
      groq: normalizeKey(parsed?.groq),
      anthropic: normalizeKey(parsed?.anthropic),
    };
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    console.error("Failed to read legacy provider-keys.json:", error);
    return null;
  }
}

/**
 * Accounts wipe retired the synthetic `local` user. Leftover plaintext key
 * files are renamed away — re-add keys in Settings after sign-in.
 */
export async function migrateLegacyProviderKeysFile() {
  if (migratePromise) return migratePromise;
  migratePromise = (async () => {
    const legacy = await readLegacyFileKeys();
    if (!legacy) return { migrated: false };
    try {
      await rename(LEGACY_KEYS_PATH, LEGACY_MIGRATED_PATH);
      console.log(
        "Retired legacy provider-keys.json (accounts mode; add keys after sign-in)."
      );
    } catch {
      /* already gone / rename race */
    }
    return { migrated: false, reason: "accounts_no_local_import" };
  })().catch((error) => {
    migratePromise = null;
    throw error;
  });
  return migratePromise;
}

async function ensureMigrated() {
  try {
    await migrateLegacyProviderKeysFile();
  } catch (error) {
    if (
      error?.code === "SECRETS_KEY_MISSING" ||
      error?.code === "SECRETS_KEY_INVALID"
    ) {
      return;
    }
    console.error("Legacy provider key migration failed:", error);
  }
}

export async function getStoredProviderKey(provider, userId = currentUserId()) {
  if (!PROVIDERS.includes(provider)) return null;
  await ensureMigrated();

  const rows = await db
    .select()
    .from(providerSecrets)
    .where(
      and(
        eq(providerSecrets.userId, userId),
        eq(providerSecrets.provider, provider)
      )
    )
    .limit(1);

  const row = rows[0];
  if (!row) return null;
  try {
    return normalizeKey(decryptSecret(row.ciphertext, row.nonce));
  } catch (error) {
    console.error(`Failed to decrypt ${provider} key for ${userId}:`, error);
    return null;
  }
}

export async function getProviderKeyStatus(userId = currentUserId()) {
  await ensureMigrated();

  const rows = await db
    .select({
      provider: providerSecrets.provider,
      hint: providerSecrets.hint,
    })
    .from(providerSecrets)
    .where(eq(providerSecrets.userId, userId));

  const byProvider = Object.fromEntries(
    rows.map((row) => [row.provider, row.hint])
  );

  const statusFor = (provider) => {
    if (Object.prototype.hasOwnProperty.call(byProvider, provider)) {
      return {
        configured: true,
        source: "store",
        hint: byProvider[provider] || null,
      };
    }
    return { configured: false, source: null, hint: null };
  };

  return {
    groq: statusFor("groq"),
    anthropic: statusFor("anthropic"),
    local_siri: statusFor(BRIDGE_SECRET_PROVIDER),
  };
}

export async function getBridgeToken(userId = currentUserId()) {
  return getStoredProviderKey(BRIDGE_SECRET_PROVIDER, userId);
}

export async function setBridgeToken(token, userId = currentUserId()) {
  return setStoredProviderKeys(
    { [BRIDGE_SECRET_PROVIDER]: token },
    userId
  );
}

/** Match a bridge→API tool callback token to the paired account. */
export async function findUserIdForBridgeToken(provided) {
  const got = normalizeKey(provided);
  if (!got) return null;
  await ensureMigrated();
  const rows = await db
    .select()
    .from(providerSecrets)
    .where(eq(providerSecrets.provider, BRIDGE_SECRET_PROVIDER));
  for (const row of rows) {
    let token = null;
    try {
      token = normalizeKey(decryptSecret(row.ciphertext, row.nonce));
    } catch {
      continue;
    }
    if (token && tokensMatch(got, token)) return row.userId;
  }
  return null;
}

/**
 * Update stored keys for a user. Omit a field to leave it unchanged.
 * Pass null or "" to clear (provider off until re-added).
 */
export async function setStoredProviderKeys(
  patch = {},
  userId = currentUserId()
) {
  loadMasterKey();
  await ensureMigrated();

  for (const provider of PROVIDERS) {
    if (!Object.prototype.hasOwnProperty.call(patch, provider)) continue;
    const raw = normalizeKey(patch[provider]);

    if (!raw) {
      await db
        .delete(providerSecrets)
        .where(
          and(
            eq(providerSecrets.userId, userId),
            eq(providerSecrets.provider, provider)
          )
        );
      continue;
    }

    const { ciphertext, nonce } = encryptSecret(raw);
    const hint = hintFor(raw);
    const existing = await db
      .select({ provider: providerSecrets.provider })
      .from(providerSecrets)
      .where(
        and(
          eq(providerSecrets.userId, userId),
          eq(providerSecrets.provider, provider)
        )
      )
      .limit(1);

    if (existing.length) {
      await db
        .update(providerSecrets)
        .set({ ciphertext, nonce, hint, updatedAt: new Date() })
        .where(
          and(
            eq(providerSecrets.userId, userId),
            eq(providerSecrets.provider, provider)
          )
        );
    } else {
      await db.insert(providerSecrets).values({
        userId,
        provider,
        ciphertext,
        nonce,
        hint,
        updatedAt: new Date(),
      });
    }
  }

  return getProviderKeyStatus(userId);
}

export async function resolveProviderKey(
  provider,
  userId = currentUserId()
) {
  return getStoredProviderKey(provider, userId);
}
