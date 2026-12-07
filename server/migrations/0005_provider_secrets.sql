CREATE TABLE IF NOT EXISTS "provider_secrets" (
  "user_id" text NOT NULL,
  "provider" text NOT NULL,
  "ciphertext" text NOT NULL,
  "nonce" text NOT NULL,
  "hint" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "provider_secrets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action,
  CONSTRAINT "provider_secrets_user_id_provider_pk" PRIMARY KEY ("user_id", "provider")
);
