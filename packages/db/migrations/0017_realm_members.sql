-- ADR-0024: people of the `system` realm work in organizations, with a role per organization, and invite others.
-- Expand step: two new tables, one trigger, grants. Nothing that exists changes.
CREATE TABLE "vrata"."realm_invitations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"realm_id" uuid NOT NULL,
	"email" "citext" NOT NULL,
	"role" text NOT NULL,
	"invited_by" uuid,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "realm_invitations_role_valid" CHECK (role in ('owner', 'admin', 'viewer')),
	CONSTRAINT "realm_invitations_status_valid" CHECK (status in ('open', 'accepted', 'declined', 'withdrawn'))
);
--> statement-breakpoint
CREATE TABLE "vrata"."realm_members" (
	"realm_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "realm_members_pkey" PRIMARY KEY("realm_id","user_id"),
	CONSTRAINT "realm_members_role_valid" CHECK (role in ('owner', 'admin', 'viewer'))
);
--> statement-breakpoint
ALTER TABLE "vrata"."realm_invitations" ADD CONSTRAINT "realm_invitations_realm_id_realms_id_fk" FOREIGN KEY ("realm_id") REFERENCES "vrata"."realms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."realm_invitations" ADD CONSTRAINT "realm_invitations_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "vrata"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."realm_members" ADD CONSTRAINT "realm_members_realm_id_realms_id_fk" FOREIGN KEY ("realm_id") REFERENCES "vrata"."realms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vrata"."realm_members" ADD CONSTRAINT "realm_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "vrata"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "realm_invitations_open_key" ON "vrata"."realm_invitations" USING btree ("realm_id","email") WHERE status = 'open';--> statement-breakpoint
CREATE INDEX "realm_invitations_email_idx" ON "vrata"."realm_invitations" USING btree ("email") WHERE status = 'open';--> statement-breakpoint
CREATE INDEX "realm_invitations_realm_idx" ON "vrata"."realm_invitations" USING btree ("realm_id","created_at");--> statement-breakpoint
CREATE INDEX "realm_invitations_expires_idx" ON "vrata"."realm_invitations" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "realm_members_user_idx" ON "vrata"."realm_members" USING btree ("user_id");--> statement-breakpoint
-- The two tables join people of one realm to another realm, so no composite key can keep them apart as it does
-- everywhere else. This does: only people of `system` become members, and `system` has no members (the roles
-- of operators are in user_roles).
CREATE FUNCTION "vrata"."realm_members_of_system"() RETURNS trigger
  LANGUAGE plpgsql
  SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM vrata.users u JOIN vrata.realms r ON r.id = u.realm_id
     WHERE u.id = NEW.user_id AND r.slug = 'system'
  ) OR EXISTS (SELECT 1 FROM vrata.realms r WHERE r.id = NEW.realm_id AND r.slug = 'system') THEN
    RAISE EXCEPTION 'members are system realm users of another realm' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;--> statement-breakpoint
CREATE TRIGGER "realm_members_of_system" BEFORE INSERT OR UPDATE ON "vrata"."realm_members"
  FOR EACH ROW EXECUTE FUNCTION "vrata"."realm_members_of_system"();--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("role"), DELETE ON "vrata"."realm_members" TO vrata_admin;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ("status") ON "vrata"."realm_invitations" TO vrata_admin;--> statement-breakpoint
-- The idp asks one thing: whether an address is invited, when registration is by invitation only.
GRANT SELECT ("email", "status", "expires_at") ON "vrata"."realm_invitations" TO vrata_idp;--> statement-breakpoint
-- The worker sends the mail and removes old invitations: they hold addresses of people who never came.
GRANT SELECT, DELETE ON "vrata"."realm_invitations" TO vrata_worker;
