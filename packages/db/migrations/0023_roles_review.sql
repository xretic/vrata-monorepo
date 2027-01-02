-- Findings of the security review of 0020 to 0022, which are released together with this one. Expand step: a column with a
-- default, an index, a new version of one function, and one permission less for roles that existed before.
ALTER TABLE "vrata"."users" ADD COLUMN "email_vouched" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX "users_avatar_idx" ON "vrata"."users" USING btree ("realm_id","avatar") WHERE avatar is not null;--> statement-breakpoint
-- SEC-AUTH-12: until an address is confirmed, anybody could have registered it and know the password. When an
-- administrator confirms it, what the stranger set goes: the owner of the address gets a new password.
CREATE OR REPLACE FUNCTION "vrata"."set_user_email"(p_realm_id uuid, p_user_id uuid, p_email text, p_verified boolean) RETURNS text
  LANGUAGE plpgsql VOLATILE SECURITY DEFINER
  SET search_path = pg_catalog
AS $$
DECLARE
  was_confirmed boolean;
  same_address boolean;
BEGIN
  IF p_email IS NULL OR p_verified IS NULL THEN
    RAISE EXCEPTION 'an address is required' USING ERRCODE = 'null_value_not_allowed';
  END IF;
  IF NOT vrata.is_organization(p_realm_id) THEN
    RETURN 'not_found';
  END IF;
  SELECT email_verified_at IS NOT NULL, lower(email::text) = lower(p_email)
    INTO was_confirmed, same_address
    FROM vrata.users
   WHERE realm_id = p_realm_id AND id = p_user_id
     FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'not_found';
  END IF;
  UPDATE vrata.users
     SET email = p_email::vrata.citext,
         email_verified_at = CASE
           WHEN NOT p_verified THEN NULL
           WHEN was_confirmed AND same_address THEN email_verified_at
           ELSE now()
         END,
         -- Proven by its owner only as long as it is the same address.
         email_vouched = p_verified AND (email_vouched OR NOT (was_confirmed AND same_address))
   WHERE realm_id = p_realm_id AND id = p_user_id;
  DELETE FROM vrata.email_tokens WHERE realm_id = p_realm_id AND user_id = p_user_id;
  IF p_verified AND NOT was_confirmed THEN
    DELETE FROM vrata.password_credentials WHERE realm_id = p_realm_id AND user_id = p_user_id;
    DELETE FROM vrata.mfa_failures WHERE realm_id = p_realm_id AND user_id = p_user_id;
    DELETE FROM vrata.totp_credentials WHERE realm_id = p_realm_id AND user_id = p_user_id;
  END IF;
  RETURN 'changed';
EXCEPTION WHEN unique_violation THEN
  RETURN 'taken';
END
$$;--> statement-breakpoint
-- Administrators from before could not set passwords or addresses, and nobody decided that they may now. Every
-- organization that exists at this moment is one from before; an owner can tick the box.
UPDATE "vrata"."roles" SET permissions = array_remove(permissions, 'manage_credentials')
 WHERE name = 'Administrator' AND realm_id IN (SELECT id FROM "vrata"."realms" WHERE slug <> 'system');
