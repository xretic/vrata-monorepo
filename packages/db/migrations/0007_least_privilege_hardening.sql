-- Security review of B1.2-B1.21: narrow grants to what the code uses (SEC-DATA-02) and close two
-- gaps in the audit chain (SEC-DATA-05). Contract step for privileges only: no table or column
-- changes, and no deployed code uses any privilege removed here.
--
-- 1. admin-api must never read private signing keys: it holds the KEK (for client secrets), so
--    SELECT on private_jwk_enc would let a compromised admin-api forge tokens for every realm.
--    It also must not write keys: it trusts public_jwk to verify admin tokens.
REVOKE ALL ON "vrata"."signing_keys" FROM vrata_admin;--> statement-breakpoint
GRANT SELECT ("kid", "realm_id", "alg", "state", "public_jwk", "created_at", "activated_at", "retired_at") ON "vrata"."signing_keys" TO vrata_admin;--> statement-breakpoint
-- 2. admin-api never deletes credentials or users. Deleting an owner's password and TOTP rows
--    would make the owner "pending" again for issue_admin_enrollment_token.
REVOKE DELETE ON "vrata"."password_credentials", "vrata"."totp_credentials", "vrata"."users" FROM vrata_admin;--> statement-breakpoint
-- 3. Column-level UPDATE: nobody moves a row to another realm or renames a realm (the `system`
--    slug decides who is an administrator).
REVOKE UPDATE ON "vrata"."realms" FROM vrata_admin;--> statement-breakpoint
REVOKE UPDATE ON "vrata"."users" FROM vrata_admin;--> statement-breakpoint
GRANT UPDATE ("status") ON "vrata"."users" TO vrata_admin;--> statement-breakpoint
REVOKE UPDATE, DELETE ON "vrata"."oidc_clients" FROM vrata_admin;--> statement-breakpoint
GRANT UPDATE ("metadata", "secret_enc", "updated_at") ON "vrata"."oidc_clients" TO vrata_admin;--> statement-breakpoint
REVOKE UPDATE ON "vrata"."users" FROM vrata_idp;--> statement-breakpoint
GRANT UPDATE ("email_verified_at", "last_login_at") ON "vrata"."users" TO vrata_idp;--> statement-breakpoint
-- 4. The enrollment link is only for a user who never had any credential: no password and no
--    TOTP factor, confirmed or pending.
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
  INSERT INTO vrata.email_tokens (user_id, purpose, token_hash, expires_at)
    VALUES (p_user_id, 'reset_password', p_token_hash, now() + interval '24 hours');
END
$$;--> statement-breakpoint
-- 5. Audit chain: the time of an event is the database's, not the caller's (no backdating), and
--    rows cannot be deleted either (deleting the newest rows left a valid, shorter chain).
CREATE OR REPLACE FUNCTION "vrata"."audit_events_chain"() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  last_seq bigint;
  last_hash bytea;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('vrata.audit_events:' || NEW.realm_id::text, 0));
  SELECT chain_seq, hash INTO last_seq, last_hash
    FROM vrata.audit_events
   WHERE realm_id = NEW.realm_id
   ORDER BY chain_seq DESC
   LIMIT 1;
  IF last_seq IS NULL THEN
    NEW.chain_seq := 1;
    NEW.prev_hash := NULL;
  ELSE
    NEW.chain_seq := last_seq + 1;
    NEW.prev_hash := last_hash;
  END IF;
  -- The time after the lock (not the transaction start), so the order of `occurred_at`
  -- follows the order of `chain_seq`.
  NEW.occurred_at := clock_timestamp();
  NEW.hash := sha256(coalesce(NEW.prev_hash, ''::bytea) || vrata.audit_canonical(NEW));
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "audit_events_no_delete" BEFORE DELETE ON "vrata"."audit_events"
  FOR EACH ROW EXECUTE FUNCTION "vrata"."audit_events_append_only"();
