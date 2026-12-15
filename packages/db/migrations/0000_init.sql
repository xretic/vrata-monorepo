-- B1.2: first schema. Reviewed as SQL (docs/architecture/data-model.md#migrations-policy).
-- Runs as vrata_owner. The "vrata" schema, the roles and the citext extension already exist:
-- infra/postgres/init/10-roles.sh creates them, so the generated CREATE SCHEMA was removed.
--> statement-breakpoint
CREATE TABLE "vrata"."audit_events" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "vrata"."audit_events_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"realm_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_type" text NOT NULL,
	"actor_id" text,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"ip" "inet",
	"user_agent" text,
	"request_id" text,
	"outcome" text NOT NULL,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"prev_hash" "bytea",
	"hash" "bytea" NOT NULL,
	CONSTRAINT "audit_events_actor_type_valid" CHECK (actor_type in ('user', 'admin', 'client', 'system')),
	CONSTRAINT "audit_events_outcome_valid" CHECK (outcome in ('success', 'failure')),
	CONSTRAINT "audit_events_hash_length" CHECK (octet_length(hash) = 32),
	CONSTRAINT "audit_events_prev_hash_length" CHECK (prev_hash is null or octet_length(prev_hash) = 32)
);
--> statement-breakpoint
CREATE TABLE "vrata"."email_tokens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"token_hash" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	CONSTRAINT "email_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "email_tokens_purpose_valid" CHECK (purpose in ('verify_email', 'reset_password')),
	CONSTRAINT "email_tokens_hash_length" CHECK (octet_length(token_hash) = 32)
);
--> statement-breakpoint
CREATE TABLE "vrata"."oidc_clients" (
	"id" text PRIMARY KEY NOT NULL,
	"realm_id" uuid NOT NULL,
	"metadata" jsonb NOT NULL,
	"secret_enc" "bytea",
	"first_party" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vrata"."oidc_payloads" (
	"realm_id" uuid NOT NULL,
	"type" text NOT NULL,
	"id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"grant_id" text,
	"uid" text,
	"user_code" text,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	CONSTRAINT "oidc_payloads_pkey" PRIMARY KEY("realm_id","type","id")
);
--> statement-breakpoint
CREATE TABLE "vrata"."password_credentials" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"hash" text NOT NULL,
	"must_change" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "password_credentials_hash_phc" CHECK (hash like '$argon2id$%')
);
--> statement-breakpoint
CREATE TABLE "vrata"."realms" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"slug" text NOT NULL,
	"display_name" text NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"branding" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "realms_slug_unique" UNIQUE("slug"),
	CONSTRAINT "realms_slug_format" CHECK (slug ~ '^[a-z0-9-]{2,32}$')
);
--> statement-breakpoint
CREATE TABLE "vrata"."roles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"realm_id" uuid NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "roles_realm_name_key" UNIQUE("realm_id","name"),
	CONSTRAINT "roles_realm_id_id_key" UNIQUE("realm_id","id")
);
--> statement-breakpoint
CREATE TABLE "vrata"."signing_keys" (
	"kid" text PRIMARY KEY NOT NULL,
	"realm_id" uuid NOT NULL,
	"alg" text NOT NULL,
	"private_jwk_enc" "bytea" NOT NULL,
	"public_jwk" jsonb NOT NULL,
	"state" text DEFAULT 'next' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"activated_at" timestamp with time zone,
	"retired_at" timestamp with time zone,
	CONSTRAINT "signing_keys_alg_valid" CHECK (alg in ('RS256', 'ES256')),
	CONSTRAINT "signing_keys_state_valid" CHECK (state in ('next', 'active', 'retired'))
);
--> statement-breakpoint
CREATE TABLE "vrata"."totp_credentials" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"user_id" uuid NOT NULL,
	"secret_enc" "bytea" NOT NULL,
	"last_used_step" bigint,
	"label" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "vrata"."user_roles" (
	"realm_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	CONSTRAINT "user_roles_pkey" PRIMARY KEY("user_id","role_id")
);
--> statement-breakpoint
CREATE TABLE "vrata"."users" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"realm_id" uuid NOT NULL,
	"email" "citext" NOT NULL,
	"email_verified_at" timestamp with time zone,
	"display_name" text,
	"status" text DEFAULT 'active' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login_at" timestamp with time zone,
	CONSTRAINT "users_realm_id_id_key" UNIQUE("realm_id","id"),
	CONSTRAINT "users_status_valid" CHECK (status in ('active', 'disabled'))
);
--> statement-breakpoint
ALTER TABLE "vrata"."audit_events" ADD CONSTRAINT "audit_events_realm_id_realms_id_fk" FOREIGN KEY ("realm_id") REFERENCES "vrata"."realms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."email_tokens" ADD CONSTRAINT "email_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "vrata"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."oidc_clients" ADD CONSTRAINT "oidc_clients_realm_id_realms_id_fk" FOREIGN KEY ("realm_id") REFERENCES "vrata"."realms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."oidc_payloads" ADD CONSTRAINT "oidc_payloads_realm_id_realms_id_fk" FOREIGN KEY ("realm_id") REFERENCES "vrata"."realms"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."password_credentials" ADD CONSTRAINT "password_credentials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "vrata"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD CONSTRAINT "roles_realm_id_realms_id_fk" FOREIGN KEY ("realm_id") REFERENCES "vrata"."realms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."signing_keys" ADD CONSTRAINT "signing_keys_realm_id_realms_id_fk" FOREIGN KEY ("realm_id") REFERENCES "vrata"."realms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."totp_credentials" ADD CONSTRAINT "totp_credentials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "vrata"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."user_roles" ADD CONSTRAINT "user_roles_user_fk" FOREIGN KEY ("realm_id","user_id") REFERENCES "vrata"."users"("realm_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."user_roles" ADD CONSTRAINT "user_roles_role_fk" FOREIGN KEY ("realm_id","role_id") REFERENCES "vrata"."roles"("realm_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."users" ADD CONSTRAINT "users_realm_id_realms_id_fk" FOREIGN KEY ("realm_id") REFERENCES "vrata"."realms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_events_realm_idx" ON "vrata"."audit_events" USING btree ("realm_id","id");--> statement-breakpoint
CREATE INDEX "audit_events_target_idx" ON "vrata"."audit_events" USING btree ("realm_id","target_type","target_id");--> statement-breakpoint
CREATE INDEX "email_tokens_user_purpose_idx" ON "vrata"."email_tokens" USING btree ("user_id","purpose");--> statement-breakpoint
CREATE INDEX "email_tokens_expires_idx" ON "vrata"."email_tokens" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "oidc_clients_realm_idx" ON "vrata"."oidc_clients" USING btree ("realm_id");--> statement-breakpoint
CREATE INDEX "oidc_payloads_grant_idx" ON "vrata"."oidc_payloads" USING btree ("realm_id","type","grant_id");--> statement-breakpoint
CREATE INDEX "oidc_payloads_uid_idx" ON "vrata"."oidc_payloads" USING btree ("realm_id","type","uid");--> statement-breakpoint
CREATE INDEX "oidc_payloads_user_code_idx" ON "vrata"."oidc_payloads" USING btree ("realm_id","type","user_code");--> statement-breakpoint
CREATE INDEX "oidc_payloads_expires_idx" ON "vrata"."oidc_payloads" USING btree ("expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "signing_keys_one_active" ON "vrata"."signing_keys" USING btree ("realm_id","alg") WHERE state = 'active';--> statement-breakpoint
CREATE INDEX "totp_credentials_user_idx" ON "vrata"."totp_credentials" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_roles_role_idx" ON "vrata"."user_roles" USING btree ("role_id");--> statement-breakpoint
CREATE UNIQUE INDEX "users_realm_email_key" ON "vrata"."users" USING btree ("realm_id","email");--> statement-breakpoint
-- Grants (SEC-DATA-02). Default is no rights; every right below is listed in
-- docs/architecture/data-model.md#database-roles. audit_events stays insert-only for apps.
-- idp: sign-in, registration, MFA, oidc-provider storage.
GRANT SELECT ON "vrata"."realms", "vrata"."oidc_clients", "vrata"."signing_keys", "vrata"."roles", "vrata"."user_roles" TO vrata_idp;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON "vrata"."users", "vrata"."password_credentials" TO vrata_idp;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "vrata"."totp_credentials", "vrata"."oidc_payloads" TO vrata_idp;--> statement-breakpoint
-- idp redeems e-mail tokens but never mints them (the worker does, ADR-0017).
GRANT SELECT, UPDATE ("used_at") ON "vrata"."email_tokens" TO vrata_idp;--> statement-breakpoint
GRANT INSERT ON "vrata"."audit_events" TO vrata_idp;--> statement-breakpoint
-- admin-api: configuration and users; never reads password hashes or TOTP seeds, never touches
-- oidc_payloads or email_tokens.
GRANT SELECT, INSERT, UPDATE ON "vrata"."realms", "vrata"."signing_keys" TO vrata_admin;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "vrata"."users", "vrata"."oidc_clients", "vrata"."roles", "vrata"."user_roles" TO vrata_admin;--> statement-breakpoint
GRANT SELECT ("user_id", "must_change", "updated_at"), UPDATE ("must_change", "updated_at"), DELETE ON "vrata"."password_credentials" TO vrata_admin;--> statement-breakpoint
GRANT SELECT ("id", "user_id", "label", "created_at", "last_used_at"), DELETE ON "vrata"."totp_credentials" TO vrata_admin;--> statement-breakpoint
GRANT SELECT, INSERT ON "vrata"."audit_events" TO vrata_admin;--> statement-breakpoint
-- worker: mints e-mail tokens and purges expired rows; reads no oidc_payloads contents.
GRANT SELECT ON "vrata"."realms", "vrata"."users" TO vrata_worker;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON "vrata"."email_tokens" TO vrata_worker;--> statement-breakpoint
GRANT SELECT ("realm_id", "type", "id", "expires_at"), DELETE ON "vrata"."oidc_payloads" TO vrata_worker;
