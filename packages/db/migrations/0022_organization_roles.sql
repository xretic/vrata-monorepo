-- ADR-0026: every organization has its own roles, in one tree, and a member has any number of them. Expand step:
-- new columns with defaults, one table, triggers, and the three roles that members had until now as rows. The
-- column `role` of members and invitations stays for the previous version of admin-api.
CREATE TABLE "vrata"."member_roles" (
	"realm_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role_id" uuid NOT NULL,
	CONSTRAINT "member_roles_pkey" PRIMARY KEY("realm_id","user_id","role_id")
);
--> statement-breakpoint
ALTER TABLE "vrata"."realm_invitations" ADD COLUMN "role_id" uuid;--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD COLUMN "kind" text DEFAULT 'role' NOT NULL;--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD COLUMN "color" text;--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD COLUMN "permissions" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD COLUMN "is_owner" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "vrata"."member_roles" ADD CONSTRAINT "member_roles_member_fk" FOREIGN KEY ("realm_id","user_id") REFERENCES "vrata"."realm_members"("realm_id","user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."member_roles" ADD CONSTRAINT "member_roles_role_fk" FOREIGN KEY ("realm_id","role_id") REFERENCES "vrata"."roles"("realm_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "member_roles_role_idx" ON "vrata"."member_roles" USING btree ("role_id");--> statement-breakpoint
ALTER TABLE "vrata"."realm_invitations" ADD CONSTRAINT "realm_invitations_role_id_roles_id_fk" FOREIGN KEY ("role_id") REFERENCES "vrata"."roles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD CONSTRAINT "roles_parent_fk" FOREIGN KEY ("realm_id","parent_id") REFERENCES "vrata"."roles"("realm_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "roles_one_owner_key" ON "vrata"."roles" USING btree ("realm_id") WHERE is_owner;--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD CONSTRAINT "roles_kind_valid" CHECK (kind in ('role', 'group'));--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD CONSTRAINT "roles_color_valid" CHECK (color ~ '^#[0-9a-f]{6}$');--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD CONSTRAINT "roles_permissions_valid" CHECK (permissions <@ array['view_users', 'view_audit', 'manage_applications', 'manage_users', 'manage_credentials', 'manage_members', 'manage_roles', 'manage_organization']);--> statement-breakpoint
ALTER TABLE "vrata"."roles" ADD CONSTRAINT "roles_group_empty" CHECK (kind = 'role' or (permissions = '{}' and not is_owner));--> statement-breakpoint
-- The roles that an organization starts with. The owner stands above all; the others can be changed or deleted.
CREATE FUNCTION "vrata"."create_first_roles"(p_realm_id uuid) RETURNS void
  LANGUAGE sql VOLATILE
  SET search_path = pg_catalog
AS $$
  INSERT INTO vrata.roles (realm_id, name, position, is_owner, permissions) VALUES
    (p_realm_id, 'Owner', 0, true, '{}'),
    (p_realm_id, 'Administrator', 1, false, ARRAY['view_users', 'view_audit', 'manage_applications', 'manage_users', 'manage_credentials']),
    (p_realm_id, 'Viewer', 2, false, ARRAY['view_users', 'view_audit'])
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION "vrata"."create_first_roles"(uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "vrata"."create_first_roles"(uuid) TO vrata_admin;--> statement-breakpoint
CREATE FUNCTION "vrata"."realms_first_roles"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM vrata.create_first_roles(NEW.id);
  RETURN NULL;
END
$$;--> statement-breakpoint
-- A trigger, so that there is no organization without an owner's role, whoever creates it.
CREATE TRIGGER "realms_first_roles" AFTER INSERT ON "vrata"."realms"
  FOR EACH ROW WHEN (NEW.slug <> 'system') EXECUTE FUNCTION "vrata"."realms_first_roles"();--> statement-breakpoint
SELECT "vrata"."create_first_roles"(id) FROM "vrata"."realms" WHERE slug <> 'system';--> statement-breakpoint
INSERT INTO "vrata"."member_roles" (realm_id, user_id, role_id)
  SELECT m.realm_id, m.user_id, r.id
    FROM "vrata"."realm_members" m
    JOIN "vrata"."roles" r ON r.realm_id = m.realm_id
     AND r.name = CASE m.role WHEN 'owner' THEN 'Owner' WHEN 'admin' THEN 'Administrator' ELSE 'Viewer' END;--> statement-breakpoint
UPDATE "vrata"."realm_invitations" i
   SET role_id = r.id
  FROM "vrata"."roles" r
 WHERE r.realm_id = i.realm_id
   AND r.name = CASE i.role WHEN 'owner' THEN 'Owner' WHEN 'admin' THEN 'Administrator' ELSE 'Viewer' END;--> statement-breakpoint
-- A group is not for people, and the user of a site is never its owner.
CREATE FUNCTION "vrata"."role_for_people"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM vrata.roles r
     WHERE r.id = NEW.role_id
       AND (r.kind <> 'role' OR (r.is_owner AND TG_TABLE_NAME = 'user_roles'))
  ) THEN
    RAISE EXCEPTION 'this role is not for them' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "member_roles_for_people" BEFORE INSERT OR UPDATE ON "vrata"."member_roles"
  FOR EACH ROW EXECUTE FUNCTION "vrata"."role_for_people"();--> statement-breakpoint
CREATE TRIGGER "user_roles_for_people" BEFORE INSERT OR UPDATE ON "vrata"."user_roles"
  FOR EACH ROW EXECUTE FUNCTION "vrata"."role_for_people"();--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON "vrata"."member_roles" TO vrata_admin;
