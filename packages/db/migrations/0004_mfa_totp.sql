-- B1.16: TOTP for the system realm (docs/architecture/mfa.md). Expand only: a nullable column
-- (pending enrollments have no confirmed_at) and a new table for per-user failure counting.
--> statement-breakpoint
CREATE TABLE "vrata"."mfa_failures" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"window_started_at" timestamp with time zone NOT NULL,
	"failures" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "mfa_failures_non_negative" CHECK (failures >= 0)
);
--> statement-breakpoint
ALTER TABLE "vrata"."totp_credentials" ADD COLUMN "confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vrata"."mfa_failures" ADD CONSTRAINT "mfa_failures_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "vrata"."users"("id") ON DELETE cascade ON UPDATE no action;;--> statement-breakpoint
-- Grants (SEC-DATA-02). The idp counts and resets failures; admin-api may see whether a factor
-- is confirmed (never the seed). The worker needs neither.
GRANT SELECT, INSERT, UPDATE, DELETE ON "vrata"."mfa_failures" TO vrata_idp;--> statement-breakpoint
GRANT SELECT ("confirmed_at") ON "vrata"."totp_credentials" TO vrata_admin;
