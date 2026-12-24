-- Threat A17: oidc-provider uses the token itself as the ID of its record and repeats it in the
-- payload, so a copy of this table held working refresh tokens. From here on `id`, `grant_id`,
-- `uid` and `user_code` hold the SHA-256 of oidc-provider's value (base64url), and the payload is
-- envelope-encrypted by the idp. The user of a record gets a column, since the payload can no
-- longer be searched.
--
-- Existing records cannot be converted here (the KEK is not in the database) and are removed:
-- users sign in once more. Nothing is deployed yet; a later migration must not do this.
DELETE FROM "vrata"."oidc_payloads";--> statement-breakpoint
DROP INDEX "vrata"."oidc_payloads_account_idx";--> statement-breakpoint
ALTER TABLE "vrata"."oidc_payloads" ADD COLUMN "payload_enc" "bytea" NOT NULL;--> statement-breakpoint
ALTER TABLE "vrata"."oidc_payloads" ADD COLUMN "account_id" text;--> statement-breakpoint
CREATE INDEX "oidc_payloads_account_idx" ON "vrata"."oidc_payloads" USING btree ("realm_id","account_id");--> statement-breakpoint
-- As in 0009, but finding the records by the new column.
CREATE OR REPLACE FUNCTION "vrata"."revoke_user_grants"(p_realm_id uuid, p_user_id uuid) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  removed integer;
BEGIN
  IF p_realm_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'realm and user are required' USING ERRCODE = 'null_value_not_allowed';
  END IF;
  UPDATE vrata.users
     SET sessions_revoked_at = clock_timestamp()
   WHERE realm_id = p_realm_id
     AND id = p_user_id;
  DELETE FROM vrata.oidc_payloads
   WHERE realm_id = p_realm_id
     AND account_id = p_user_id::text;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END
$$;
