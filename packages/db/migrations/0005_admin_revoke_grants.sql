-- B1.20: admin-api revokes a user's sessions, grants and tokens (docs/architecture/data-model.md).
-- Expand step: one function, no table change. vrata_admin keeps no access to oidc_payloads; the
-- function runs as its owner and can do exactly one thing: delete the rows of one account in one
-- realm. It returns how many rows went.
CREATE FUNCTION "vrata"."revoke_user_grants"(p_realm_id uuid, p_user_id uuid) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  removed integer;
BEGIN
  IF p_realm_id IS NULL OR p_user_id IS NULL THEN
    RAISE EXCEPTION 'realm and user are required' USING ERRCODE = 'null_value_not_allowed';
  END IF;
  DELETE FROM vrata.oidc_payloads
   WHERE realm_id = p_realm_id
     AND payload->>'accountId' = p_user_id::text;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."revoke_user_grants"(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "vrata"."revoke_user_grants"(uuid, uuid) TO vrata_admin;
