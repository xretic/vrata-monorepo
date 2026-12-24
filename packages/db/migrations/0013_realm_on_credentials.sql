-- ADR-0010: every table with data of a realm carries `realm_id`. These four named only the user, so
-- nothing but the application code kept a password, a factor or a one-time link inside its realm. The
-- composite key to users(realm_id, id) makes the database refuse any other realm.
--
-- Existing rows take the realm of their user. The previous app version cannot insert without the new
-- column; no release has shipped, so there is no expand step for it.
ALTER TABLE "vrata"."email_tokens" ADD COLUMN "realm_id" uuid;--> statement-breakpoint
ALTER TABLE "vrata"."mfa_failures" ADD COLUMN "realm_id" uuid;--> statement-breakpoint
ALTER TABLE "vrata"."password_credentials" ADD COLUMN "realm_id" uuid;--> statement-breakpoint
ALTER TABLE "vrata"."totp_credentials" ADD COLUMN "realm_id" uuid;--> statement-breakpoint
UPDATE "vrata"."email_tokens" c SET "realm_id" = u."realm_id" FROM "vrata"."users" u WHERE u."id" = c."user_id";--> statement-breakpoint
UPDATE "vrata"."mfa_failures" c SET "realm_id" = u."realm_id" FROM "vrata"."users" u WHERE u."id" = c."user_id";--> statement-breakpoint
UPDATE "vrata"."password_credentials" c SET "realm_id" = u."realm_id" FROM "vrata"."users" u WHERE u."id" = c."user_id";--> statement-breakpoint
UPDATE "vrata"."totp_credentials" c SET "realm_id" = u."realm_id" FROM "vrata"."users" u WHERE u."id" = c."user_id";--> statement-breakpoint
ALTER TABLE "vrata"."email_tokens" ALTER COLUMN "realm_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "vrata"."mfa_failures" ALTER COLUMN "realm_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "vrata"."password_credentials" ALTER COLUMN "realm_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "vrata"."totp_credentials" ALTER COLUMN "realm_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "vrata"."email_tokens" DROP CONSTRAINT "email_tokens_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "vrata"."email_tokens" ADD CONSTRAINT "email_tokens_user_fk" FOREIGN KEY ("realm_id","user_id") REFERENCES "vrata"."users"("realm_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."mfa_failures" DROP CONSTRAINT "mfa_failures_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "vrata"."mfa_failures" ADD CONSTRAINT "mfa_failures_user_fk" FOREIGN KEY ("realm_id","user_id") REFERENCES "vrata"."users"("realm_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."password_credentials" DROP CONSTRAINT "password_credentials_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "vrata"."password_credentials" ADD CONSTRAINT "password_credentials_user_fk" FOREIGN KEY ("realm_id","user_id") REFERENCES "vrata"."users"("realm_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."totp_credentials" DROP CONSTRAINT "totp_credentials_user_id_users_id_fk";--> statement-breakpoint
ALTER TABLE "vrata"."totp_credentials" ADD CONSTRAINT "totp_credentials_user_fk" FOREIGN KEY ("realm_id","user_id") REFERENCES "vrata"."users"("realm_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- admin-api reads single columns of these two (SEC-DATA-02) and now filters by realm.
GRANT SELECT ("realm_id") ON "vrata"."password_credentials", "vrata"."totp_credentials" TO vrata_admin;--> statement-breakpoint
-- As in 0007, but the token carries the realm.
CREATE OR REPLACE FUNCTION "vrata"."issue_admin_enrollment_token"(p_user_id uuid, p_token_hash bytea) RETURNS void
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
BEGIN
  IF p_user_id IS NULL OR p_token_hash IS NULL OR octet_length(p_token_hash) <> 32 THEN
    RAISE EXCEPTION 'user and a 32-byte token hash are required' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT EXISTS (
    SELECT 1
      FROM vrata.users u
      JOIN vrata.realms r ON r.id = u.realm_id
     WHERE u.id = p_user_id
       AND r.slug = 'system'
       AND u.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM vrata.password_credentials p WHERE p.user_id = u.id)
       AND NOT EXISTS (SELECT 1 FROM vrata.totp_credentials t WHERE t.user_id = u.id)
  ) THEN
    RAISE EXCEPTION 'not a pending system realm user' USING ERRCODE = 'insufficient_privilege';
  END IF;
  DELETE FROM vrata.email_tokens WHERE user_id = p_user_id AND purpose = 'reset_password';
  INSERT INTO vrata.email_tokens (realm_id, user_id, purpose, token_hash, expires_at)
    SELECT u.realm_id, u.id, 'reset_password', p_token_hash, now() + interval '24 hours'
      FROM vrata.users u
     WHERE u.id = p_user_id;
END
$$;
