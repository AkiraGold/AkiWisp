CREATE TABLE IF NOT EXISTS "openai_endpoints" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE cascade,
  "label" text NOT NULL,
  "base_url" text NOT NULL,
  "models" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "ciphertext" text NOT NULL,
  "nonce" text NOT NULL,
  "hint" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
