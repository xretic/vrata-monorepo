-- B1.28, SEC-API-02 (ADR-0022): which clients may call the headless sign-in API. Expand only: a column
-- with a default, so existing clients stay without it and the previous app version ignores it.
ALTER TABLE "vrata"."oidc_clients" ADD COLUMN "headless" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- A client without a secret cannot prove which realm it belongs to.
ALTER TABLE "vrata"."oidc_clients" ADD CONSTRAINT "oidc_clients_headless_confidential" CHECK (not headless or secret_enc is not null);--> statement-breakpoint
-- UPDATE on this table is column-level (migration 0007). The idp already has SELECT on the table.
GRANT UPDATE ("headless") ON "vrata"."oidc_clients" TO vrata_admin;
