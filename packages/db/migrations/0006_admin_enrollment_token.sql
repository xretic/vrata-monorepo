-- B1.21: the bootstrap CLI (`vrata admin bootstrap`, role vrata_admin) issues the first owner's
-- one-time enrollment link (SEC-AUTH-11). Expand step: one function, no table change.
-- vrata_admin keeps no access to email_tokens. The function can do exactly one thing: replace
-- the `reset_password` token of an active `system` realm user who has no password yet, with a
-- 24-hour expiry fixed here. Only the SHA-256 of the token is passed in (SEC-AUTH-06); the
-- link is redeemed by the idp's password reset, and the system realm then forces TOTP
-- enrollment at the first sign-in.
CREATE FUNCTION "vrata"."issue_admin_enrollment_token"(p_user_id uuid, p_token_hash bytea) RETURNS void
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
  ) THEN
    RAISE EXCEPTION 'not a pending system realm user' USING ERRCODE = 'insufficient_privilege';
  END IF;
  DELETE FROM vrata.email_tokens WHERE user_id = p_user_id AND purpose = 'reset_password';
  INSERT INTO vrata.email_tokens (user_id, purpose, token_hash, expires_at)
    VALUES (p_user_id, 'reset_password', p_token_hash, now() + interval '24 hours');
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."issue_admin_enrollment_token"(uuid, bytea) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "vrata"."issue_admin_enrollment_token"(uuid, bytea) TO vrata_admin;
