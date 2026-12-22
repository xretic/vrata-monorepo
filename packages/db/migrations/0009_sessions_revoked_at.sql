-- Third review of the backend, SEC-AUTH-07. Expand only: a nullable column, its grant and a new
-- version of one function; the previous app version ignores the column.
--
-- Revoking a user's sessions deleted their oidc_payloads rows. Two things survived that: a request
-- in flight, which saves its session again after the delete, and a login whose password was
-- checked before the reset but which was finished after it. `sessions_revoked_at` marks the
-- moment, and the idp refuses every sign-in that is not newer.
ALTER TABLE "vrata"."users" ADD COLUMN "sessions_revoked_at" timestamp with time zone;--> statement-breakpoint
-- The idp sets it when a password is reset.
GRANT UPDATE ("sessions_revoked_at") ON "vrata"."users" TO vrata_idp;--> statement-breakpoint
-- admin-api gets no right on the column: it is set by the function it already revokes with
-- ("sign out everywhere", disabling a user).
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
     AND payload->>'accountId' = p_user_id::text;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END
$$;
