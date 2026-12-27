-- B1.31, SEC-API-06 (ADR-0022): the pages of a site that links in e-mails lead to. Expand only: two
-- nullable columns, so existing clients keep the pages of the login app and the previous app version
-- ignores them.
ALTER TABLE "vrata"."oidc_clients" ADD COLUMN "verify_email_uri" text;--> statement-breakpoint
ALTER TABLE "vrata"."oidc_clients" ADD COLUMN "reset_password_uri" text;--> statement-breakpoint
-- The page gets a one-time token in the fragment: https only, and no fragment of its own.
ALTER TABLE "vrata"."oidc_clients" ADD CONSTRAINT "oidc_clients_verify_email_uri_https" CHECK (verify_email_uri ~ '^https://[^/?#@[:space:]]+([/?][^#[:space:]]*)?$');--> statement-breakpoint
ALTER TABLE "vrata"."oidc_clients" ADD CONSTRAINT "oidc_clients_reset_password_uri_https" CHECK (reset_password_uri ~ '^https://[^/?#@[:space:]]+([/?][^#[:space:]]*)?$');--> statement-breakpoint
-- UPDATE on this table is column-level (migration 0007).
GRANT UPDATE ("verify_email_uri", "reset_password_uri") ON "vrata"."oidc_clients" TO vrata_admin;--> statement-breakpoint
-- The worker writes the links. It reads what that needs and neither the metadata nor the secret.
GRANT SELECT ("id", "realm_id", "headless", "verify_email_uri", "reset_password_uri") ON "vrata"."oidc_clients" TO vrata_worker;
