-- B1.8: emergency revocation of signing keys (`vrata keys revoke`, role vrata_admin; threat A21).
-- Expand step: one function, no table change. vrata_admin still cannot write signing_keys or read
-- private keys. The function deletes the named keys of one realm, so they leave the JWKS, and
-- lets the published `next` key of the same algorithm sign at once. Where no `next` key is left the
-- idp generates new ones when it loads the realm (ensureSigningKeys).
CREATE FUNCTION "vrata"."revoke_signing_keys"(p_realm_id uuid, p_kids text[]) RETURNS TABLE(key_id text, change text)
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
BEGIN
  IF p_realm_id IS NULL OR p_kids IS NULL OR cardinality(p_kids) = 0 THEN
    RAISE EXCEPTION 'realm and keys are required' USING ERRCODE = 'null_value_not_allowed';
  END IF;
  -- A rotation in progress (worker) finishes first, or waits.
  PERFORM 1 FROM vrata.signing_keys k WHERE k.realm_id = p_realm_id ORDER BY k.kid FOR UPDATE;
  RETURN QUERY
    DELETE FROM vrata.signing_keys k
     WHERE k.realm_id = p_realm_id
       AND k.kid = ANY (p_kids)
    RETURNING k.kid, 'revoked'::text;
  RETURN QUERY
    UPDATE vrata.signing_keys k
       SET state = 'active', activated_at = clock_timestamp()
     WHERE k.realm_id = p_realm_id
       AND k.state = 'next'
       AND NOT EXISTS (
         SELECT 1
           FROM vrata.signing_keys a
          WHERE a.realm_id = k.realm_id
            AND a.alg = k.alg
            AND a.state = 'active'
       )
    RETURNING k.kid, 'activated'::text;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."revoke_signing_keys"(uuid, text[]) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "vrata"."revoke_signing_keys"(uuid, text[]) TO vrata_admin;
