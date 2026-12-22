-- Second review of the backend. Expand only: a nullable column and an index.
--
-- 1. Outbox backoff: a failed event waits before the next attempt (relayOnce), so a mail server
--    outage of a minute no longer uses up every attempt. The worker writes the column.
ALTER TABLE "vrata"."domain_events" ADD COLUMN "next_attempt_at" timestamp with time zone;--> statement-breakpoint
GRANT UPDATE ("next_attempt_at") ON "vrata"."domain_events" TO vrata_worker;--> statement-breakpoint
-- 2. Password reset, disabling a user and "sign out everywhere" find rows by account. Without an
--    index they scan every session and token and run into statement_timeout on a large table.
--
--    Not CONCURRENTLY, against the rule for large tables: Drizzle runs migrations in one
--    transaction, where that is not possible, and no deployment exists yet, so the table is
--    empty wherever this runs. Do not copy this for a table that has data.
CREATE INDEX "oidc_payloads_account_idx" ON "vrata"."oidc_payloads" USING btree ("realm_id",(payload->>'accountId'));
