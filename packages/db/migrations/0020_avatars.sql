-- ADR-0025: pictures of people, organizations and applications. The file is in the object storage; here is its
-- random name. Expand step: one nullable column each, and the right of admin-api to set it.
ALTER TABLE "vrata"."oidc_clients" ADD COLUMN "avatar" text;--> statement-breakpoint
ALTER TABLE "vrata"."realms" ADD COLUMN "avatar" text;--> statement-breakpoint
ALTER TABLE "vrata"."users" ADD COLUMN "avatar" text;--> statement-breakpoint
ALTER TABLE "vrata"."oidc_clients" ADD CONSTRAINT "oidc_clients_avatar_valid" CHECK (avatar ~ '^[A-Za-z0-9_-]{43}[.](webp|png|jpg)$');--> statement-breakpoint
ALTER TABLE "vrata"."realms" ADD CONSTRAINT "realms_avatar_valid" CHECK (avatar ~ '^[A-Za-z0-9_-]{43}[.](webp|png|jpg)$');--> statement-breakpoint
ALTER TABLE "vrata"."users" ADD CONSTRAINT "users_avatar_valid" CHECK (avatar ~ '^[A-Za-z0-9_-]{43}[.](webp|png|jpg)$');--> statement-breakpoint
GRANT UPDATE ("avatar") ON "vrata"."oidc_clients", "vrata"."realms", "vrata"."users" TO vrata_admin;
