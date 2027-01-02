-- B3.3, B3.1: admin-api changes what an organization and its users are called, and gets somebody back into their
-- account. Expand step: one grant and four functions, no table change.
--
-- vrata_admin gets no new right on passwords, second factors, e-mail tokens, addresses or realms. Each function
-- does one thing, and none of them works in the realm `system`: whoever takes over admin-api or the account of one
-- owner must not be able to become another administrator. For them there is the job `recover-admin`.
GRANT UPDATE ("display_name") ON "vrata"."users" TO vrata_admin;--> statement-breakpoint
CREATE FUNCTION "vrata"."is_organization"(p_realm_id uuid) RETURNS boolean
  LANGUAGE sql STABLE
  SET search_path = pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM vrata.realms WHERE id = p_realm_id AND slug <> 'system')
$$;--> statement-breakpoint
-- Sets the password of a user. Links that were sent before stop working. False: no such user.
CREATE FUNCTION "vrata"."set_user_password"(p_realm_id uuid, p_user_id uuid, p_hash text) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
BEGIN
  IF p_hash IS NULL OR p_hash NOT LIKE '$argon2id$%' THEN
    RAISE EXCEPTION 'an argon2id hash is required' USING ERRCODE = 'invalid_parameter_value';
  END IF;
  IF NOT vrata.is_organization(p_realm_id)
     OR NOT EXISTS (SELECT 1 FROM vrata.users WHERE realm_id = p_realm_id AND id = p_user_id) THEN
    RETURN false;
  END IF;
  INSERT INTO vrata.password_credentials (realm_id, user_id, hash)
    VALUES (p_realm_id, p_user_id, p_hash)
    ON CONFLICT (user_id) DO UPDATE
      SET hash = excluded.hash, must_change = false, updated_at = now();
  DELETE FROM vrata.email_tokens WHERE realm_id = p_realm_id AND user_id = p_user_id;
  RETURN true;
END
$$;--> statement-breakpoint
-- Sets the address of a user and whether it counts as confirmed. Links that were sent to the old one stop working.
CREATE FUNCTION "vrata"."set_user_email"(p_realm_id uuid, p_user_id uuid, p_email text, p_verified boolean) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
BEGIN
  IF p_email IS NULL OR p_verified IS NULL THEN
    RAISE EXCEPTION 'an address is required' USING ERRCODE = 'null_value_not_allowed';
  END IF;
  IF NOT vrata.is_organization(p_realm_id) THEN
    RETURN 'not_found';
  END IF;
  UPDATE vrata.users
     SET email = p_email::vrata.citext,
         email_verified_at = CASE WHEN p_verified THEN now() END
   WHERE realm_id = p_realm_id AND id = p_user_id;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  DELETE FROM vrata.email_tokens WHERE realm_id = p_realm_id AND user_id = p_user_id;
  RETURN 'changed';
EXCEPTION WHEN unique_violation THEN
  RETURN 'taken';
END
$$;--> statement-breakpoint
-- Removes the second factor of somebody who lost it. Returns how many there were; null: no such user.
CREATE FUNCTION "vrata"."remove_user_factors"(p_realm_id uuid, p_user_id uuid) RETURNS integer
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  removed integer;
BEGIN
  IF NOT vrata.is_organization(p_realm_id)
     OR NOT EXISTS (SELECT 1 FROM vrata.users WHERE realm_id = p_realm_id AND id = p_user_id) THEN
    RETURN NULL;
  END IF;
  DELETE FROM vrata.mfa_failures WHERE realm_id = p_realm_id AND user_id = p_user_id;
  DELETE FROM vrata.totp_credentials WHERE realm_id = p_realm_id AND user_id = p_user_id;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END
$$;--> statement-breakpoint
-- Changes what an owner may choose about an organization; every other setting stays. False: no such organization.
CREATE FUNCTION "vrata"."set_realm_profile"(p_realm_id uuid, p_display_name text, p_locale text, p_registration boolean) RETURNS boolean
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
BEGIN
  IF p_display_name IS NULL OR p_locale IS NULL OR p_registration IS NULL THEN
    RAISE EXCEPTION 'name, language and registration are required' USING ERRCODE = 'null_value_not_allowed';
  END IF;
  IF NOT vrata.is_organization(p_realm_id) THEN
    RETURN false;
  END IF;
  UPDATE vrata.realms
     SET display_name = p_display_name,
         settings = settings || jsonb_build_object(
           'locale', p_locale,
           'registration', coalesce(settings->'registration', '{}'::jsonb) || jsonb_build_object('enabled', p_registration)
         ),
         updated_at = now()
   WHERE id = p_realm_id;
  RETURN true;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."is_organization"(uuid) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."set_user_password"(uuid, uuid, text) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."set_user_email"(uuid, uuid, text, boolean) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."remove_user_factors"(uuid, uuid) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."set_realm_profile"(uuid, text, text, boolean) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "vrata"."set_user_password"(uuid, uuid, text) TO vrata_admin;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "vrata"."set_user_email"(uuid, uuid, text, boolean) TO vrata_admin;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "vrata"."remove_user_factors"(uuid, uuid) TO vrata_admin;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "vrata"."set_realm_profile"(uuid, text, text, boolean) TO vrata_admin;
