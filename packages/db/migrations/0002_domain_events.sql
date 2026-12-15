-- B1.25: transactional outbox (ADR-0017). Expand step: new table only.
--> statement-breakpoint
CREATE TABLE "vrata"."domain_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"realm_id" uuid NOT NULL,
	"type" text NOT NULL,
	"version" integer NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payload" jsonb NOT NULL,
	"trace_context" text,
	"dispatched_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "domain_events_type_format" CHECK (type ~ '^[a-z]+\.[a-z_]+$'),
	CONSTRAINT "domain_events_version_positive" CHECK (version > 0),
	CONSTRAINT "domain_events_attempts_non_negative" CHECK (attempts >= 0)
);
--> statement-breakpoint
ALTER TABLE "vrata"."domain_events" ADD CONSTRAINT "domain_events_realm_id_realms_id_fk" FOREIGN KEY ("realm_id") REFERENCES "vrata"."realms"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "domain_events_undispatched_idx" ON "vrata"."domain_events" USING btree ("occurred_at","id") WHERE dispatched_at is null;--> statement-breakpoint
CREATE INDEX "domain_events_realm_idx" ON "vrata"."domain_events" USING btree ("realm_id","occurred_at");--> statement-breakpoint
-- Grants (SEC-DATA-02): commands write events in their own transaction; only the worker's relay
-- reads them, marks them dispatched, counts attempts and purges dispatched rows. The worker's
-- INSERT/UPDATE on email_tokens (minting, ADR-0017 §4) is already granted by 0000_init.
GRANT INSERT ON "vrata"."domain_events" TO vrata_idp, vrata_admin;--> statement-breakpoint
GRANT SELECT, UPDATE ("dispatched_at", "attempts"), DELETE ON "vrata"."domain_events" TO vrata_worker;
