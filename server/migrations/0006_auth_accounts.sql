-- Expand users for Better Auth, then wipe synthetic "local" tenant.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "email_verified" boolean DEFAULT false NOT NULL;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "image" text;
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone DEFAULT now() NOT NULL;

CREATE TABLE IF NOT EXISTS "session" (
  "id" text PRIMARY KEY NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "token" text NOT NULL UNIQUE,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "ip_address" text,
  "user_agent" text,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE cascade
);

CREATE TABLE IF NOT EXISTS "account" (
  "id" text PRIMARY KEY NOT NULL,
  "account_id" text NOT NULL,
  "provider_id" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "access_token" text,
  "refresh_token" text,
  "id_token" text,
  "access_token_expires_at" timestamp with time zone,
  "refresh_token_expires_at" timestamp with time zone,
  "scope" text,
  "password" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "verification" (
  "id" text PRIMARY KEY NOT NULL,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE IF NOT EXISTS "passkey" (
  "id" text PRIMARY KEY NOT NULL,
  "name" text,
  "public_key" text NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "credential_id" text NOT NULL,
  "counter" integer NOT NULL,
  "device_type" text NOT NULL,
  "backed_up" boolean NOT NULL,
  "transports" text,
  "created_at" timestamp with time zone,
  "aaguid" text
);

CREATE INDEX IF NOT EXISTS "passkey_userId_idx" ON "passkey" ("user_id");
CREATE INDEX IF NOT EXISTS "passkey_credentialID_idx" ON "passkey" ("credential_id");
CREATE INDEX IF NOT EXISTS "session_userId_idx" ON "session" ("user_id");

-- Destructive wipe of the synthetic local user (plan: fresh accounts).
DELETE FROM "messages"
WHERE "chat_id" IN (SELECT "id" FROM "chats" WHERE "user_id" = 'local');
DELETE FROM "memory_entries" WHERE "user_id" = 'local';
DELETE FROM "chats" WHERE "user_id" = 'local';
DELETE FROM "provider_secrets" WHERE "user_id" = 'local';
DELETE FROM "usage_daily"
WHERE "bucket_id" IN (
  SELECT qb."id" FROM "quota_buckets" qb
  INNER JOIN "credentials" c ON c."id" = qb."credential_id"
  WHERE c."user_id" = 'local'
);
DELETE FROM "model_grants"
WHERE "credential_id" IN (SELECT "id" FROM "credentials" WHERE "user_id" = 'local');
DELETE FROM "quota_buckets"
WHERE "credential_id" IN (SELECT "id" FROM "credentials" WHERE "user_id" = 'local');
DELETE FROM "credentials" WHERE "user_id" = 'local';
DELETE FROM "users" WHERE "id" = 'local';
